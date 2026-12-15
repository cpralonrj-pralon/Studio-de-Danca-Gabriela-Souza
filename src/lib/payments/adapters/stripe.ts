import type {
  OnlinePaymentMethod,
  OnlineTransactionStatus,
} from "@/types/online-payments";
import { computeHmacSha256Hex, parseKeyValueSignatureHeader, safeCompareStrings } from "../crypto";
import {
  ProviderNotConfiguredError,
  ProviderOperationError,
  type CreateCardCheckoutInput,
  type NormalizedWebhookEvent,
  type PaymentProviderAdapter,
  type ProviderRefundInput,
  type ProviderRefundResult,
  type ProviderTransactionResult,
  type WebhookVerificationResult,
} from "../types";

const STRIPE_BASE_URL = "https://api.stripe.com/v1";
const STRIPE_TIMESTAMP_TOLERANCE_SECONDS = 300; // 5 minutos

function getStripeKey(): string {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new ProviderNotConfiguredError("stripe", ["STRIPE_SECRET_KEY"]);
  }
  return key;
}

function mapStripeStatus(status: string | undefined): OnlineTransactionStatus {
  switch ((status ?? "").toLowerCase()) {
    case "paid":
    case "succeeded":
    case "complete":
      return "paid";
    case "open":
    case "unpaid":
    case "processing":
    case "requires_payment_method":
    case "requires_action":
      return "pending";
    case "expired":
      return "expired";
    case "canceled":
      return "cancelled";
    case "refunded":
      return "refunded";
    default:
      return "pending";
  }
}

