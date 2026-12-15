import type {
  OnlinePaymentEnvironment,
  OnlinePaymentMethod,
  OnlineTransactionStatus,
} from "@/types/online-payments";
import { safeCompareStrings } from "../crypto";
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

function getAsaasBaseUrl(environment: OnlinePaymentEnvironment): string {
  if (process.env.ASAAS_API_BASE_URL) {
    return process.env.ASAAS_API_BASE_URL.replace(/\/$/, "");
  }
  return environment === "production"
    ? "https://api.asaas.com/v3"
    : "https://sandbox.asaas.com/api/v3";
}

function getAsaasApiKey(): string {
  const key = process.env.ASAAS_API_KEY?.trim();
  if (!key) {
    throw new ProviderNotConfiguredError("asaas", ["ASAAS_API_KEY"]);
  }
  return key;
}

function mapAsaasStatus(status: string | undefined): OnlineTransactionStatus {
  switch ((status ?? "").toUpperCase()) {
    case "RECEIVED":
    case "CONFIRMED":
    case "RECEIVED_IN_CASH":
      return "paid";
    case "PENDING":
    case "AWAITING_RISK_ANALYSIS":
    case "OVERDUE":
      return "pending";
    case "REFUNDED":
    case "REFUND_REQUESTED":
    case "CHARGEBACK_REQUESTED":
      return "refunded";
    case "REFUND_IN_PROGRESS":
      return "partially_refunded";
    case "DELETED":
    case "DUNNING_REQUESTED":
      return "cancelled";
    default:
      return "pending";
  }
}

