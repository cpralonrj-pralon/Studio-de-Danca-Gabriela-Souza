"use server";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getAuthenticatedContext, requirePermission } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  configureVirtualQueueSchema,
  estimateQueueWaitMinutes,
  resolveQueueUiState,
  type VirtualQueueConfigRecord,
  type VirtualQueueStatusPayload,
} from "@/lib/ticketing/queue-engine";
import { signQueueAccessToken, verifyQueueAccessToken } from "@/lib/ticketing/queue-token";

const QUEUE_SESSION_COOKIE = "bt_queue_session";

function admissionCookieName(eventId: string) {
  return `bt_queue_admit_${eventId.replace(/[^a-f0-9]/gi, "").slice(0, 12)}`;
}

function hashValue(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

async function getOrCreateQueueSessionHash(
  allowSetCookie: boolean,
  fallbackUserId?: string
): Promise<string> {
  const store = await cookies();
  let raw = store.get(QUEUE_SESSION_COOKIE)?.value;
  if (!raw || raw.length < 24) {
    if (!allowSetCookie) {
      return hashValue(fallbackUserId ? `ssr-user:${fallbackUserId}` : randomBytes(24).toString("hex"));
    }
    raw = randomBytes(24).toString("hex");
    try {
      store.set(QUEUE_SESSION_COOKIE, raw, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 12,
      });
    } catch {
      // Next.js impede modificar cookies fora de Server Actions / Route Handlers
    }
  }
  return hashValue(raw);
}

async function ensureLotteryExecutedFallback(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  queue: VirtualQueueConfigRecord & { school_id?: string }
): Promise<void> {
  if (queue.lottery_executed_at) return;
  if (queue.sales_open_at && new Date(queue.sales_open_at).getTime() > Date.now()) return;

  const seed = randomBytes(16).toString("hex");
  const seedHash = hashValue(seed);

  const { data: waitingRows } = await admin
    .from("virtual_queue_entries")
    .select("id")
    .eq("queue_id", queue.id)
    .eq("status", "waiting_room")
    .eq("entered_before_open", true);

  const ranked = [...(waitingRows ?? [])].sort((a, b) => {
    const ha = hashValue(`${seed}:${a.id as string}`);
    const hb = hashValue(`${seed}:${b.id as string}`);
    return ha.localeCompare(hb);
  });

  for (let i = 0; i < ranked.length; i++) {
    await admin
      .from("virtual_queue_entries")
      .update({ assigned_position: i + 1, status: "queued" })
      .eq("id", ranked[i].id as string);
  }

  const nowIso = new Date().toISOString();
  await admin
    .from("virtual_queues")
    .update({ lottery_executed_at: nowIso, lottery_seed_hash: seedHash })
    .eq("id", queue.id)
    .is("lottery_executed_at", null);

  if (queue.school_id) {
    await admin.from("virtual_queue_events").insert({
      queue_id: queue.id,
      school_id: queue.school_id,
      event_id: queue.event_id,
      actor_id: null,
      event_type: "lottery_executed",
      metadata: {
        seed_hash: seedHash,
        assigned_waiting_room_count: ranked.length,
        executed_at: nowIso,
        executor: "server_fallback_pre_0020",
      },
    });
  }
}

/**
 * Carrega configuração da fila virtual de uma apresentação (tolera ausência da migration 0017).
 */
export async function getEventVirtualQueueConfig(
  eventId: string
): Promise<{ config: VirtualQueueConfigRecord | null; migration0017Applied: boolean }> {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("virtual_queues")
    .select("*")
    .eq("event_id", eventId)
    .maybeSingle();

  if (error) {
    return { config: null, migration0017Applied: false };
  }

  return {
    config: (data as VirtualQueueConfigRecord | null) ?? null,
    migration0017Applied: true,
  };
}

/**
 * Entra na Sala de Espera / Fila Virtual (ou recupera posição existente sem duplicar)
 * e retorna o estado atual + emite token HMAC httpOnly quando admitido.
 */
