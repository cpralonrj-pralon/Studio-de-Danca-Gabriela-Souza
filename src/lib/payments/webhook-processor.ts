import "server-only";

import { createHash } from "node:crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { sendBillingReceiptEmail } from "@/lib/email/billing-mailer";
import type { BillingReceiptListItem } from "@/types/financial";
import type {
  OnlinePaymentEnvironment,
  OnlinePaymentProvider,
  OnlineTransactionStatus,
} from "@/types/online-payments";
import { getPaymentProviderAdapter, isSupportedOnlineProvider } from "./registry";
import type { NormalizedWebhookEvent } from "./types";
import { applyNormalizedTicketPaymentEvent } from "@/lib/ticketing/ticket-webhook-processor";

const SENSITIVE_HEADER_KEYS = new Set([
  "authorization",
  "cookie",
  "asaas-access-token",
  "x-api-key",
]);

function sanitizeWebhookHeaders(headers: Headers): Record<string, string> {
  const safe: Record<string, string> = {};
  headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (SENSITIVE_HEADER_KEYS.has(lower)) {
      safe[lower] = "[REDACTED]";
    } else if (
      lower === "content-type" ||
      lower === "user-agent" ||
      lower === "x-request-id" ||
      lower === "x-signature" ||
      lower === "stripe-signature" ||
      lower === "x-hub-signature-256" ||
      lower === "x-forwarded-for"
    ) {
      safe[lower] = value.slice(0, 256);
    }
  });
  return safe;
}

export interface ProcessWebhookOutcome {
  ok: boolean;
  httpStatus: number;
  status: "processed" | "ignored_duplicate" | "invalid_signature" | "ignored_unmatched" | "failed";
  eventId?: string;
  transactionId?: string;
  message: string;
}

async function dispatchReceiptEmailNonBlocking(receiptId: string | null | undefined) {
  if (!receiptId) return;
  try {
    const admin = createAdminSupabaseClient();
    const { data: receipt } = await admin
      .from("billing_receipts")
      .select("*")
      .eq("id", receiptId)
      .maybeSingle();

    if (!receipt) return;
    const typedReceipt = receipt as BillingReceiptListItem;
    const recipient =
      typeof typedReceipt.snapshot?.guardian_email === "string"
        ? typedReceipt.snapshot.guardian_email
        : null;
    if (!recipient) return;

    const mail = await sendBillingReceiptEmail(typedReceipt, recipient);
    await admin.from("billing_receipt_deliveries").insert({
      school_id: typedReceipt.school_id,
      receipt_id: typedReceipt.id,
      channel: "email",
      recipient,
      status: mail.sent ? "sent" : "failed",
      provider: mail.provider ?? null,
      error_message: mail.error ?? null,
    });
  } catch {
    // Falha de e-mail nunca reverte confirmação financeira já gravada
  }
}

