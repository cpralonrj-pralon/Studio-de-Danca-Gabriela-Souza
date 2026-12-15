"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type OpsResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

const adminHoldSchema = z.object({
  event_seat_id: z.string().uuid("Assento inválido."),
  hold: z.boolean(),
  reason: z.string().trim().max(200).optional().nullable(),
});

const adminReleaseReservationSchema = z.object({
  reservation_id: z.string().uuid("Reserva inválida."),
  reason: z.string().trim().min(5, "Informe o motivo (mínimo 5 caracteres) para auditoria.").max(250),
});

const complimentarySchema = z.object({
  event_id: z.string().uuid("Espetáculo inválido."),
  event_seat_id: z.string().uuid("Assento inválido."),
  recipient_name: z.string().trim().min(2, "Informe o nome do convidado/portador.").max(120),
  reason: z.string().trim().min(3, "Informe o motivo da cortesia.").max(200),
});

function revalidateOpsPaths(eventId?: string) {
  revalidatePath("/admin/bilheteria/operacao");
  revalidatePath("/admin/bilheteria");
  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/vendas");
  revalidatePath("/portal/comprar-ingressos");
  revalidatePath("/site/espetaculos");
  if (eventId) {
    revalidatePath(`/admin/espetaculos/${eventId}`);
  }
}

/**
 * Abre a Sala de Espera para uma apresentação e ativa a fila virtual com auditoria.
 */
export async function openWaitingRoomNowAction(
  eventId: string
): Promise<OpsResult<{ queueId: string }>> {
  const ctx = await requirePermission("events:manage");
  const admin = createAdminSupabaseClient();

  const { data: ev } = await admin
    .from("events")
    .select("id, name, sales_open_at")
    .eq("id", eventId)
    .eq("school_id", ctx.school.id)
    .maybeSingle();

  if (!ev) {
    return { ok: false, error: "Espetáculo não encontrado nesta escola." };
  }

  // Atualiza estágio público para sala de espera (0015)
  await admin
    .from("events")
    .update({ public_sale_stage: "waiting_room", online_sales_enabled: true })
    .eq("id", eventId)
    .eq("school_id", ctx.school.id);

  const defaultOpenAt =
    (ev.sales_open_at as string | null) || new Date(Date.now() + 30 * 60_000).toISOString();

  const { data: upserted, error } = await admin
    .from("virtual_queues")
    .upsert(
      {
        school_id: ctx.school.id,
        event_id: eventId,
        is_enabled: true,
        is_paused: false,
        sales_open_at: defaultOpenAt,
        updated_by: ctx.user.id,
      },
      { onConflict: "event_id" }
    )
    .select("id")
    .single();

  if (error || !upserted) {
    return {
      ok: false,
      error: `Falha ao abrir sala de espera (${error?.message ?? "erro desconhecido"}). Verifique a migration 0017.`,
    };
  }

  await admin.from("virtual_queue_events").insert({
    queue_id: upserted.id,
    school_id: ctx.school.id,
    event_id: eventId,
    actor_id: ctx.user.id,
    event_type: "waiting_room_opened",
    metadata: { sales_open_at: defaultOpenAt },
  });

  await admin.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "VIRTUAL_QUEUE_WAITING_ROOM_OPENED",
    entity_type: "virtual_queues",
    entity_id: upserted.id,
    new_data: { event_id: eventId, sales_open_at: defaultOpenAt },
  });

  revalidateOpsPaths(eventId);
  return { ok: true, data: { queueId: upserted.id as string } };
}

/**
 * Executa o sorteio auditável de abertura da Fila Virtual no servidor (assign_queue_positions).
 * Nunca permite alteração manual/silenciosa de posições individuais.
 */
export async function runInitialQueueLotteryAction(
  eventId: string
): Promise<OpsResult<{ assignedCount: number }>> {
  const ctx = await requirePermission("events:manage");
  const admin = createAdminSupabaseClient();

  const { data: queue } = await admin
    .from("virtual_queues")
    .select("id")
    .eq("event_id", eventId)
    .eq("school_id", ctx.school.id)
    .maybeSingle();

  if (!queue) {
    return { ok: false, error: "Fila virtual não configurada para esta apresentação." };
  }

  const { data, error } = await admin.rpc("assign_queue_positions", {
    p_queue_id: queue.id,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const assignedCount = Number((data as { assigned_count?: number } | null)?.assigned_count ?? 0);

  await admin.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "VIRTUAL_QUEUE_LOTTERY_EXECUTED",
    entity_type: "virtual_queues",
    entity_id: queue.id,
    new_data: { event_id: eventId, assigned_count: assignedCount },
  });

  revalidateOpsPaths(eventId);
  return { ok: true, data: { assignedCount } };
}

