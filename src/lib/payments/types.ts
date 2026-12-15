import type {
  OnlinePaymentEnvironment,
  OnlinePaymentMethod,
  OnlinePaymentProvider,
  OnlineTransactionStatus,
} from "@/types/online-payments";

export class ProviderNotConfiguredError extends Error {
  readonly code = "PROVIDER_NOT_CONFIGURED" as const;
  readonly provider: OnlinePaymentProvider;
  readonly missingEnvVars: string[];

  constructor(provider: OnlinePaymentProvider, missingEnvVars: string[]) {
    super(
      `Provedor ${provider} não configurado no servidor. Defina as variáveis de ambiente: ${missingEnvVars.join(", ")}.`
    );
    this.name = "ProviderNotConfiguredError";
    this.provider = provider;
    this.missingEnvVars = missingEnvVars;
  }
}

export class ProviderOperationError extends Error {
  readonly code: string;
  readonly provider: OnlinePaymentProvider;
  readonly httpStatus?: number;

  constructor(provider: OnlinePaymentProvider, code: string, message: string, httpStatus?: number) {
    super(message);
    this.name = "ProviderOperationError";
    this.provider = provider;
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface PayerCustomerInput {
  name: string;
  email: string | null;
  cpfCnpj: string | null;
  phone: string | null;
}

export interface CreatePixChargeInput {
  schoolId: string;
  chargeId: string;
  chargeNumber: string;
  description: string;
  amountCents: number;
  dueDate: string; // YYYY-MM-DD
  expirationMinutes: number;
  idempotencyKey: string;
  environment: OnlinePaymentEnvironment;
  customer: PayerCustomerInput;
}

export interface CreateCardCheckoutInput {
  schoolId: string;
  chargeId: string;
  chargeNumber: string;
  description: string;
  amountCents: number;
  method: "credit_card" | "debit_card";
  installments: number;
  idempotencyKey: string;
  environment: OnlinePaymentEnvironment;
  successUrl: string;
  cancelUrl: string;
  customer: PayerCustomerInput;
}

export interface ProviderTransactionResult {
  externalId: string;
  status: OnlineTransactionStatus;
  providerStatus: string;
  pixQrCodeBase64?: string | null;
  pixCopyPaste?: string | null;
  pixExpiresAt?: string | null;
  checkoutUrl?: string | null;
  cardBrand?: string | null;
  cardLast4?: string | null;
  paidAt?: string | null;
  failureReason?: string | null;
  rawPayload: Record<string, unknown>;
}

export interface ProviderRefundInput {
  externalId: string;
  amountCents: number;
  reason: string;
  environment: OnlinePaymentEnvironment;
}

export interface ProviderRefundResult {
  refundExternalId: string | null;
  status: "refunded" | "partially_refunded" | "pending";
  providerStatus: string;
  rawPayload: Record<string, unknown>;
}

export type NormalizedWebhookEventKind =
  | "payment.paid"
  | "payment.pending"
  | "payment.authorized"
  | "payment.failed"
  | "payment.expired"
  | "payment.cancelled"
  | "payment.refunded"
  | "unknown";

export interface NormalizedWebhookEvent {
  provider: OnlinePaymentProvider;
  eventId: string;
  eventType: string;
  kind: NormalizedWebhookEventKind;
  externalTransactionId: string | null;
  amountCents: number | null;
  paidAt: string | null;
  providerStatus: string | null;
  failureReason: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  rawPayload: Record<string, unknown>;
}

export interface WebhookVerificationResult {
  valid: boolean;
  reason?: string;
}

export interface PaymentProviderAdapter {
  readonly provider: OnlinePaymentProvider;

  /**
   * Verifica se as credenciais de API e/ou webhook existem em variáveis de ambiente do servidor.
   */
  getMissingCredentials(): {
    apiMissing: string[];
    webhookMissing: string[];
  };

  /**
   * Cria cobrança PIX real no provedor retornando QR Code (base64) e Copia e Cola.
   */
  createPixCharge(input: CreatePixChargeInput): Promise<ProviderTransactionResult>;

  /**
   * Cria checkout/link seguro para Cartão de Crédito ou Débito (sem coletar PAN/CVV no servidor da escola).
   */
  createCardCheckout(input: CreateCardCheckoutInput): Promise<ProviderTransactionResult>;

  /**
   * Consulta o status atual da transação no provedor (para reconciliação).
   */
  getTransactionStatus(
    externalId: string,
    environment: OnlinePaymentEnvironment
  ): Promise<ProviderTransactionResult>;

  /**
   * Solicita estorno total ou parcial no provedor.
   */
  refundTransaction(input: ProviderRefundInput): Promise<ProviderRefundResult>;

  /**
   * Valida criptograficamente a assinatura/autenticidade do webhook recebido.
   */
  verifyWebhookSignature(
    rawBody: string,
    headers: Headers,
    nowMs?: number
  ): WebhookVerificationResult;

  /**
   * Normaliza o payload específico do provedor para o modelo canônico interno.
   */
  parseWebhookEvent(rawBody: string, headers: Headers): NormalizedWebhookEvent;

  /**
   * Informa se o provedor suporta determinado método online.
   */
  supportsMethod(method: OnlinePaymentMethod): boolean;
}
