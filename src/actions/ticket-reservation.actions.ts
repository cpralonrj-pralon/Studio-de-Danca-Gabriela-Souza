"use server";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getAuthenticatedContext } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { verifyQueueAdmissionForBuyer } from "@/actions/virtual-queue.actions";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  mapReservationRpcError,
  releaseReservationSchema,
  removeReservedSeatSchema,
  reserveSeatsInputSchema,
  type ActiveTicketReservation,
  type ReservedSeatSnapshot,
} from "@/lib/ticketing/reservation-helpers";

const TICKET_SESSION_COOKIE = "bt_ticket_session";

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

async function getOrCreateSessionTokenHash(): Promise<string> {
  const cookieStore = await cookies();
  let raw = cookieStore.get(TICKET_SESSION_COOKIE)?.value;
  if (!raw || raw.length < 24) {
    raw = randomBytes(24).toString("hex");
    try {
      cookieStore.set(TICKET_SESSION_COOKIE, raw, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 6, // 6 horas
      });
    } catch {
      // Next.js impede modificar cookies fora de Server Actions / Route Handlers
    }
  }
  return hashToken(raw);
}

async function resolveCurrentGuardianId(schoolId: string, userId: string): Promise<string | null> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("guardians")
    .select("id")
    .eq("school_id", schoolId)
    .eq("user_id", userId)
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/**
 * Recupera a reserva ativa do comprador no PostgreSQL (sobrevive a refresh e reconexão).
 */
export async function getMyActiveReservationAction(
  eventId: string
): Promise<ActionResult<ActiveTicketReservation | null>> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return { ok: false, error: "Faça login para reservar assentos." };
  }

  const sessionHash = await getOrCreateSessionTokenHash();
  const admin = createAdminSupabaseClient();

  // Expira reservas vencidas antes de consultar
  await admin.rpc("expire_ticket_reservations", { p_event_id: eventId });

  const { data: resRow, error } = await admin
    .from("ticket_reservations")
    .select("id, event_id, status, created_at, expires_at")
    .eq("event_id", eventId)
    .in("status", ["active", "in_payment"])
    .gt("expires_at", new Date().toISOString())
    .or(`user_id.eq.${ctx.user.id},session_token_hash.eq.${sessionHash}`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    // Migration 0016 ainda não aplicada — degrada sem erro fatal
    return { ok: true, data: null };
  }

  if (!resRow) {
    return { ok: true, data: null };
  }

  const { data: seatRows } = await admin
    .from("ticket_reservation_seats")
    .select(
      `
      event_seat_id, unit_price_cents,
      event_seat:event_seats(
        seat:seats(
          seat_number,
          seating_row:seating_rows(label, venue_floor:venue_floors(name)),
          sector:sectors(name)
        )
      )
    `
    )
    .eq("reservation_id", resRow.id);

  const seats: ReservedSeatSnapshot[] = (
    (seatRows ?? []) as Array<{
      event_seat_id: string;
      unit_price_cents: number;
      event_seat?:
        | {
            seat?:
              | {
                  seat_number?: string;
                  seating_row?:
                    | { label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }
                    | Array<{ label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }>
                    | null;
                  sector?: { name?: string } | Array<{ name?: string }> | null;
                }
              | Array<{
                  seat_number?: string;
                  seating_row?:
                    | { label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }
                    | Array<{ label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }>
                    | null;
                  sector?: { name?: string } | Array<{ name?: string }> | null;
                }>
              | null;
          }
        | Array<{
            seat?:
              | {
                  seat_number?: string;
                  seating_row?:
                    | { label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }
                    | Array<{ label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }>
                    | null;
                  sector?: { name?: string } | Array<{ name?: string }> | null;
                }
              | Array<{
                  seat_number?: string;
                  seating_row?:
                    | { label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }
                    | Array<{ label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }>
                    | null;
                  sector?: { name?: string } | Array<{ name?: string }> | null;
                }>
              | null;
          }>
        | null;
    }>
  ).map((r) => {
    const es = Array.isArray(r.event_seat) ? r.event_seat[0] : r.event_seat;
    const seat = es ? (Array.isArray(es.seat) ? es.seat[0] : es.seat) : null;
    const row = seat
      ? Array.isArray(seat.seating_row)
        ? seat.seating_row[0]
        : seat.seating_row
      : null;
    const floor = row
      ? Array.isArray(row.venue_floor)
        ? row.venue_floor[0]
        : row.venue_floor
      : null;
    const sector = seat ? (Array.isArray(seat.sector) ? seat.sector[0] : seat.sector) : null;
    return {
      event_seat_id: r.event_seat_id,
      unit_price_cents: r.unit_price_cents,
      seat_number: seat?.seat_number ?? "—",
      row_label: row?.label ?? "—",
      sector_name: sector?.name ?? "Setor",
      floor_name: floor?.name ?? "Piso",
    };
  });

  const totalCents = seats.reduce((acc, s) => acc + s.unit_price_cents, 0);

  return {
    ok: true,
    data: {
      reservation_id: resRow.id as string,
      event_id: resRow.event_id as string,
      status: resRow.status as ActiveTicketReservation["status"],
      created_at: resRow.created_at as string,
      expires_at: resRow.expires_at as string,
      server_now: new Date().toISOString(),
      total_cents: totalCents,
      seats,
    },
  };
}