/**
 * Executa varredura imediata de expiração de reservas vencidas + admissões expiradas da fila.
 */
export async function forceExpireReservationsAction(
  eventId: string
): Promise<OpsResult<{ expiredReservations: number; expiredAdmissions: number }>> {
  const ctx = await requirePermission("events:manage");
  const admin = createAdminSupabaseClient();

  const [resExp, queueExp] = await Promise.all([
    admin.rpc("expire_ticket_reservations", { p_event_id: eventId }),
    admin.rpc("expire_queue_admissions", { p_event_id: eventId }),
  ]);

  if (resExp.error && !resExp.error.message.includes("Could not find")) {
    return { ok: false, error: resExp.error.message };
  }

  const expiredReservations = Number(
    (resExp.data as { expired_reservations?: number } | null)?.expired_reservations ?? 0
  );
  const expiredAdmissions = Number(
    (queueExp.data as { expired_admissions?: number } | null)?.expired_admissions ?? 0
  );

  await admin.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "TICKETING_EXPIRATION_SWEEP",
    entity_type: "events",
    entity_id: eventId,
    new_data: {
      expired_reservations: expiredReservations,
      expired_admissions: expiredAdmissions,
    },
  });

  revalidateOpsPaths(eventId);
  return { ok: true, data: { expiredReservations, expiredAdmissions } };
}

/**
 * Libera administrativamente uma reserva ativa/em pagamento com registro obrigatório na auditoria.
 */
export async function adminReleaseReservationAction(
  input: unknown
): Promise<OpsResult<{ releasedSeats: number }>> {
  const ctx = await requirePermission("events:manage");
  const parsed = adminReleaseReservationSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const admin = createAdminSupabaseClient();
  const { data: resRow } = await admin
    .from("ticket_reservations")
    .select("id, event_id, status")
    .eq("id", parsed.data.reservation_id)
    .eq("school_id", ctx.school.id)
    .maybeSingle();

  if (!resRow) {
    return { ok: false, error: "Reserva não encontrada nesta escola." };
  }

  if (resRow.status !== "active" && resRow.status !== "in_payment") {
    return { ok: false, error: `Esta reserva já está com status '${resRow.status}'.` };
  }

  const { data: releasedSeatsRows, error: seatErr } = await admin
    .from("event_seats")
    .update({
      status: "available",
      hold_kind: null,
      reserved_until: null,
      reserved_by_user_id: null,
      reserved_session_hash: null,
      active_reservation_id: null,
    })
    .eq("active_reservation_id", resRow.id)
    .eq("status", "reserved")
    .select("id");

  if (seatErr) {
    return { ok: false, error: seatErr.message };
  }

  await admin
    .from("ticket_reservations")
    .update({
      status: "cancelled",
      cancelled_reason: `Liberação administrativa: ${parsed.data.reason}`,
    })
    .eq("id", resRow.id);

  await admin.from("ticket_reservation_history").insert({
    reservation_id: resRow.id,
    school_id: ctx.school.id,
    event_id: resRow.event_id,
    event_type: "admin_released",
    previous_status: resRow.status,
    new_status: "cancelled",
    actor_id: ctx.user.id,
    metadata: { reason: parsed.data.reason, released_seats: releasedSeatsRows?.length ?? 0 },
  });

  await admin.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "TICKET_RESERVATION_ADMIN_RELEASED",
    entity_type: "ticket_reservations",
    entity_id: resRow.id,
    new_data: { reason: parsed.data.reason, released_seats: releasedSeatsRows?.length ?? 0 },
  });

  revalidateOpsPaths(resRow.event_id as string);
  return { ok: true, data: { releasedSeats: releasedSeatsRows?.length ?? 0 } };
}

/**
 * Cria ou libera uma Reserva Administrativa (`hold_kind = 'admin_hold'`) no inventário único.
 * Protege assentos já vendidos ou reservados por compradores online.
 */
