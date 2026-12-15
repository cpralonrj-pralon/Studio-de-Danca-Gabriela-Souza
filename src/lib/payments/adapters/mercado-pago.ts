import type {
  OnlinePaymentMethod,
  OnlineTransactionStatus,
} from "@/types/online-payments";
import { computeHmacSha256Hex, parseKeyValueSignatureHeader, safeCompareStrings } from "../crypto";
import {
  ProviderNotConfiguredError,
  ProviderOperationError,
  type CreateCardCheckoutInput,
  type CreatePixChargeInput,
  type NormalizedWebhookEvent,
  type PaymentProviderAdapter,
  type ProviderRefundInput,
  type ProviderRefundResult,
  type ProviderTransactionResult,
  type WebhookVerificationResult,
} from "../types";

const MP_BASE_URL = "https://api.mercadopago.com";

function getMercadoPagoToken(): string {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
  if (!token) {
    throw new ProviderNotConfiguredError("mercado_pago", ["MERCADOPAGO_ACCESS_TOKEN"]);
  }
  return token;
}

function mapMercadoPagoStatus(status: string | undefined): OnlineTransactionStatus {
  switch ((status ?? "").toLowerCase()) {
    case "approved":
      return "paid";
    case "authorized":
      return "authorized";
    case "pending":
    case "in_process":
    case "in_mediation":
      return "pending";
    case "rejected":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "refunded":
    case "charged_back":
      return "refunded";
    default:
      return "pending";
  }
}