export async function joinOrSyncVirtualQueue(
  eventId: string,
  options: { setCookies?: boolean } = { setCookies: true }
): Promise<VirtualQueueStatusPayload> {
  const ctx = await getAuthenticatedContext();
  const canSetCookies = options.setCookies !== false;
  const sessionHash = await getOrCreateQueueSessionHash(canSetCookies, ctx?.user.id);
  const identityKey = ctx ? `user:${ctx.user.id}` : `sess:${sessionHash}`;

  const rl = await checkRateLimit(`vqueue:${eventId}:${identityKey}`, 60, 60_000);
  const nowIso = new Date().toISOString();

  const admin = createAdminSupabaseClient();
  const { data: queueRow, error: queueErr } = await admin
    .from("virtual_queues")
    .select("*")
    .eq("event_id", eventId)
    .maybeSingle();

  if (queueErr || !queueRow || !queueRow.is_enabled) {
    return {
      queue_enabled: false,
      queue_id: null,
      event_id: eventId,
      ui_state: "bypass",
      entry_id: null,
      admission_id: null,
      assigned_position: null,
      ahead_count: null,
      estimated_wait_minutes: null,
      sales_open_at: null,
      sales_close_at: null,
      admission_expires_at: null,
      is_paused: false,
      server_now: nowIso,
    };
  }

  const queue = queueRow as VirtualQueueConfigRecord;

  if (!rl.allowed) {
    return {
      queue_enabled: true,
      queue_id: queue.id,
      event_id: eventId,
      ui_state: "queued",
      entry_id: null,
      admission_id: null,
      assigned_position: null,
      ahead_count: null,
      estimated_wait_minutes: null,
      sales_open_at: queue.sales_open_at,
      sales_close_at: queue.sales_close_at,
      admission_expires_at: null,
      is_paused: queue.is_paused,
      server_now: nowIso,
    };
  }

  // 1. Cria ou recupera entrada única (reconexão sem duplicar!)
  // Usa o cliente autenticado quando há sessão (auth.uid() preenchido) e admin caso contrário.
  const rpcClient = ctx ? await createServerSupabaseClient() : admin;
  let { data: entryRpc, error: entryErr } = await rpcClient.rpc("create_queue_entry", {
    p_event_id: eventId,
    p_identity_key: identityKey,
    p_session_token_hash: sessionHash,
    p_user_id: ctx?.user.id ?? null,
  });

  // Fallback transparente caso o banco ainda esteja pré-0020 (gen_random_bytes ou is_trusted_server_context)
  if (
    entryErr &&
    (entryErr.message.includes("gen_random_bytes") || entryErr.message.includes("UNAUTHORIZED"))
  ) {
    if (entryErr.message.includes("gen_random_bytes")) {
      await ensureLotteryExecutedFallback(admin, queue as VirtualQueueConfigRecord & { school_id?: string });
    }
    const retry = await rpcClient.rpc("create_queue_entry", {
      p_event_id: eventId,
      p_identity_key: identityKey,
      p_session_token_hash: sessionHash,
      p_user_id: ctx?.user.id ?? null,
    });
    entryRpc = retry.data;
    entryErr = retry.error;
  }

  if (entryErr || !entryRpc) {
    return {
      queue_enabled: true,
      queue_id: queue.id,
      event_id: eventId,
      ui_state: "waiting_room",
      entry_id: null,
      admission_id: null,
      assigned_position: null,
      ahead_count: null,
      estimated_wait_minutes: null,
      sales_open_at: queue.sales_open_at,
      sales_close_at: queue.sales_close_at,
      admission_expires_at: null,
      is_paused: queue.is_paused,
      server_now: nowIso,
    };
  }

  const entryRes = entryRpc as {
    queue_enabled?: boolean;
    status?: string;
    entry_id?: string;
    token_jti?: string;
    assigned_position?: number | null;
  };

  if (entryRes.status === "sales_closed") {
    return {
      queue_enabled: true,
      queue_id: queue.id,
      event_id: eventId,
      ui_state: "sales_closed",
      entry_id: null,
      admission_id: null,
      assigned_position: null,
      ahead_count: null,
      estimated_wait_minutes: null,
      sales_open_at: queue.sales_open_at,
      sales_close_at: queue.sales_close_at,
      admission_expires_at: null,
      is_paused: queue.is_paused,
      server_now: nowIso,
    };
  }

  // 2. Se já passou da abertura e não está pausada, tenta liberar lote progressivo conforme capacidade
  if (
    !queue.is_paused &&
    (!queue.sales_open_at || new Date(queue.sales_open_at).getTime() <= Date.now())
  ) {
    const admitRes = await admin.rpc("admit_queue_batch", {
      p_queue_id: queue.id,
      p_max_to_admit: null,
      p_actor_id: null,
      p_force_when_paused: false,
    });
    if (admitRes.error && admitRes.error.message.includes("gen_random_bytes")) {
      await ensureLotteryExecutedFallback(admin, queue);
      await admin.rpc("admit_queue_batch", {
        p_queue_id: queue.id,
        p_max_to_admit: null,
        p_actor_id: null,
        p_force_when_paused: false,
      });
    }
  }

  // 3. Relê estado atualizado da entrada e eventual admissão ativa
  const { data: freshEntry } = await admin
    .from("virtual_queue_entries")
    .select("id, status, assigned_position, token_jti")
    .eq("id", entryRes.entry_id ?? "")
    .maybeSingle();

  const entryStatus = (freshEntry?.status as string | undefined) ?? entryRes.status ?? "queued";
  const assignedPos =
    typeof freshEntry?.assigned_position === "number"
      ? freshEntry.assigned_position
      : (entryRes.assigned_position ?? null);

  let admissionId: string | null = null;
  let admissionExpiresAt: string | null = null;

  if (entryStatus === "admitted" && freshEntry?.id) {
    const { data: adm } = await admin
      .from("virtual_queue_admissions")
      .select("id, expires_at")
      .eq("entry_id", freshEntry.id)
      .eq("status", "active")
      .gt("expires_at", new Date().toISOString())
      .order("admitted_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (adm) {
      admissionId = adm.id as string;
      admissionExpiresAt = adm.expires_at as string;

      if (options.setCookies !== false) {
        const expUnix = Math.floor(new Date(admissionExpiresAt).getTime() / 1000);
        const signed = signQueueAccessToken({
          entryId: freshEntry.id as string,
          admissionId,
          eventId,
          jti: freshEntry.token_jti as string,
          exp: expUnix,
        });
        const store = await cookies();
        store.set(admissionCookieName(eventId), signed, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: Math.max(60, expUnix - Math.floor(Date.now() / 1000)),
        });
      }
    }
  }

  let aheadCount: number | null = null;
  if (entryStatus === "queued" && assignedPos !== null) {
    const { count } = await admin
      .from("virtual_queue_entries")
      .select("id", { count: "exact", head: true })
      .eq("queue_id", queue.id)
      .eq("status", "queued")
      .lt("assigned_position", assignedPos);
    aheadCount = count ?? 0;
  }

  const uiState = resolveQueueUiState({
    queueEnabled: true,
    entryStatus,
    aheadCount,
    batchSize: queue.batch_size,
    salesOpenAt: queue.sales_open_at,
    salesCloseAt: queue.sales_close_at,
    admissionExpiresAt,
  });

  return {
    queue_enabled: true,
    queue_id: queue.id,
    event_id: eventId,
    ui_state: uiState,
    entry_id: (freshEntry?.id as string | undefined) ?? null,
    admission_id: admissionId,
    assigned_position: assignedPos,
    ahead_count: aheadCount,
    estimated_wait_minutes:
      uiState === "queued" || uiState === "almost_your_turn"
        ? estimateQueueWaitMinutes({ aheadCount, batchSize: queue.batch_size })
        : null,
    sales_open_at: queue.sales_open_at,
    sales_close_at: queue.sales_close_at,
    admission_expires_at: admissionExpiresAt,
    is_paused: queue.is_paused,
    server_now: new Date().toISOString(),
  };
}

