import "server-only";

import { getPaymentProviderAdapter, isSupportedOnlineProvider } from "@/lib/payments/registry";
import type { NormalizedWebhookEvent } from "@/lib/payments/types";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { OnlinePaymentEnvironment, OnlinePaymentProvider } from "@/types/online-payments";

export interface TicketWebhookOutcome {
  ok: boolean;
  httpStatus: number;
  status: "processed" | "ignored_duplicate" | "invalid_signature" | "ignored_unmatched" | "failed";
  eventId?: string;
  transactionId?: string;
  saleId?: string | null;
  message: string;
}

/**
 * Aplica um evento normalizado de webhook em uma transação de bilheteria online.
 * Em caso de conflito pós-expiração (assento já vendido para outro comprador),
 * NUNCA sobrescreve o assento nem emite 2º ingresso — executa fluxo de compensação/estorno.
 */
export async function applyNormalizedTicketPaymentEvent(params: {
  transactionId: string;
  event: NormalizedWebhookEvent;
  environment?: OnlinePaymentEnvironment;
}): Promise<{ applied: boolean; saleId?: string | null; note: string }> {
  const admin = createAdminSupabaseClient();
  const { transactionId, event } = params;

  let effectiveKind = event.kind;
  let effectiveStatus = event.providerStatus;
  let effectivePaidAt = event.paidAt;
  const effectiveAmount = event.amountCents;
  let effectiveCardBrand = event.cardBrand;
  let effectiveCardLast4 = event.cardLast4;
  let effectiveFailure = event.failureReason;
  let effectivePayload = event.rawPayload;

  // Mercado Pago envia notificação resumida — consulta estado autoritativo no provedor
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
    }
  }

  if (effectiveKind === "payment.paid") {
    const { data: rpcRes, error } = await admin.rpc("confirm_online_ticket_order", {
      p_transaction_id: transactionId,
      p_paid_amount_cents: effectiveAmount ?? null,
      p_paid_at: effectivePaidAt ?? new Date().toISOString(),
      p_provider_status: effectiveStatus ?? "paid",
      p_provider_payload: effectivePayload ?? {},
      p_card_brand: effectiveCardBrand ?? null,
      p_card_last4: effectiveCardLast4 ?? null,
    });

    if (error) {
      throw new Error(`Falha ao confirmar pedido online: ${error.message}`);
    }

    const res = (rpcRes ?? {}) as {
      outcome?: string;
      sale_id?: string | null;
      refund_required?: boolean;
    };

    // Fluxo automático de compensação/estorno caso a confirmação tenha chegado após conflito pós-expiração
    if (res.outcome === "conflict_refund_required" && res.refund_required) {
      const { data: txRow } = await admin
        .from("ticket_payment_transactions")
        .select("id, provider, environment, external_id, amount_cents")
        .eq("id", transactionId)
        .maybeSingle();

      if (txRow?.external_id) {
        const adapter = getPaymentProviderAdapter(txRow.provider as OnlinePaymentProvider);
        if (adapter.getMissingCredentials().apiMissing.length === 0) {
          try {
            const refund = await adapter.refundTransaction({
              externalId: txRow.external_id as string,
              amountCents: Number(txRow.amount_cents),
              reason:
                "Estorno automático: pagamento confirmado após expiração da reserva com assento já ocupado.",
              environment: txRow.environment as OnlinePaymentEnvironment,
            });
            await admin
              .from("ticket_payment_transactions")
              .update({
                status: refund.status === "refunded" ? "refunded" : "conflict_refund_required",
                refunded_at: refund.status === "refunded" ? new Date().toISOString() : null,
                refund_reason: "Compensação automática por conflito pós-expiração",
              })
              .eq("id", transactionId);
          } catch {
            // Mantém status conflict_refund_required para tratativa administrativa auditada
          }
        }
      }

      return {
        applied: true,
        saleId: null,
        note: "Conflito pós-expiração detectado: nenhum ingresso duplicado foi emitido; compensação/estorno acionado.",
      };
    }

    return {
      applied: true,
      saleId: res.sale_id ?? null,
      note:
        res.outcome === "already_confirmed"
          ? "Pedido já confirmado anteriormente (idempotente)."
          : "Pagamento confirmado e ingressos digitais gerados.",
    };
  }

  if (
    effectiveKind === "payment.failed" ||
    effectiveKind === "payment.expired" ||
    effectiveKind === "payment.cancelled"
  ) {
    const nextStatus =
      effectiveKind === "payment.failed"
        ? "failed"
        : effectiveKind === "payment.expired"
          ? "expired"
          : "cancelled";

    await admin
      .from("ticket_payment_transactions")
      .update({
        status: nextStatus,
        provider_status: effectiveStatus ?? nextStatus,
        provider_payload: effectivePayload ?? {},
        failure_reason: effectiveFailure ?? `Pagamento ${nextStatus} pelo provedor.`,
      })
      .eq("id", transactionId)
      .in("status", ["created", "pending", "authorized"]);

    return { applied: true, saleId: null, note: `Transação atualizada para ${nextStatus}.` };
  }

  if (effectiveKind === "payment.refunded") {
    await admin
      .from("ticket_payment_transactions")
      .update({
        status: "refunded",
        refunded_at: new Date().toISOString(),
        provider_status: effectiveStatus ?? "refunded",
        provider_payload: effectivePayload ?? {},
      })
      .eq("id", transactionId);

    return { applied: true, saleId: null, note: "Estorno registrado na transação." };
  }

  return { applied: false, saleId: null, note: `Evento informativo (${event.eventType}).` };
}