export async function applyNormalizedTransactionEvent(params: {
  transactionId: string;
  event: NormalizedWebhookEvent;
  environment?: OnlinePaymentEnvironment;
}): Promise<{ applied: boolean; receiptId?: string | null; note: string }> {
  const admin = createAdminSupabaseClient();
  const { transactionId, event } = params;

  // Caso o evento (ex.: Mercado Pago) não traga o status final, consulta no provedor se configurado
  let effectiveKind = event.kind;
  let effectiveStatus = event.providerStatus;
  let effectivePaidAt = event.paidAt;
  let effectiveCardBrand = event.cardBrand;
  let effectiveCardLast4 = event.cardLast4;
  let effectiveFailure = event.failureReason;
  let effectivePayload = event.rawPayload;

  if (
    event.provider === "mercado_pago" &&
    event.externalTransactionId &&
    (effectiveKind === "payment.pending" || effectiveKind === "unknown")
  ) {
    const adapter = getPaymentProviderAdapter("mercado_pago");
    if (adapter.getMissingCredentials().apiMissing.length === 0) {
      const live = await adapter.getTransactionStatus(
        event.externalTransactionId,
        params.environment ?? "sandbox"
      );
      effectiveStatus = live.providerStatus;
      effectivePaidAt = live.paidAt ?? effectivePaidAt;
      effectiveCardBrand = live.cardBrand ?? effectiveCardBrand;
      effectiveCardLast4 = live.cardLast4 ?? effectiveCardLast4;
      effectiveFailure = live.failureReason ?? effectiveFailure;
      effectivePayload = live.rawPayload;
      if (live.status === "paid") effectiveKind = "payment.paid";
      else if (live.status === "refunded") effectiveKind = "payment.refunded";
      else if (live.status === "failed") effectiveKind = "payment.failed";
      else if (live.status === "cancelled") effectiveKind = "payment.cancelled";
      else if (live.status === "expired") effectiveKind = "payment.expired";
      else if (live.status === "authorized") effectiveKind = "payment.authorized";
    }
  }

  if (effectiveKind === "payment.paid") {
    const { data, error } = await admin.rpc("confirm_online_payment_transaction", {
      p_transaction_id: transactionId,
      p_paid_at: effectivePaidAt ?? new Date().toISOString(),
      p_provider_status: effectiveStatus,
      p_provider_payload: effectivePayload,
      p_card_brand: effectiveCardBrand,
      p_card_last4: effectiveCardLast4,
    });
    if (error) throw new Error(error.message);
    const result = (data ?? {}) as { already_confirmed?: boolean; receipt_id?: string | null };
    if (!result.already_confirmed && result.receipt_id) {
      await dispatchReceiptEmailNonBlocking(result.receipt_id);
    }
    return {
      applied: true,
      receiptId: result.receipt_id ?? null,
      note: result.already_confirmed
        ? "Transação já estava confirmada (idempotência)."
        : "Pagamento online confirmado e recibo emitido.",
    };
  }

  if (effectiveKind === "payment.refunded") {
    const { data, error } = await admin.rpc("mark_online_payment_refunded", {
      p_transaction_id: transactionId,
      p_reason: `Estorno confirmado via webhook (${event.provider})`,
      p_amount_cents: event.amountCents,
      p_provider_status: effectiveStatus,
      p_provider_payload: effectivePayload,
      p_operator_id: null,
    });
    if (error) throw new Error(error.message);
    const result = (data ?? {}) as { already_refunded?: boolean };
    return {
      applied: true,
      note: result.already_refunded
        ? "Estorno já registrado anteriormente."
        : "Estorno online aplicado e documento EST emitido.",
    };
  }

  const nonSettledMap: Partial<Record<NormalizedWebhookEvent["kind"], OnlineTransactionStatus>> = {
    "payment.pending": "pending",
    "payment.authorized": "authorized",
    "payment.failed": "failed",
    "payment.expired": "expired",
    "payment.cancelled": "cancelled",
  };

  const targetStatus = nonSettledMap[effectiveKind];
  if (!targetStatus) {
    return { applied: false, note: `Evento '${event.eventType}' não altera o estado financeiro.` };
  }

  const { error } = await admin.rpc("reconcile_online_payment_status", {
    p_transaction_id: transactionId,
    p_new_status: targetStatus,
    p_provider_status: effectiveStatus,
    p_failure_reason: effectiveFailure,
    p_provider_payload: effectivePayload,
  });
  if (error) throw new Error(error.message);

  return { applied: true, note: `Status reconciliado para ${targetStatus}.` };
}

/**
 * Pipeline server-only para recebimento, validação de assinatura, idempotência
 * e processamento transacional de webhooks de pagamento.
 */