/**
 * Guard anti-fraude server-side: impede que um comprador burle a Fila Virtual
 * chamando reserveSeatsAction diretamente sem admissão válida no banco + token HMAC.
 */
export async function verifyQueueAdmissionForBuyer(
  eventId: string,
  userId: string
): Promise<{ allowed: true; admissionId: string | null } | { allowed: false; reason: string }> {
  const admin = createAdminSupabaseClient();
  const { data: queueRow, error } = await admin
    .from("virtual_queues")
    .select("id, is_enabled, sales_open_at")
    .eq("event_id", eventId)
    .maybeSingle();

  // Se migration 0017 não aplicada ou fila desativada para este espetáculo → acesso livre
  if (error || !queueRow || !queueRow.is_enabled) {
    return { allowed: true, admissionId: null };
  }

  // Bloqueia reserva caso o horário oficial de abertura ainda esteja no futuro
  if (
    queueRow.sales_open_at &&
    new Date(queueRow.sales_open_at as string).getTime() > Date.now()
  ) {
    return {
      allowed: false,
      reason: "As vendas ainda não abriram. Aguarde na Sala de Espera até o horário oficial.",
    };
  }

  // Expira admissões vencidas
  await admin.rpc("expire_queue_admissions", { p_event_id: eventId });

  // 1. Verifica cookie HMAC assinado (se presente)
  const store = await cookies();
  const cookieToken = store.get(admissionCookieName(eventId))?.value;
  if (cookieToken) {
    const verified = verifyQueueAccessToken(cookieToken, eventId);
    if (verified.valid) {
      const { data: adm } = await admin
        .from("virtual_queue_admissions")
        .select("id, status, expires_at")
        .eq("id", verified.payload.admissionId)
        .eq("entry_id", verified.payload.entryId)
        .eq("status", "active")
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();

      if (adm) {
        return { allowed: true, admissionId: adm.id as string };
      }
    }
  }

  // 2. Fallback de reconexão: valida diretamente na entrada do usuário autenticado no banco
  const { data: entry } = await admin
    .from("virtual_queue_entries")
    .select("id, status")
    .eq("queue_id", queueRow.id)
    .eq("identity_key", `user:${userId}`)
    .eq("status", "admitted")
    .maybeSingle();

  if (entry) {
    const { data: adm } = await admin
      .from("virtual_queue_admissions")
      .select("id")
      .eq("entry_id", entry.id)
      .eq("status", "active")
      .gt("expires_at", new Date().toISOString())
      .limit(1)
      .maybeSingle();

    if (adm) {
      return { allowed: true, admissionId: adm.id as string };
    }
  }

  return {
    allowed: false,
    reason:
      "Acesso bloqueado pela Fila Virtual: aguarde sua vez na sala de espera antes de reservar assentos.",
  };
}

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export async function configureVirtualQueueAction(
  input: unknown
): Promise<ActionResult<{ queueId: string }>> {
  const { user, school } = await requirePermission("events:manage");
  const parsed = configureVirtualQueueSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Configuração inválida." };
  }

  const d = parsed.data;
  const admin = createAdminSupabaseClient();

  const { data: ev } = await admin
    .from("events")
    .select("id, sales_close_at")
    .eq("id", d.event_id)
    .eq("school_id", school.id)
    .maybeSingle();

  if (!ev) {
    return { ok: false, error: "Apresentação não encontrada nesta escola." };
  }

  // Mantém a janela de vendas do espetáculo coerente com a Fila Virtual (evita selo "Encerrado" por data antiga)
  if (d.is_enabled) {
    const staleClose =
      Boolean(ev.sales_close_at) &&
      new Date(ev.sales_close_at as string).getTime() <= Date.now();
    const syncEventPatch: Record<string, unknown> = {};
    if (d.sales_open_at) {
      syncEventPatch.sales_open_at = d.sales_open_at;
    }
    if (d.sales_close_at) {
      syncEventPatch.sales_close_at = d.sales_close_at;
    } else if (staleClose) {
      syncEventPatch.sales_close_at = null;
    }
    if (Object.keys(syncEventPatch).length > 0) {
      await admin
        .from("events")
        .update(syncEventPatch)
        .eq("id", d.event_id)
        .eq("school_id", school.id);
    }
  }

  const isFutureOpening =
    d.is_enabled &&
    Boolean(d.sales_open_at) &&
    new Date(d.sales_open_at!).getTime() > Date.now();

  const { data: upserted, error } = await admin
    .from("virtual_queues")
    .upsert(
      {
        school_id: school.id,
        event_id: d.event_id,
        is_enabled: d.is_enabled,
        waiting_room_minutes_before: d.waiting_room_minutes_before,
        sales_open_at: d.sales_open_at || null,
        sales_close_at: d.sales_close_at || null,
        batch_size: d.batch_size,
        max_concurrent_buyers: d.max_concurrent_buyers,
        admission_ttl_minutes: d.admission_ttl_minutes,
        max_tickets_per_purchase: d.max_tickets_per_purchase,
        require_auth: d.require_auth,
        is_paused: d.is_paused,
        updated_by: user.id,
        ...(isFutureOpening
          ? {
              lottery_executed_at: null,
              lottery_seed_hash: null,
              last_batch_number: 0,
            }
          : {}),
      },
      { onConflict: "event_id" }
    )
    .select("id")
    .single();

  if (error) {
    return {
      ok: false,
      error: `Falha ao configurar fila virtual (${error.message}). Aplique a migration 0017 no Supabase.`,
    };
  }

  // Se o admin reagendou a abertura para um horário futuro, encerra admissões antigas e retorna
  // as entradas ativas para a Sala de Espera para que o novo sorteio aconteça na abertura!
  if (isFutureOpening) {
    await admin
      .from("virtual_queue_admissions")
      .update({
        status: "released",
        released_at: new Date().toISOString(),
        release_reason: "sales_open_rescheduled",
      })
      .eq("queue_id", upserted.id)
      .eq("status", "active");

    await admin
      .from("virtual_queue_entries")
      .update({
        status: "waiting_room",
        entered_before_open: true,
        assigned_position: null,
      })
      .eq("queue_id", upserted.id)
      .in("status", ["admitted", "queued", "expired"]);
  }

  await admin.from("virtual_queue_events").insert({
    queue_id: upserted.id,
    school_id: school.id,
    event_id: d.event_id,
    actor_id: user.id,
    event_type: "queue_configured",
    metadata: {
      is_enabled: d.is_enabled,
      batch_size: d.batch_size,
      max_concurrent_buyers: d.max_concurrent_buyers,
      is_paused: d.is_paused,
      sales_open_at: d.sales_open_at || null,
    },
  });

  await admin.from("audit_logs").insert({
    school_id: school.id,
    actor_id: user.id,
    action: "VIRTUAL_QUEUE_CONFIGURED",
    entity_type: "virtual_queues",
    entity_id: upserted.id,
    new_data: d,
  });

  revalidatePath(`/admin/espetaculos/${d.event_id}`);
  revalidatePath("/portal/comprar-ingressos");
  return { ok: true, data: { queueId: upserted.id as string } };
}