async function mpFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getMercadoPagoToken();
  const res = await fetch(`${MP_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });

  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof body.message === "string"
        ? body.message
        : `Erro na API Mercado Pago (HTTP ${res.status}).`;
    throw new ProviderOperationError("mercado_pago", "MP_HTTP_ERROR", message, res.status);
  }
  return body as T;
}

export class MercadoPagoPaymentAdapter implements PaymentProviderAdapter {
  readonly provider = "mercado_pago" as const;

  supportsMethod(method: OnlinePaymentMethod): boolean {
    return method === "pix" || method === "credit_card" || method === "debit_card";
  }

  getMissingCredentials() {
    const apiMissing: string[] = [];
    const webhookMissing: string[] = [];
    if (!process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()) apiMissing.push("MERCADOPAGO_ACCESS_TOKEN");
    if (!process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim())
      webhookMissing.push("MERCADOPAGO_WEBHOOK_SECRET");
    return { apiMissing, webhookMissing };
  }

  async createPixCharge(input: CreatePixChargeInput): Promise<ProviderTransactionResult> {
    const email = input.customer.email?.trim();
    if (!email) {
      throw new ProviderOperationError(
        "mercado_pago",
        "MISSING_PAYER_EMAIL",
        "O Mercado Pago exige o e-mail do responsável financeiro para emitir cobrança PIX."
      );
    }

    const expiresAt = new Date(Date.now() + input.expirationMinutes * 60_000).toISOString();
    const cpf = (input.customer.cpfCnpj ?? "").replace(/\D/g, "");
    const payment = await mpFetch<{
      id: number | string;
      status: string;
      date_of_expiration?: string;
      point_of_interaction?: {
        transaction_data?: {
          qr_code?: string;
          qr_code_base64?: string;
          ticket_url?: string;
        };
      };
    }>("/v1/payments", {
      method: "POST",
      headers: { "X-Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify({
        transaction_amount: Number((input.amountCents / 100).toFixed(2)),
        description: `${input.chargeNumber} — ${input.description}`,
        payment_method_id: "pix",
        date_of_expiration: expiresAt,
        external_reference: input.idempotencyKey,
        payer: {
          email,
          first_name: input.customer.name.split(" ")[0] ?? input.customer.name,
          identification: cpf
            ? { type: cpf.length > 11 ? "CNPJ" : "CPF", number: cpf }
            : undefined,
        },
      }),
    });

    return {
      externalId: String(payment.id),
      status: mapMercadoPagoStatus(payment.status),
      providerStatus: payment.status,
      pixQrCodeBase64: payment.point_of_interaction?.transaction_data?.qr_code_base64 ?? null,
      pixCopyPaste: payment.point_of_interaction?.transaction_data?.qr_code ?? null,
      pixExpiresAt: payment.date_of_expiration ?? expiresAt,
      checkoutUrl: payment.point_of_interaction?.transaction_data?.ticket_url ?? null,
      rawPayload: payment as unknown as Record<string, unknown>,
    };
  }

  async createCardCheckout(input: CreateCardCheckoutInput): Promise<ProviderTransactionResult> {
    const pref = await mpFetch<{
      id: string;
      init_point?: string;
      sandbox_init_point?: string;
    }>("/checkout/preferences", {
      method: "POST",
      body: JSON.stringify({
        external_reference: input.idempotencyKey,
        items: [
          {
            id: input.chargeId,
            title: `${input.chargeNumber} — ${input.description}`,
            quantity: 1,
            currency_id: "BRL",
            unit_price: Number((input.amountCents / 100).toFixed(2)),
          },
        ],
        payer: {
          name: input.customer.name,
          email: input.customer.email ?? undefined,
        },
        payment_methods: {
          installments: input.method === "credit_card" ? input.installments : 1,
        },
        back_urls: {
          success: input.successUrl,
          failure: input.cancelUrl,
          pending: input.successUrl,
        },
        auto_return: "approved",
      }),
    });

    return {
      externalId: pref.id,
      status: "pending",
      providerStatus: "preference_created",
      checkoutUrl:
        input.environment === "production"
          ? pref.init_point ?? null
          : pref.sandbox_init_point ?? pref.init_point ?? null,
      rawPayload: pref as unknown as Record<string, unknown>,
    };
  }

  async getTransactionStatus(externalId: string): Promise<ProviderTransactionResult> {
    const payment = await mpFetch<{
      id: number | string;
      status: string;
      status_detail?: string;
      date_approved?: string;
      payment_method_id?: string;
      card?: { last_four_digits?: string };
    }>(`/v1/payments/${encodeURIComponent(externalId)}`);

    return {
      externalId: String(payment.id),
      status: mapMercadoPagoStatus(payment.status),
      providerStatus: payment.status,
      paidAt: payment.date_approved ?? null,
      cardBrand: payment.payment_method_id ?? null,
      cardLast4: payment.card?.last_four_digits ?? null,
      failureReason: payment.status === "rejected" ? payment.status_detail ?? null : null,
      rawPayload: payment as unknown as Record<string, unknown>,
    };
  }

  async refundTransaction(input: ProviderRefundInput): Promise<ProviderRefundResult> {
    const data = await mpFetch<{ id?: number | string; status?: string }>(
      `/v1/payments/${encodeURIComponent(input.externalId)}/refunds`,
      {
        method: "POST",
        body: JSON.stringify({
          amount: Number((input.amountCents / 100).toFixed(2)),
        }),
      }
    );

    return {
      refundExternalId: data.id ? String(data.id) : null,
      status: "refunded",
      providerStatus: data.status ?? "refunded",
      rawPayload: data as unknown as Record<string, unknown>,
    };
  }

  verifyWebhookSignature(rawBody: string, headers: Headers): WebhookVerificationResult {
    const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim();
    if (!secret) {
      return { valid: false, reason: "MERCADOPAGO_WEBHOOK_SECRET não configurado no servidor." };
    }
    const sigHeader = headers.get("x-signature");
    const requestId = headers.get("x-request-id");
    if (!sigHeader || !requestId) {
      return { valid: false, reason: "Headers x-signature ou x-request-id ausentes." };
    }

    const parts = parseKeyValueSignatureHeader(sigHeader);
    const ts = parts.ts?.[0];
    const v1 = parts.v1?.[0];
    if (!ts || !v1) {
      return { valid: false, reason: "Formato inválido em x-signature (esperado ts e v1)." };
    }

    let dataId = "";
    try {
      const parsed = JSON.parse(rawBody) as { data?: { id?: string | number } };
      dataId = parsed.data?.id !== undefined ? String(parsed.data.id) : "";
    } catch {
      return { valid: false, reason: "Payload JSON inválido." };
    }

    const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const expected = computeHmacSha256Hex(secret, manifest);
    if (!safeCompareStrings(expected.toLowerCase(), v1.toLowerCase())) {
      return { valid: false, reason: "Assinatura HMAC-SHA256 Mercado Pago inválida." };
    }
    return { valid: true };
  }

  parseWebhookEvent(rawBody: string): NormalizedWebhookEvent {
    const payload = JSON.parse(rawBody) as {
      id?: string | number;
      action?: string;
      type?: string;
      status?: string;
      data?: { id?: string | number; status?: string };
    };

    const eventType = String(payload.action ?? payload.type ?? "unknown");
    const externalId = payload.data?.id !== undefined ? String(payload.data.id) : null;
    const eventId = payload.id !== undefined ? String(payload.id) : `${eventType}:${externalId ?? "none"}`;
    const embeddedStatus = (payload.data?.status ?? payload.status ?? "").toLowerCase();

    let kind: NormalizedWebhookEvent["kind"] = "unknown";
    if (embeddedStatus === "approved") kind = "payment.paid";
    else if (embeddedStatus === "refunded" || embeddedStatus === "charged_back")
      kind = "payment.refunded";
    else if (embeddedStatus === "rejected") kind = "payment.failed";
    else if (embeddedStatus === "cancelled") kind = "payment.cancelled";
    else if (eventType.startsWith("payment.")) kind = "payment.pending";

    return {
      provider: "mercado_pago",
      eventId,
      eventType,
      kind,
      externalTransactionId: externalId,
      amountCents: null,
      paidAt: null,
      providerStatus: embeddedStatus || null,
      failureReason: null,
      cardBrand: null,
      cardLast4: null,
      rawPayload: payload as unknown as Record<string, unknown>,
    };
  }
}