/**
 * Processador dedicado de webhooks da Bilheteria Online (/api/webhooks/ticketing/[provider]).
 */
export async function processTicketPaymentWebhook(params: {
  providerParam: string;
  rawBody: string;
  headers: Headers;
}): Promise<TicketWebhookOutcome> {
  if (!isSupportedOnlineProvider(params.providerParam)) {
    return {
      ok: false,
      httpStatus: 400,
      status: "failed",
      message: "Provedor de pagamento não suportado.",
    };
  }

  const provider: OnlinePaymentProvider = params.providerParam;
  const adapter = getPaymentProviderAdapter(provider);

  // 1. Validação criptográfica obrigatória da assinatura do webhook
  const sig = adapter.verifyWebhookSignature(params.rawBody, params.headers);
  if (!sig.valid) {
    return {
      ok: false,
      httpStatus: 401,
      status: "invalid_signature",
      message: sig.reason ?? "Assinatura criptográfica de webhook inválida.",
    };
  }

  let parsedEvent: NormalizedWebhookEvent;
  try {
    parsedEvent = adapter.parseWebhookEvent(params.rawBody, params.headers);
  } catch (err) {
    return {
      ok: false,
      httpStatus: 400,
      status: "failed",
      message: err instanceof Error ? err.message : "Payload de webhook inválido.",
    };
  }

  const admin = createAdminSupabaseClient();

  // 2. Registro idempotente do evento (UNIQUE (provider, event_id))
  const { data: insertedEvent, error: evErr } = await admin
    .from("ticket_payment_events")
    .insert({
      provider,
      event_id: parsedEvent.eventId,
      event_type: parsedEvent.eventType,
      external_transaction_id: parsedEvent.externalTransactionId,
      signature_valid: true,
      processing_status: "received",
      raw_payload: parsedEvent.rawPayload,
    })
    .select("id")
    .maybeSingle();

  if (evErr) {
    if (evErr.code === "23505") {
      return {
        ok: true,
        httpStatus: 200,
        status: "ignored_duplicate",
        eventId: parsedEvent.eventId,
        message: "Evento duplicado ignorado com idempotência.",
      };
    }
    return {
      ok: false,
      httpStatus: 500,
      status: "failed",
      message: `Erro ao registrar evento de webhook: ${evErr.message}`,
    };
  }

  const webhookRowId = insertedEvent?.id as string | undefined;

  // 3. Localiza transação de bilheteria pelo external_id
  if (!parsedEvent.externalTransactionId) {
    if (webhookRowId) {
      await admin
        .from("ticket_payment_events")
        .update({ processing_status: "processed", processed_at: new Date().toISOString() })
        .eq("id", webhookRowId);
    }
    return {
      ok: true,
      httpStatus: 200,
      status: "ignored_unmatched",
      eventId: parsedEvent.eventId,
      message: "Evento sem external_transaction_id ignorado.",
    };
  }

  const { data: tx } = await admin
    .from("ticket_payment_transactions")
    .select("id, school_id, environment")
    .eq("provider", provider)
    .eq("external_id", parsedEvent.externalTransactionId)
    .maybeSingle();

  if (!tx) {
    if (webhookRowId) {
      await admin
        .from("ticket_payment_events")
        .update({ processing_status: "processed", processed_at: new Date().toISOString() })
        .eq("id", webhookRowId);
    }
    return {
      ok: true,
      httpStatus: 200,
      status: "ignored_unmatched",
      eventId: parsedEvent.eventId,
      message: "Transação de bilheteria não localizada para este evento.",
    };
  }

  try {
    const result = await applyNormalizedTicketPaymentEvent({
      transactionId: tx.id as string,
      event: parsedEvent,
      environment: tx.environment as OnlinePaymentEnvironment,
    });

    if (webhookRowId) {
      await admin
        .from("ticket_payment_events")
        .update({
          school_id: tx.school_id,
          transaction_id: tx.id,
          processing_status: "processed",
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookRowId);
    }

    return {
      ok: true,
      httpStatus: 200,
      status: "processed",
      eventId: parsedEvent.eventId,
      transactionId: tx.id as string,
      saleId: result.saleId ?? null,
      message: result.note,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao processar webhook de bilheteria.";
    if (webhookRowId) {
      await admin
        .from("ticket_payment_events")
        .update({
          school_id: tx.school_id,
          transaction_id: tx.id,
          processing_status: "failed",
          error_message: message,
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookRowId);
    }
    return {
      ok: false,
      httpStatus: 500,
      status: "failed",
      eventId: parsedEvent.eventId,
      transactionId: tx.id as string,
      message,
    };
  }
}