export async function setAdminSeatHoldAction(
  input: unknown
): Promise<OpsResult<{ status: string }>> {
  const ctx = await requirePermission("venue:manage");
  const parsed = adminHoldSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const admin = createAdminSupabaseClient();
  const { data: seatRow, error: fetchErr } = await admin
    .from("event_seats")
    .select("id, event_id, status, hold_kind, active_reservation_id, event:events!inner(school_id)")
    .eq("id", parsed.data.event_seat_id)
    .maybeSingle();

  if (fetchErr || !seatRow) {
    return { ok: false, error: "Assento não encontrado." };
  }

  const evObj = Array.isArray(seatRow.event) ? seatRow.event[0] : seatRow.event;
  if (!evObj || evObj.school_id !== ctx.school.id) {
    return { ok: false, error: "Sem permissão para alterar assentos de outra escola." };
  }

  if (parsed.data.hold) {
    if (seatRow.status !== "available") {
      return {
        ok: false,
        error: `Somente assentos disponíveis podem receber reserva administrativa (atual: ${seatRow.status}).`,
      };
    }

    const { error: updErr } = await admin
      .from("event_seats")
      .update({
        status: "reserved",
        hold_kind: "admin_hold",
        block_reason: parsed.data.reason?.trim() || "Reserva administrativa da escola",
        reserved_until: null,
        reserved_by_user_id: ctx.user.id,
      })
      .eq("id", seatRow.id)
      .eq("status", "available");

    if (updErr) {
      return { ok: false, error: updErr.message };
    }

    await admin.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action: "SEAT_ADMIN_HOLD_CREATED",
      entity_type: "event_seats",
      entity_id: seatRow.id,
      new_data: { event_id: seatRow.event_id, reason: parsed.data.reason ?? null },
    });

    revalidateOpsPaths(seatRow.event_id as string);
    return { ok: true, data: { status: "reserved" } };
  }

  // Liberar reserva administrativa (somente se for admin_hold sem reserva de comprador)
  if (seatRow.status !== "reserved" || seatRow.hold_kind !== "admin_hold" || seatRow.active_reservation_id) {
    return {
      ok: false,
      error: "Este assento não está sob reserva administrativa (pode pertencer a um comprador online).",
    };
  }

  const { error: relErr } = await admin
    .from("event_seats")
    .update({
      status: "available",
      hold_kind: null,
      block_reason: null,
      reserved_until: null,
      reserved_by_user_id: null,
    })
    .eq("id", seatRow.id)
    .eq("hold_kind", "admin_hold");

  if (relErr) {
    return { ok: false, error: relErr.message };
  }

  await admin.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "SEAT_ADMIN_HOLD_RELEASED",
    entity_type: "event_seats",
    entity_id: seatRow.id,
    new_data: { event_id: seatRow.event_id },
  });

  revalidateOpsPaths(seatRow.event_id as string);
  return { ok: true, data: { status: "available" } };
}

/**
 * Emite cortesia auditada usando o MESMO motor transacional `create_box_office_sale`,
 * impedindo sobreposição com reservas online ativas.
 */
export async function issueComplimentarySeatAction(
  input: unknown
): Promise<OpsResult<{ saleId: string; orderNumber: string }>> {
  const ctx = await requirePermission("box_office:sell");
  const parsed = complimentarySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados da cortesia inválidos." };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("create_box_office_sale", {
    p_event_id: parsed.data.event_id,
    p_event_seat_ids: [parsed.data.event_seat_id],
    p_sale_type: "complimentary",
    p_payment_method: "other",
    p_buyer_name: parsed.data.recipient_name,
    p_buyer_phone: null,
    p_buyer_email: null,
    p_discount_cents: 0,
    p_sold_at: null,
    p_complimentary_reason: parsed.data.reason,
    p_notes: "Cortesia emitida pelo Painel Operacional da Bilheteria",
  });

  if (error) {
    return {
      ok: false,
      error: error.message.includes("SEAT_UNAVAILABLE")
        ? "Assento indisponível ou reservado por outro comprador neste momento."
        : error.message,
    };
  }

  const result = data as { sale_id: string; order_number: string };

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "COMPLIMENTARY_ISSUED_FROM_OPS",
    entity_type: "sales",
    entity_id: result.sale_id,
    new_data: {
      event_id: parsed.data.event_id,
      event_seat_id: parsed.data.event_seat_id,
      recipient_name: parsed.data.recipient_name,
      reason: parsed.data.reason,
    },
  });

  revalidateOpsPaths(parsed.data.event_id);
  return { ok: true, data: { saleId: result.sale_id, orderNumber: result.order_number } };
}
