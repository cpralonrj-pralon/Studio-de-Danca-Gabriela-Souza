import type {
  OnlinePaymentMethod,
  OnlineTransactionStatus,
} from "@/types/online-payments";
import { verifyHmacSha256Signature } from "../crypto";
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

function getPagarmeBaseUrl(): string {
  return (process.env.PAGARME_API_BASE_URL ?? "https://api.pagar.me/core/v5").replace(/\/$/, "");
}

function getPagarmeAuthHeader(): string {
  const key = process.env.PAGARME_SECRET_KEY?.trim();
  if (!key) {
    throw new ProviderNotConfiguredError("pagarme", ["PAGARME_SECRET_KEY"]);
  }
  return `Basic ${Buffer.from(`${key}:`).toString("base64")}`;
}

function mapPagarmeStatus(status: string | undefined): OnlineTransactionStatus {
  switch ((status ?? "").toLowerCase()) {
    case "paid":
      return "paid";
    case "pending":
    case "processing":
      return "pending";
    case "authorized":
      return "authorized";
    case "failed":
      return "failed";
    case "canceled":
    case "cancelled":
      return "cancelled";
    case "expired":
      return "expired";
    case "refunded":
      return "refunded";
    default:
      return "pending";
  }
}

async function pagarmeFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${getPagarmeBaseUrl()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: getPagarmeAuthHeader(),
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });

  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof body.message === "string" ? body.message : `Erro na API Pagar.me (HTTP ${res.status}).`;
    throw new ProviderOperationError("pagarme", "PAGARME_HTTP_ERROR", message, res.status);
  }
  return body as T;
}

export class PagarmePaymentAdapter implements PaymentProviderAdapter {
  readonly provider = "pagarme" as const;

  supportsMethod(method: OnlinePaymentMethod): boolean {
    return method === "pix" || method === "credit_card" || method === "debit_card";
  }

  getMissingCredentials() {
    const apiMissing: string[] = [];
    const webhookMissing: string[] = [];
    if (!process.env.PAGARME_SECRET_KEY?.trim()) apiMissing.push("PAGARME_SECRET_KEY");
    if (!process.env.PAGARME_WEBHOOK_SECRET?.trim()) webhookMissing.push("PAGARME_WEBHOOK_SECRET");
    return { apiMissing, webhookMissing };
  }

  async createPixCharge(input: CreatePixChargeInput): Promise<ProviderTransactionResult> {
    const cpfCnpj = (input.customer.cpfCnpj ?? "").replace(/\D/g, "");
    if (!cpfCnpj) {
      throw new ProviderOperationError(
        "pagarme",
        "MISSING_PAYER_CPF",
        "O Pagar.me exige o CPF ou CNPJ do responsável financeiro para emitir PIX."
      );
    }

    const order = await pagarmeFetch<{
      id: string;
      status: string;
      charges?: Array<{
        id: string;
        status: string;
        last_transaction?: {
          qr_code?: string;
          qr_code_url?: string;
          expires_at?: string;
        };
      }>;
    }>("/orders", {
      method: "POST",
      headers: { "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify({
        code: input.chargeNumber,
        customer: {
          name: input.customer.name,
          email: input.customer.email ?? undefined,
          document: cpfCnpj,
          type: cpfCnpj.length > 11 ? "company" : "individual",
        },
        items: [
          {
            amount: input.amountCents,
            description: input.description,
            quantity: 1,
            code: input.chargeId,
          },
        ],
        payments: [
          {
            payment_method: "pix",
            pix: {
              expires_in: input.expirationMinutes * 60,
            },
          },
        ],
      }),
    });