export async function processIncomingPaymentWebhook(params: {
  providerParam: string;
  rawBody: string;
  headers: Headers;
}): Promise<ProcessWebhookOutcome> {
  const { providerParam, rawBody, headers } = params;

  if (!isSupportedOnlineProvider(providerParam)) {
    return {
      ok: false,
      httpStatus: 400,
      status: "failed",
      message: "Provedor de pagamento não suportado.",
    };
  }

  const provider: OnlinePaymentProvider = providerParam;
  const adapter = getPaymentProviderAdapter(provider);
  const admin = createAdminSupabaseClient();
  const safeHeaders = sanitizeWebhookHeaders(headers);

  // 1. Validação criptográfica obrigatória da assinatura
  const verification = adapter.verifyWebhookSignature(rawBody, headers);
  if (!verification.valid) {
    const hashId = createHash("sha256")
      .update(`${provider}:invalid:${Date.now()}:${rawBody.slice(0, 512)}`)
      .digest("hex")
      .slice(0, 32);

    let safeJson: Record<string, unknown> = {};
    try {
      safeJson = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      safeJson = { raw_preview: rawBody.slice(0, 500) };
    }

    await admin.from("payment_webhook_events").insert({
      provider,
      event_id: `invalid_${hashId}`,
      event_type: "SIGNATURE_REJECTED",
      signature_valid: false,
      processing_status: "failed",
      error_message: verification.reason ?? "Assinatura inválida.",
      request_headers: safeHeaders,
      raw_payload: safeJson,
    });

    return {
      ok: false,
      httpStatus: 401,
      status: "invalid_signature",
      message: verification.reason ?? "Assinatura de webhook inválida.",
    };
  }

  // 2. Parsing e normalização do payload
  let normalized: NormalizedWebhookEvent;
  try {
    normalized = adapter.parseWebhookEvent(rawBody, headers);
  } catch (err) {
    return {
      ok: false,
      httpStatus: 400,
      status: "failed",
      message: err instanceof Error ? err.message : "Payload JSON inválido.",
    };
  }

  // 3. Localiza transação correspondente pelo external_id
  let matchedTx: { id: string; school_id: string; environment: OnlinePaymentEnvironment } | null =
    null;
  if (normalized.externalTransactionId) {
    const { data } = await admin
      .from("payment_transactions")
      .select("id, school_id, environment")
      .eq("provider", provider)
      .eq("external_id", normalized.externalTransactionId)
      .maybeSingle();

    if (data) {
      matchedTx = data as { id: string; school_id: string; environment: OnlinePaymentEnvironment };
    }
  }

  // 4. Registro idempotente do evento (UNIQUE (provider, event_id))
  const { data: insertedEvent, error: insertError } = await admin
    .from("payment_webhook_events")
    .insert({
      school_id: matchedTx?.school_id ?? null,
      provider,
      event_id: normalized.eventId,
      event_type: normalized.eventType,
      external_transaction_id: normalized.externalTransactionId,
      payment_transaction_id: matchedTx?.id ?? null,
      signature_valid: true,
      processing_status: "received",
      request_headers: safeHeaders,
      raw_payload: normalized.rawPayload,
    })
    .select("id")
    .single();

  if (insertError) {
    // Código 23505 = violação de UNIQUE(provider, event_id) => evento duplicado!
    if (insertError.code === "23505") {
      const { data: existing } = await admin
        .from("payment_webhook_events")
        .select("id, attempts, processing_status")
        .eq("provider", provider)
        .eq("event_id", normalized.eventId)
        .maybeSingle();

      if (existing) {
        await admin
          .from("payment_webhook_events")
          .update({
            attempts: (existing.attempts ?? 1) + 1,
            processing_status:
              existing.processing_status === "processed"
                ? "processed"
                : "ignored_duplicate",
          })
          .eq("id", existing.id);
      }

      return {
        ok: true,
        httpStatus: 200,
        status: "ignored_duplicate",
        eventId: normalized.eventId,
        message: "Evento duplicado ignorado de forma idempotente.",
      };
    }

    return {
      ok: false,
      httpStatus: 500,
      status: "failed",
      message: `Falha ao persistir evento de webhook: ${insertError.message}`,
    };
  }

  const webhookRowId = insertedEvent.id as string;

  if (!matchedTx) {
    // Fallback unificado: verifica se o pagamento pertence à Bilheteria Online (ticket_payment_transactions)
    if (normalized.externalTransactionId) {
      const { data: ticketTx } = await admin
        .from("ticket_payment_transactions")
        .select("id, school_id, environment")
        .eq("provider", provider)
        .eq("external_id", normalized.externalTransactionId)
        .maybeSingle();

      if (ticketTx) {
        try {
          const applied = await applyNormalizedTicketPaymentEvent({
            transactionId: ticketTx.id as string,
            event: normalized,
            environment: ticketTx.environment as OnlinePaymentEnvironment,
          });
          await admin
            .from("payment_webhook_events")
            .update({
              school_id: ticketTx.school_id,
              processing_status: "processed",
              error_message: null,
              processed_at: new Date().toISOString(),
            })
            .eq("id", webhookRowId);

          return {
            ok: true,
            httpStatus: 200,
            status: "processed",
            eventId: normalized.eventId,
            transactionId: ticketTx.id as string,
            message: applied.note,
          };
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : "Erro ao processar webhook de bilheteria.";
          await admin
            .from("payment_webhook_events")
            .update({
              school_id: ticketTx.school_id,
              processing_status: "failed",
              error_message: errMsg,
              processed_at: new Date().toISOString(),
            })
            .eq("id", webhookRowId);

          return {
            ok: false,
            httpStatus: 500,
            status: "failed",
            eventId: normalized.eventId,
            transactionId: ticketTx.id as string,
            message: errMsg,
          };
        }
      }
    }

    await admin
      .from("payment_webhook_events")
      .update({
        processing_status: "processed",
        error_message: "Nenhuma transação local encontrada para external_transaction_id.",
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookRowId);

    return {
      ok: true,
      httpStatus: 200,
      status: "ignored_unmatched",
      eventId: normalized.eventId,
      message: "Evento registrado, mas sem transação local correspondente.",
    };
  }

  // 5. Processamento transacional via RPC server-only
  try {
    const applied = await applyNormalizedTransactionEvent({
      transactionId: matchedTx.id,
      event: normalized,
      environment: matchedTx.environment,
    });

    await admin
      .from("payment_webhook_events")
      .update({
        processing_status: "processed",
        error_message: null,
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookRowId);

    return {
      ok: true,
      httpStatus: 200,
      status: "processed",
      eventId: normalized.eventId,
      transactionId: matchedTx.id,
      message: applied.note,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Erro inesperado ao processar webhook.";
    await admin
      .from("payment_webhook_events")
      .update({
        processing_status: "failed",
        error_message: errMsg,
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookRowId);

    return {
      ok: false,
      httpStatus: 500,
      status: "failed",
      eventId: normalized.eventId,
      transactionId: matchedTx.id,
      message: errMsg,
    };
  }
}

/**
 * Reprocessa manualmente um evento de webhook com status 'failed' e assinatura válida.
 */
export async function reprocessFailedWebhookEvent(webhookEventId: string, schoolId: string) {
  const admin = createAdminSupabaseClient();
  const { data: row, error } = await admin
    .from("payment_webhook_events")
    .select("*")
    .eq("id", webhookEventId)
    .maybeSingle();

  if (error || !row) {
    throw new Error("Evento de webhook não encontrado.");
  }
  if (row.school_id && row.school_id !== schoolId) {
    throw new Error("Evento não pertence à escola atual.");
  }
  if (!row.signature_valid) {
    throw new Error("Eventos com assinatura inválida não podem ser reprocessados.");
  }

  const provider = row.provider as OnlinePaymentProvider;
  const adapter = getPaymentProviderAdapter(provider);
  const normalized = adapter.parseWebhookEvent(JSON.stringify(row.raw_payload ?? {}), new Headers());

  let txId = row.payment_transaction_id as string | null;
  let env: OnlinePaymentEnvironment = "sandbox";

  if (!txId && normalized.externalTransactionId) {
    const { data: tx } = await admin
      .from("payment_transactions")
      .select("id, environment")
      .eq("school_id", schoolId)
      .eq("provider", provider)
      .eq("external_id", normalized.externalTransactionId)
      .maybeSingle();
    if (tx) {
      txId = tx.id as string;
      env = tx.environment as OnlinePaymentEnvironment;
    }
  } else if (txId) {
    const { data: tx } = await admin
      .from("payment_transactions")
      .select("environment")
      .eq("id", txId)
      .maybeSingle();
    if (tx?.environment) env = tx.environment as OnlinePaymentEnvironment;
  }

  if (!txId) {
    throw new Error("Transação correspondente não localizada para este evento.");
  }

  try {
    const outcome = await applyNormalizedTransactionEvent({
      transactionId: txId,
      event: normalized,
      environment: env,
    });

    await admin
      .from("payment_webhook_events")
      .update({
        school_id: schoolId,
        payment_transaction_id: txId,
        processing_status: "processed",
        attempts: (row.attempts ?? 1) + 1,
        error_message: null,
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookEventId);

    return outcome;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao reprocessar evento.";
    await admin
      .from("payment_webhook_events")
      .update({
        attempts: (row.attempts ?? 1) + 1,
        processing_status: "failed",
        error_message: message,
      })
      .eq("id", webhookEventId);
    throw new Error(message);
  }
}