async function stripeFetch<T>(
  path: string,
  method: "GET" | "POST",
  formBody?: URLSearchParams,
  idempotencyKey?: string
): Promise<T> {
  const key = getStripeKey();
  const res = await fetch(`${STRIPE_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(formBody ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: formBody?.toString(),
    cache: "no-store",
  });

  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) {
    throw new ProviderOperationError(
      "stripe",
      "STRIPE_HTTP_ERROR",
      body.error?.message ?? `Erro na API Stripe (HTTP ${res.status}).`,
      res.status
    );
  }
  return body as T;
}

export class StripePaymentAdapter implements PaymentProviderAdapter {
  readonly provider = "stripe" as const;

  supportsMethod(method: OnlinePaymentMethod): boolean {
    return method === "credit_card";
  }

  getMissingCredentials() {
    const apiMissing: string[] = [];
    const webhookMissing: string[] = [];
    if (!process.env.STRIPE_SECRET_KEY?.trim()) apiMissing.push("STRIPE_SECRET_KEY");
    if (!process.env.STRIPE_WEBHOOK_SECRET?.trim()) webhookMissing.push("STRIPE_WEBHOOK_SECRET");
    return { apiMissing, webhookMissing };
  }

  async createPixCharge(): Promise<ProviderTransactionResult> {
    throw new ProviderOperationError(
      "stripe",
      "UNSUPPORTED_METHOD",
      "PIX nativo não está habilitado no adaptador padrão da Stripe Brasil. Utilize Asaas, Pagar.me ou Mercado Pago para cobranças PIX."
    );
  }

  async createCardCheckout(input: CreateCardCheckoutInput): Promise<ProviderTransactionResult> {
    if (input.method === "debit_card") {
      throw new ProviderOperationError(
        "stripe",
        "UNSUPPORTED_METHOD",
        "Cartão de débito nacional não é suportado no adaptador Stripe Brasil."
      );
    }

    const params = new URLSearchParams();
    params.set("mode", "payment");
    params.set("success_url", input.successUrl);
    params.set("cancel_url", input.cancelUrl);
    params.set("payment_method_types[0]", "card");
    params.set("line_items[0][price_data][currency]", "brl");
    params.set("line_items[0][price_data][unit_amount]", String(input.amountCents));
    params.set(
      "line_items[0][price_data][product_data][name]",
      `${input.chargeNumber} — ${input.description}`
    );
    params.set("line_items[0][quantity]", "1");
    params.set("metadata[charge_id]", input.chargeId);
    params.set("metadata[school_id]", input.schoolId);
    if (input.customer.email) {
      params.set("customer_email", input.customer.email);
    }

    const session = await stripeFetch<{
      id: string;
      status: string;
      payment_status: string;
      url?: string;
    }>("/checkout/sessions", "POST", params, input.idempotencyKey);

    return {
      externalId: session.id,
      status: mapStripeStatus(session.payment_status ?? session.status),
      providerStatus: session.payment_status ?? session.status,
      checkoutUrl: session.url ?? null,
      rawPayload: session as unknown as Record<string, unknown>,
    };
  }

  async getTransactionStatus(externalId: string): Promise<ProviderTransactionResult> {
    const path = externalId.startsWith("cs_")
      ? `/checkout/sessions/${encodeURIComponent(externalId)}`
      : `/payment_intents/${encodeURIComponent(externalId)}`;

    const obj = await stripeFetch<{
      id: string;
      status: string;
      payment_status?: string;
      url?: string;
    }>(path, "GET");

    const effectiveStatus = obj.payment_status ?? obj.status;
    return {
      externalId: obj.id,
      status: mapStripeStatus(effectiveStatus),
      providerStatus: effectiveStatus,
      checkoutUrl: obj.url ?? null,
      rawPayload: obj as unknown as Record<string, unknown>,
    };
  }

  async refundTransaction(input: ProviderRefundInput): Promise<ProviderRefundResult> {
    const params = new URLSearchParams();
    params.set("payment_intent", input.externalId);
    params.set("amount", String(input.amountCents));
    const refund = await stripeFetch<{ id: string; status: string }>("/refunds", "POST", params);
    return {
      refundExternalId: refund.id,
      status: refund.status === "succeeded" ? "refunded" : "pending",
      providerStatus: refund.status,
      rawPayload: refund as unknown as Record<string, unknown>,
    };
  }

  verifyWebhookSignature(
    rawBody: string,
    headers: Headers,
    nowMs = Date.now()
  ): WebhookVerificationResult {
    const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!secret) {
      return { valid: false, reason: "STRIPE_WEBHOOK_SECRET não configurado no servidor." };
    }
    const sigHeader = headers.get("stripe-signature");
    if (!sigHeader) {
      return { valid: false, reason: "Header stripe-signature ausente." };
    }

    const parts = parseKeyValueSignatureHeader(sigHeader);
    const timestampStr = parts.t?.[0];
    const signatures = parts.v1 ?? [];
    if (!timestampStr || signatures.length === 0) {
      return { valid: false, reason: "Formato stripe-signature inválido." };
    }

    const tsSeconds = Number(timestampStr);
    if (!Number.isFinite(tsSeconds)) {
      return { valid: false, reason: "Timestamp inválido em stripe-signature." };
    }

    const ageSeconds = Math.abs(Math.floor(nowMs / 1000) - tsSeconds);
    if (ageSeconds > STRIPE_TIMESTAMP_TOLERANCE_SECONDS) {
      return { valid: false, reason: "Timestamp do webhook Stripe fora da janela de tolerância." };
    }

    const signedPayload = `${timestampStr}.${rawBody}`;
    const expected = computeHmacSha256Hex(secret, signedPayload);
    const matches = signatures.some((sig) =>
      safeCompareStrings(expected.toLowerCase(), sig.toLowerCase())
    );
    if (!matches) {
      return { valid: false, reason: "Assinatura HMAC-SHA256 Stripe inválida." };
    }
    return { valid: true };
  }

  parseWebhookEvent(rawBody: string): NormalizedWebhookEvent {
    const payload = JSON.parse(rawBody) as {
      id?: string;
      type?: string;
      data?: {
        object?: {
          id?: string;
          payment_intent?: string;
          amount_total?: number;
          amount?: number;
          status?: string;
          payment_status?: string;
        };
      };
    };

    const eventType = String(payload.type ?? "unknown");
    const obj = payload.data?.object;
    const externalId = obj?.id ?? obj?.payment_intent ?? null;
    const eventId = payload.id ?? `${eventType}:${externalId ?? "none"}`;

    let kind: NormalizedWebhookEvent["kind"] = "unknown";
    if (eventType === "checkout.session.completed" || eventType === "payment_intent.succeeded") {
      kind = "payment.paid";
    } else if (eventType === "charge.refunded") {
      kind = "payment.refunded";
    } else if (eventType === "checkout.session.expired") {
      kind = "payment.expired";
    } else if (eventType === "payment_intent.payment_failed") {
      kind = "payment.failed";
    } else if (eventType === "payment_intent.canceled") {
      kind = "payment.cancelled";
    }

    return {
      provider: "stripe",
      eventId,
      eventType,
      kind,
      externalTransactionId: externalId,
      amountCents:
        typeof obj?.amount_total === "number"
          ? obj.amount_total
          : typeof obj?.amount === "number"
            ? obj.amount
            : null,
      paidAt: kind === "payment.paid" ? new Date().toISOString() : null,
      providerStatus: obj?.payment_status ?? obj?.status ?? null,
      failureReason: null,
      cardBrand: null,
      cardLast4: null,
      rawPayload: payload as unknown as Record<string, unknown>,
    };
  }
}