export async function triggerManualQueueBatchAction(
  eventId: string,
  maxToAdmit?: number
): Promise<ActionResult<{ admittedCount: number }>> {
  const { user, school } = await requirePermission("events:manage");
  const admin = createAdminSupabaseClient();

  const { data: queue } = await admin
    .from("virtual_queues")
    .select("id")
    .eq("event_id", eventId)
    .eq("school_id", school.id)
    .maybeSingle();

  if (!queue) {
    return { ok: false, error: "Fila virtual não configurada para esta apresentação." };
  }

  const { data, error } = await admin.rpc("admit_queue_batch", {
    p_queue_id: queue.id,
    p_max_to_admit: maxToAdmit ?? null,
    p_actor_id: user.id,
    p_force_when_paused: true,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const res = (data ?? {}) as { admitted_count?: number };
  revalidatePath(`/admin/espetaculos/${eventId}`);
  return { ok: true, data: { admittedCount: res.admitted_count ?? 0 } };
}

export async function toggleVirtualQueuePauseAction(
  eventId: string,
  isPaused: boolean
): Promise<ActionResult<{ isPaused: boolean }>> {
  const { user, school } = await requirePermission("events:manage");
  const admin = createAdminSupabaseClient();

  const { data: queue, error } = await admin
    .from("virtual_queues")
    .update({ is_paused: isPaused, updated_by: user.id })
    .eq("event_id", eventId)
    .eq("school_id", school.id)
    .select("id")
    .single();

  if (error || !queue) {
    return { ok: false, error: error?.message ?? "Fila não encontrada." };
  }

  await admin.from("virtual_queue_events").insert({
    queue_id: queue.id,
    school_id: school.id,
    event_id: eventId,
    actor_id: user.id,
    event_type: isPaused ? "queue_paused" : "queue_resumed",
    metadata: { is_paused: isPaused },
  });

  revalidatePath(`/admin/espetaculos/${eventId}`);
  return { ok: true, data: { isPaused } };
}