    const charge = order.charges?.[0];
    return {
      externalId: charge?.id ?? order.id,
      status: mapPagarmeStatus(charge?.status ?? order.status),
      providerStatus: charge?.status ?? order.status,
      pixCopyPaste: charge?.last_transaction?.qr_code ?? null,
      pixQrCodeBase64: null,
      pixExpiresAt: charge?.last_transaction?.expires_at ?? null,
      checkoutUrl: charge?.last_transaction?.qr_code_url ?? null,
      rawPayload: order as unknown as Record<string, unknown>,
    };
  }

  async createCardCheckout(input: CreateCardCheckoutInput): Promise<ProviderTransactionResult> {
    const order = await pagarmeFetch<{
      id: string;
      status: string;
      checkouts?: Array<{ id: string; payment_url?: string }>;
    }>("/orders", {
      method: "POST",
      headers: { "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify({
        code: input.chargeNumber,
        customer: {
          name: input.customer.name,
          email: input.customer.email ?? undefined,
          document: (input.customer.cpfCnpj ?? "").replace(/\D/g, "") || undefined,
        },
        items: [
          {
            amount: input.amountCents,
            description: input.description,
            quantity: 1,
            code: input.chargeId,
          },
        ],
        payments: [
          {
            payment_method: "checkout",
            checkout: {
              accepted_payment_methods: [input.method],
              success_url: input.successUrl,
              skip_checkout_success_page: false,
              credit_card:
                input.method === "credit_card"
                  ? {
                      installments: Array.from({ length: input.installments }, (_, idx) => ({
                        number: idx + 1,
                        total: input.amountCents,
                      })),
                    }
                  : undefined,
            },
          },
        ],
      }),
    });

    return {
      externalId: order.id,
      status: mapPagarmeStatus(order.status),
      providerStatus: order.status,
      checkoutUrl: order.checkouts?.[0]?.payment_url ?? null,
      rawPayload: order as unknown as Record<string, unknown>,
    };
  }

  async getTransactionStatus(externalId: string): Promise<ProviderTransactionResult> {
    const isOrder = externalId.startsWith("or_");
    const data = await pagarmeFetch<{
      id: string;
      status: string;
      paid_at?: string;
      last_transaction?: {
        card?: { brand?: string; last_four_digits?: string };
      };
    }>(isOrder ? `/orders/${encodeURIComponent(externalId)}` : `/charges/${encodeURIComponent(externalId)}`);

    return {
      externalId: data.id,
      status: mapPagarmeStatus(data.status),
      providerStatus: data.status,
      paidAt: data.paid_at ?? null,
      cardBrand: data.last_transaction?.card?.brand ?? null,
      cardLast4: data.last_transaction?.card?.last_four_digits ?? null,
      rawPayload: data as unknown as Record<string, unknown>,
    };
  }

  async refundTransaction(input: ProviderRefundInput): Promise<ProviderRefundResult> {
    const data = await pagarmeFetch<{ id?: string; status?: string }>(
      `/charges/${encodeURIComponent(input.externalId)}`,
      {
        method: "DELETE",
        body: JSON.stringify({ amount: input.amountCents }),
      }
    );

    return {
      refundExternalId: data.id ?? null,
      status: "refunded",
      providerStatus: data.status ?? "canceled",
      rawPayload: data as unknown as Record<string, unknown>,
    };
  }

  verifyWebhookSignature(rawBody: string, headers: Headers): WebhookVerificationResult {
    const secret = process.env.PAGARME_WEBHOOK_SECRET?.trim();
    if (!secret) {
      return { valid: false, reason: "PAGARME_WEBHOOK_SECRET não configurado no servidor." };
    }
    const signature = headers.get("x-hub-signature-256") ?? headers.get("x-pagarme-signature");
    if (!signature) {
      return { valid: false, reason: "Header x-hub-signature-256 ausente." };
    }
    if (!verifyHmacSha256Signature(secret, rawBody, signature)) {
      return { valid: false, reason: "Assinatura HMAC-SHA256 Pagar.me inválida." };
    }
    return { valid: true };
  }

  parseWebhookEvent(rawBody: string): NormalizedWebhookEvent {
    const payload = JSON.parse(rawBody) as {
      id?: string;
      type?: string;
      data?: {
        id?: string;
        amount?: number;
        status?: string;
        paid_at?: string;
        last_transaction?: {
          card?: { brand?: string; last_four_digits?: string };
          gateway_response?: { errors?: Array<{ message?: string }> };
        };
      };
    };

    const eventType = String(payload.type ?? "unknown");
    const externalId = payload.data?.id ?? null;
    const eventId = payload.id ?? `${eventType}:${externalId ?? "none"}`;

    let kind: NormalizedWebhookEvent["kind"] = "unknown";
    if (eventType === "charge.paid" || eventType === "order.paid") kind = "payment.paid";
    else if (eventType === "charge.refunded" || eventType === "charge.chargedback")
      kind = "payment.refunded";
    else if (eventType === "charge.payment_failed" || eventType === "order.payment_failed")
      kind = "payment.failed";
    else if (eventType === "charge.canceled" || eventType === "order.canceled")
      kind = "payment.cancelled";
    else if (eventType === "charge.pending") kind = "payment.pending";

    return {
      provider: "pagarme",
      eventId,
      eventType,
      kind,
      externalTransactionId: externalId,
      amountCents: typeof payload.data?.amount === "number" ? payload.data.amount : null,
      paidAt: payload.data?.paid_at ?? null,
      providerStatus: payload.data?.status ?? null,
      failureReason: payload.data?.last_transaction?.gateway_response?.errors?.[0]?.message ?? null,
      cardBrand: payload.data?.last_transaction?.card?.brand ?? null,
      cardLast4: payload.data?.last_transaction?.card?.last_four_digits ?? null,
      rawPayload: payload as unknown as Record<string, unknown>,
    };
  }
}