/**
 * Reserva atomicamente 1 ou mais assentos no PostgreSQL (20 min sem reiniciar ao adicionar novos).
 */
export async function reserveSeatsAction(
  input: unknown
): Promise<ActionResult<ActiveTicketReservation>> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return { ok: false, code: "UNAUTHORIZED", error: "Faça login no Portal para reservar lugares." };
  }

  const rl = await checkRateLimit(`reserve_seats:${ctx.user.id}`, 45, 60_000);
  if (!rl.allowed) {
    return {
      ok: false,
      code: "RATE_LIMITED",
      error: "Muitas tentativas em sequência. Aguarde alguns segundos.",
    };
  }

  const parsed = reserveSeatsInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Assentos inválidos." };
  }

  // Proteção anti-bypass: se a Fila Virtual estiver ativa, exige admissão assinada válida
  const queueCheck = await verifyQueueAdmissionForBuyer(parsed.data.event_id, ctx.user.id);
  if (!queueCheck.allowed) {
    return { ok: false, code: "QUEUE_ADMISSION_REQUIRED", error: queueCheck.reason };
  }

  const sessionHash = await getOrCreateSessionTokenHash();
  const guardianId = await resolveCurrentGuardianId(ctx.school.id, ctx.user.id);
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase.rpc("reserve_seats", {
    p_event_id: parsed.data.event_id,
    p_event_seat_ids: parsed.data.event_seat_ids,
    p_session_token_hash: sessionHash,
    p_reservation_id: parsed.data.reservation_id ?? null,
    p_user_id: ctx.user.id,
    p_guardian_id: guardianId,
    p_idempotency_key: parsed.data.idempotency_key ?? null,
  });

  if (error) {
    const mapped = mapReservationRpcError(error.message);
    return { ok: false, code: mapped.code, error: mapped.message };
  }

  revalidatePath("/portal/comprar-ingressos");
  return { ok: true, data: data as ActiveTicketReservation };
}

/**
 * Remove 1 assento da reserva ativa sem reiniciar os 20 minutos.
 */
export async function removeSeatFromReservationAction(
  input: unknown
): Promise<ActionResult<ActiveTicketReservation | null>> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return { ok: false, code: "UNAUTHORIZED", error: "Sessão expirada. Faça login novamente." };
  }

  const parsed = removeReservedSeatSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const sessionHash = await getOrCreateSessionTokenHash();
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase.rpc("remove_seat_from_reservation", {
    p_reservation_id: parsed.data.reservation_id,
    p_event_seat_id: parsed.data.event_seat_id,
    p_session_token_hash: sessionHash,
    p_user_id: ctx.user.id,
  });

  if (error) {
    const mapped = mapReservationRpcError(error.message);
    return { ok: false, code: mapped.code, error: mapped.message };
  }

  revalidatePath("/portal/comprar-ingressos");
  const result = data as ActiveTicketReservation;
  return { ok: true, data: result.status === "cancelled" ? null : result };
}

/**
 * Cancelamento voluntário da reserva — libera todos os assentos imediatamente no banco.
 */
export async function cancelTicketReservationAction(
  input: unknown
): Promise<ActionResult<{ released_seats: number }>> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return { ok: false, code: "UNAUTHORIZED", error: "Sessão expirada. Faça login novamente." };
  }

  const parsed = releaseReservationSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Reserva inválida." };
  }

  const sessionHash = await getOrCreateSessionTokenHash();
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase.rpc("release_ticket_reservation", {
    p_reservation_id: parsed.data.reservation_id,
    p_session_token_hash: sessionHash,
    p_user_id: ctx.user.id,
    p_reason: parsed.data.reason,
  });

  if (error) {
    const mapped = mapReservationRpcError(error.message);
    return { ok: false, code: mapped.code, error: mapped.message };
  }

  revalidatePath("/portal/comprar-ingressos");
  const res = (data ?? {}) as { released_seats?: number };
  return { ok: true, data: { released_seats: res.released_seats ?? 0 } };
}