async function asaasFetch<T>(
  environment: OnlinePaymentEnvironment,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const apiKey = getAsaasApiKey();
  const res = await fetch(`${getAsaasBaseUrl(environment)}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      access_token: apiKey,
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });

  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errors = Array.isArray(body.errors)
      ? body.errors
          .map((e) => (typeof e === "object" && e && "description" in e ? String((e as { description?: unknown }).description) : ""))
          .filter(Boolean)
          .join("; ")
      : "";
    throw new ProviderOperationError(
      "asaas",
      "ASAAS_HTTP_ERROR",
      errors || `Erro na API Asaas (HTTP ${res.status}).`,
      res.status
    );
  }

  return body as T;
}

async function ensureAsaasCustomer(
  environment: OnlinePaymentEnvironment,
  customer: CreatePixChargeInput["customer"]
): Promise<string> {
  const cpfCnpj = (customer.cpfCnpj ?? "").replace(/\D/g, "");
  if (!cpfCnpj) {
    throw new ProviderOperationError(
      "asaas",
      "MISSING_PAYER_CPF",
      "O Asaas exige o CPF ou CNPJ do responsável financeiro para emitir cobranças online."
    );
  }

  const found = await asaasFetch<{ data?: Array<{ id: string }> }>(
    environment,
    `/customers?cpfCnpj=${encodeURIComponent(cpfCnpj)}`
  );
  if (found.data && found.data.length > 0) {
    return found.data[0].id;
  }

  const created = await asaasFetch<{ id: string }>(environment, "/customers", {
    method: "POST",
    body: JSON.stringify({
      name: customer.name,
      cpfCnpj,
      email: customer.email ?? undefined,
      mobilePhone: customer.phone?.replace(/\D/g, "") || undefined,
    }),
  });
  return created.id;
}

export class AsaasPaymentAdapter implements PaymentProviderAdapter {
  readonly provider = "asaas" as const;

  supportsMethod(method: OnlinePaymentMethod): boolean {
    return method === "pix" || method === "credit_card";
  }

  getMissingCredentials() {
    const apiMissing: string[] = [];
    const webhookMissing: string[] = [];
    if (!process.env.ASAAS_API_KEY?.trim()) apiMissing.push("ASAAS_API_KEY");
    if (!process.env.ASAAS_WEBHOOK_TOKEN?.trim()) webhookMissing.push("ASAAS_WEBHOOK_TOKEN");
    return { apiMissing, webhookMissing };
  }

  async createPixCharge(input: CreatePixChargeInput): Promise<ProviderTransactionResult> {
    const customerId = await ensureAsaasCustomer(input.environment, input.customer);
    const payment = await asaasFetch<{
      id: string;
      status: string;
      invoiceUrl?: string;
    }>(input.environment, "/payments", {
      method: "POST",
      body: JSON.stringify({
        customer: customerId,
        billingType: "PIX",
        value: Number((input.amountCents / 100).toFixed(2)),
        dueDate: input.dueDate,
        description: `${input.chargeNumber} — ${input.description}`,
        externalReference: input.idempotencyKey,
      }),
    });

    const pix = await asaasFetch<{
      encodedImage?: string;
      payload?: string;
      expirationDate?: string;
    }>(input.environment, `/payments/${encodeURIComponent(payment.id)}/pixQrCode`);

    return {
      externalId: payment.id,
      status: mapAsaasStatus(payment.status),
      providerStatus: payment.status,
      pixQrCodeBase64: pix.encodedImage ?? null,
      pixCopyPaste: pix.payload ?? null,
      pixExpiresAt: pix.expirationDate ?? null,
      checkoutUrl: payment.invoiceUrl ?? null,
      rawPayload: { payment, pix },
    };
  }

  async createCardCheckout(input: CreateCardCheckoutInput): Promise<ProviderTransactionResult> {
    if (input.method === "debit_card") {
      throw new ProviderOperationError(
        "asaas",
        "UNSUPPORTED_METHOD",
        "O provedor Asaas não suporta cartão de débito nativo neste adaptador."
      );
    }

    const customerId = await ensureAsaasCustomer(input.environment, input.customer);
    const dueDate = new Date().toISOString().slice(0, 10);
    const payment = await asaasFetch<{
      id: string;
      status: string;
      invoiceUrl?: string;
    }>(input.environment, "/payments", {
      method: "POST",
      body: JSON.stringify({
        customer: customerId,
        billingType: "CREDIT_CARD",
        value: Number((input.amountCents / 100).toFixed(2)),
        installmentCount: input.installments > 1 ? input.installments : undefined,
        installmentValue:
          input.installments > 1
            ? Number((input.amountCents / 100 / input.installments).toFixed(2))
            : undefined,
        dueDate,
        description: `${input.chargeNumber} — ${input.description}`,
        externalReference: input.idempotencyKey,
      }),
    });

    return {
      externalId: payment.id,
      status: mapAsaasStatus(payment.status),
      providerStatus: payment.status,
      checkoutUrl: payment.invoiceUrl ?? null,
      rawPayload: payment as unknown as Record<string, unknown>,
    };
  }

  async getTransactionStatus(
    externalId: string,
    environment: OnlinePaymentEnvironment
  ): Promise<ProviderTransactionResult> {
    const payment = await asaasFetch<{
      id: string;
      status: string;
      paymentDate?: string;
      confirmedDate?: string;
      invoiceUrl?: string;
      creditCard?: { creditCardBrand?: string; creditCardNumber?: string };
    }>(environment, `/payments/${encodeURIComponent(externalId)}`);

    return {
      externalId: payment.id,
      status: mapAsaasStatus(payment.status),
      providerStatus: payment.status,
      checkoutUrl: payment.invoiceUrl ?? null,
      cardBrand: payment.creditCard?.creditCardBrand ?? null,
      cardLast4: payment.creditCard?.creditCardNumber ?? null,
      paidAt: payment.confirmedDate ?? payment.paymentDate ?? null,
      rawPayload: payment as unknown as Record<string, unknown>,
    };
  }

  async refundTransaction(input: ProviderRefundInput): Promise<ProviderRefundResult> {
    const res = await asaasFetch<{ id?: string; status?: string }>(
      input.environment,
      `/payments/${encodeURIComponent(input.externalId)}/refund`,
      {
        method: "POST",
        body: JSON.stringify({
          value: Number((input.amountCents / 100).toFixed(2)),
          description: input.reason,
        }),
      }
    );

    return {
      refundExternalId: res.id ?? null,
      status: "refunded",
      providerStatus: res.status ?? "REFUNDED",
      rawPayload: res as unknown as Record<string, unknown>,
    };
  }

  verifyWebhookSignature(_rawBody: string, headers: Headers): WebhookVerificationResult {
    const secret = process.env.ASAAS_WEBHOOK_TOKEN?.trim();
    if (!secret) {
      return { valid: false, reason: "ASAAS_WEBHOOK_TOKEN não configurado no servidor." };
    }
    const provided = headers.get("asaas-access-token")?.trim();
    if (!provided) {
      return { valid: false, reason: "Header asaas-access-token ausente." };
    }
    if (!safeCompareStrings(secret, provided)) {
      return { valid: false, reason: "Token de autenticação Asaas inválido." };
    }
    return { valid: true };
  }

  parseWebhookEvent(rawBody: string): NormalizedWebhookEvent {
    const payload = JSON.parse(rawBody) as {
      id?: string;
      event?: string;
      payment?: {
        id?: string;
        value?: number;
        status?: string;
        confirmedDate?: string;
        paymentDate?: string;
        creditCard?: { creditCardBrand?: string; creditCardNumber?: string };
      };
    };

    const eventType = String(payload.event ?? "UNKNOWN");
    const externalId = payload.payment?.id ?? null;
    const eventId = payload.id ?? `${eventType}:${externalId ?? "none"}`;

    let kind: NormalizedWebhookEvent["kind"] = "unknown";
    if (eventType === "PAYMENT_RECEIVED" || eventType === "PAYMENT_CONFIRMED") {
      kind = "payment.paid";
    } else if (eventType === "PAYMENT_REFUNDED" || eventType === "PAYMENT_PARTIALLY_REFUNDED") {
      kind = "payment.refunded";
    } else if (eventType === "PAYMENT_DELETED") {
      kind = "payment.cancelled";
    } else if (eventType === "PAYMENT_OVERDUE") {
      kind = "payment.expired";
    } else if (eventType === "PAYMENT_AUTHORIZED") {
      kind = "payment.authorized";
    } else if (eventType === "PAYMENT_CREATED" || eventType === "PAYMENT_UPDATED") {
      kind = "payment.pending";
    }

    return {
      provider: "asaas",
      eventId,
      eventType,
      kind,
      externalTransactionId: externalId,
      amountCents:
        typeof payload.payment?.value === "number"
          ? Math.round(payload.payment.value * 100)
          : null,
      paidAt: payload.payment?.confirmedDate ?? payload.payment?.paymentDate ?? null,
      providerStatus: payload.payment?.status ?? null,
      failureReason: null,
      cardBrand: payload.payment?.creditCard?.creditCardBrand ?? null,
      cardLast4: payload.payment?.creditCard?.creditCardNumber ?? null,
      rawPayload: payload as unknown as Record<string, unknown>,
    };
  }
}
