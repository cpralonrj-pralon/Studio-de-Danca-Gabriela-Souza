"use server";

import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { verifyQueueAdmissionForBuyer } from "@/actions/virtual-queue.actions";
import { getAuthenticatedContext } from "@/lib/auth/session";
import { getPaymentProviderAdapter } from "@/lib/payments/registry";
import { ProviderNotConfiguredError, ProviderOperationError } from "@/lib/payments/types";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  buildTicketPaymentIdempotencyKey,
  startTicketCheckoutSchema,
  type TicketPaymentTransactionRecord,
} from "@/lib/ticketing/online-checkout";
import { mapReservationRpcError } from "@/lib/ticketing/reservation-helpers";
import { applyNormalizedTicketPaymentEvent } from "@/lib/ticketing/ticket-webhook-processor";
import type { PaymentProviderConfig } from "@/types/online-payments";

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

async function getCurrentSessionHash(): Promise<string> {
  const store = await cookies();
  const raw = store.get("bt_ticket_session")?.value ?? "";
  return raw ? createHash("sha256").update(raw).digest("hex") : "";
}

/**
 * Inicia o pagamento online de uma reserva de assentos com cálculo 100% server-side,
 * extensão técnica curta (in_payment) e idempotência por reserva + método + valor.
 * Nunca simula pagamento caso não haja credenciais reais configuradas.
 */
export async function startTicketOnlineCheckoutAction(
  input: unknown
): Promise<
  ActionResult<{
    transaction: TicketPaymentTransactionRecord;
    paymentGraceUntil: string;
  }>
> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return { ok: false, code: "UNAUTHORIZED", error: "Faça login para finalizar a compra." };
  }

  const rl = await checkRateLimit(`ticket_checkout:${ctx.user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return { ok: false, code: "RATE_LIMITED", error: "Aguarde alguns segundos e tente novamente." };
  }

  const parsed = startTicketCheckoutSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados do comprador inválidos." };
  }

  const d = parsed.data;
  const sessionHash = await getCurrentSessionHash();
  const admin = createAdminSupabaseClient();

  // 1. Verifica provedor ativo configurado pela escola ANTES de colocar reserva em in_payment
  const { data: cfgRow } = await admin
    .from("payment_provider_configs")
    .select("*")
    .eq("school_id", ctx.school.id)
    .eq("is_active", true)
    .maybeSingle();

  if (!cfgRow) {
    return {
      ok: false,
      code: "NO_ACTIVE_PROVIDER",
      error:
        "O pagamento online ainda não foi ativado nas configurações financeiras da escola. Nenhum pagamento foi simulado — você pode finalizar com a bilheteria presencial/WhatsApp.",
    };
  }

  const config = cfgRow as PaymentProviderConfig;
  if (d.method === "pix" && !config.pix_enabled) {
    return { ok: false, error: "PIX online não está habilitado no provedor da escola." };
  }
  if (d.method === "credit_card" && !config.credit_card_enabled) {
    return { ok: false, error: "Cartão de crédito online não está habilitado no momento." };
  }
  if (d.method === "debit_card" && !config.debit_card_enabled) {
    return { ok: false, error: "Cartão de débito online não está habilitado no momento." };
  }

  const adapter = getPaymentProviderAdapter(config.provider);
  const { apiMissing } = adapter.getMissingCredentials();
  if (apiMissing.length > 0) {
    return {
      ok: false,
      code: "PROVIDER_NOT_CONFIGURED",
      error:
        "A escola ainda está finalizando a configuração das credenciais do provedor de pagamento no servidor. Nenhum pagamento foi simulado.",
    };
  }

  // 2. Salva nomes dos portadores (quando informados) na reserva
  if (d.holders.length > 0) {
    for (const h of d.holders) {
      if (!h.holder_name) continue;
      await admin
        .from("ticket_reservation_seats")
        .update({ holder_name: h.holder_name })
        .eq("reservation_id", d.reservation_id)
        .eq("event_seat_id", h.event_seat_id);
    }
  }

  // 3. Marca reserva como in_payment com extensão técnica curta e recebe valor oficial do PostgreSQL
  const userSupabase = await createServerSupabaseClient();
  const { data: rpcRes, error: rpcErr } = await userSupabase.rpc("start_payment_for_reservation", {
    p_reservation_id: d.reservation_id,
    p_session_token_hash: sessionHash,
    p_user_id: ctx.user.id,
  });

  if (rpcErr || !rpcRes) {
    const mapped = mapReservationRpcError(rpcErr?.message ?? "Erro ao iniciar pagamento.");
    return { ok: false, code: mapped.code, error: mapped.message };
  }

  const locked = rpcRes as {
    reservation_id: string;
    school_id: string;
    event_id: string;
    event_name: string;
    seat_count: number;
    subtotal_cents: number;
    total_cents: number;
    payment_grace_until: string;
  };

  // Valida admissão na Fila Virtual (se ativa)
  const queueCheck = await verifyQueueAdmissionForBuyer(locked.event_id, ctx.user.id);
  if (!queueCheck.allowed) {
    return { ok: false, code: "QUEUE_ADMISSION_REQUIRED", error: queueCheck.reason };
  }

  const effectiveInstallments =
    d.method === "credit_card" ? Math.min(d.installments, config.max_installments) : 1;

  // 4. Idempotência: se já existe transação pendente para mesma reserva + método + valor, reaproveita
  const idempotencyKey = buildTicketPaymentIdempotencyKey({
    reservationId: locked.reservation_id,
    method: d.method,
    amountCents: locked.total_cents,
    installments: effectiveInstallments,
  });

  const { data: existingTx } = await admin
    .from("ticket_payment_transactions")
    .select("*")
    .eq("school_id", ctx.school.id)
    .eq("idempotency_key", idempotencyKey)
    .in("status", ["created", "pending", "authorized", "paid"])
    .maybeSingle();

  if (existingTx) {
    return {
      ok: true,
      data: {
        transaction: existingTx as TicketPaymentTransactionRecord,
        paymentGraceUntil: locked.payment_grace_until,
      },
    };
  }

  // Resolve guardian_id vinculado ao usuário logado
  const supabase = await createServerSupabaseClient();
  const { data: guardianRow } = await supabase
    .from("guardians")
    .select("id")
    .eq("school_id", ctx.school.id)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const todayIsoDate = new Date().toISOString().slice(0, 10);
  const chargeRef = `TKT-${locked.reservation_id.slice(0, 8).toUpperCase()}`;
  const description = `Ingressos ${locked.event_name} (${locked.seat_count} lugar${locked.seat_count > 1 ? "es" : ""})`;

  try {
    const providerResult =
      d.method === "pix"
        ? await adapter.createPixCharge({
            schoolId: ctx.school.id,
            chargeId: locked.reservation_id,
            chargeNumber: chargeRef,
            description,
            amountCents: locked.total_cents,
            dueDate: todayIsoDate,
            expirationMinutes: Math.min(config.pix_expiration_minutes, 30),
            idempotencyKey,
            environment: config.environment,
            customer: {
              name: d.buyer_name,
              email: d.buyer_email,
              cpfCnpj: d.buyer_cpf || null,
              phone: d.buyer_phone,
            },
          })
        : await adapter.createCardCheckout({
            schoolId: ctx.school.id,
            chargeId: locked.reservation_id,
            chargeNumber: chargeRef,
            description,
            amountCents: locked.total_cents,
            method: d.method,
            installments: effectiveInstallments,
            idempotencyKey,
            environment: config.environment,
            successUrl: `${appUrl}/portal/meus-ingressos?pagamento=em_processamento`,
            cancelUrl: `${appUrl}/portal/comprar-ingressos?evento=${locked.event_id}`,
            customer: {
              name: d.buyer_name,
              email: d.buyer_email,
              cpfCnpj: d.buyer_cpf || null,
              phone: d.buyer_phone,
            },
          });

    let qrBase64 = providerResult.pixQrCodeBase64 ?? null;
    if (d.method === "pix" && !qrBase64 && providerResult.pixCopyPaste) {
      const dataUrl = await QRCode.toDataURL(providerResult.pixCopyPaste, { width: 280, margin: 1 });
      qrBase64 = dataUrl.replace(/^data:image\/png;base64,/, "");
    }

    const { data: insertedTx, error: insertErr } = await admin
      .from("ticket_payment_transactions")
      .insert({
        school_id: ctx.school.id,
        event_id: locked.event_id,
        reservation_id: locked.reservation_id,
        user_id: ctx.user.id,
        guardian_id: (guardianRow?.id as string | undefined) ?? null,
        buyer_name: d.buyer_name,
        buyer_email: d.buyer_email,
        buyer_phone: d.buyer_phone,
        buyer_cpf: d.buyer_cpf || null,
        provider: config.provider,
        environment: config.environment,
        method: d.method,
        installments: effectiveInstallments,
        idempotency_key: idempotencyKey,
        external_id: providerResult.externalId,
        subtotal_cents: locked.subtotal_cents,
        discount_cents: 0,
        convenience_fee_cents: 0,
        amount_cents: locked.total_cents,
        // Nunca confia em status otimista no momento da criação; aguarda webhook/reconciliação
        status: providerResult.status === "paid" ? "pending" : providerResult.status,
        pix_qr_code_base64: qrBase64,
        pix_copy_paste: providerResult.pixCopyPaste ?? null,
        pix_expires_at: providerResult.pixExpiresAt ?? locked.payment_grace_until,
        checkout_url: providerResult.checkoutUrl ?? null,
        provider_status: providerResult.providerStatus,
        provider_payload: providerResult.rawPayload,
      })
      .select("*")
      .single();

    if (insertErr) {
      return { ok: false, error: `Falha ao registrar transação: ${insertErr.message}` };
    }

    revalidatePath("/portal/comprar-ingressos");
    return {
      ok: true,
      data: {
        transaction: insertedTx as TicketPaymentTransactionRecord,
        paymentGraceUntil: locked.payment_grace_until,
      },
    };
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return {
        ok: false,
        code: err.code,
        error: "Credenciais do provedor de pagamento pendentes de configuração pela escola.",
      };
    }
    if (err instanceof ProviderOperationError) {
      return { ok: false, code: err.code, error: err.message };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao gerar pagamento online dos ingressos.",
    };
  }
}

/**
 * Consulta o status oficial de uma transação de bilheteria no servidor
 * (e reconcilia com o provedor se pendente, sem nunca confiar em retorno do navegador).
 */
export async function checkTicketPaymentStatusAction(
  transactionId: string
): Promise<
  ActionResult<{
    status: string;
    sale_id: string | null;
    failure_reason: string | null;
  }>
> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return { ok: false, error: "Sessão expirada." };
  }

  const admin = createAdminSupabaseClient();
  const { data: tx, error } = await admin
    .from("ticket_payment_transactions")
    .select("*")
    .eq("id", transactionId)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  if (error || !tx) {
    return { ok: false, error: "Transação não encontrada." };
  }

  // Se ainda está pendente e temos external_id + credenciais, reconcilia diretamente com o provedor
  if (
    (tx.status === "created" || tx.status === "pending" || tx.status === "authorized") &&
    tx.external_id
  ) {
    const adapter = getPaymentProviderAdapter(tx.provider);
    if (adapter.getMissingCredentials().apiMissing.length === 0) {
      try {
        const live = await adapter.getTransactionStatus(tx.external_id, tx.environment);
        if (live.status === "paid" || live.status === "failed" || live.status === "cancelled" || live.status === "expired") {
          const kindMap = {
            paid: "payment.paid",
            failed: "payment.failed",
            cancelled: "payment.cancelled",
            expired: "payment.expired",
          } as const;

          await applyNormalizedTicketPaymentEvent({
            transactionId: tx.id as string,
            environment: tx.environment,
            event: {
              provider: tx.provider,
              eventId: `reconcile_${tx.id}_${live.status}`,
              eventType: `reconcile.${live.status}`,
              kind: kindMap[live.status],
              externalTransactionId: tx.external_id,
              amountCents: Number(tx.amount_cents),
              paidAt: live.paidAt ?? new Date().toISOString(),
              providerStatus: live.providerStatus,
              failureReason: live.failureReason ?? null,
              cardBrand: live.cardBrand ?? null,
              cardLast4: live.cardLast4 ?? null,
              rawPayload: live.rawPayload,
            },
          });

          const { data: refreshed } = await admin
            .from("ticket_payment_transactions")
            .select("status, sale_id, failure_reason")
            .eq("id", tx.id)
            .single();

          if (refreshed) {
            if (refreshed.status === "paid") {
              revalidatePath("/portal/meus-ingressos");
              revalidatePath("/portal/comprar-ingressos");
            }
            return {
              ok: true,
              data: {
                status: refreshed.status as string,
                sale_id: (refreshed.sale_id as string | null) ?? null,
                failure_reason: (refreshed.failure_reason as string | null) ?? null,
              },
            };
          }
        }
      } catch {
        // Silencioso: aguarda próximo webhook/poll
      }
    }
  }

  return {
    ok: true,
    data: {
      status: tx.status as string,
      sale_id: (tx.sale_id as string | null) ?? null,
      failure_reason: (tx.failure_reason as string | null) ?? null,
    },
  };
}
