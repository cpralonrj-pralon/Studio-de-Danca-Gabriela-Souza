export type OnlinePaymentProvider = "asaas" | "pagarme" | "mercado_pago" | "stripe";

export type OnlinePaymentEnvironment = "sandbox" | "production";

export type OnlinePaymentMethod = "pix" | "credit_card" | "debit_card";

export type OnlineTransactionStatus =
  | "created"
  | "pending"
  | "authorized"
  | "paid"
  | "failed"
  | "expired"
  | "cancelled"
  | "refunded"
  | "partially_refunded";

export type WebhookProcessingStatus =
  | "received"
  | "processed"
  | "ignored_duplicate"
  | "failed";

export interface PaymentProviderConfig {
  id: string;
  school_id: string;
  provider: OnlinePaymentProvider;
  environment: OnlinePaymentEnvironment;
  is_active: boolean;
  pix_enabled: boolean;
  credit_card_enabled: boolean;
  debit_card_enabled: boolean;
  pix_expiration_minutes: number;
  max_installments: number;
  notes: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentTransaction {
  id: string;
  school_id: string;
  charge_id: string;
  financial_guardian_id: string;
  billing_payment_id: string | null;
  provider: OnlinePaymentProvider;
  environment: OnlinePaymentEnvironment;
  method: OnlinePaymentMethod;
  idempotency_key: string;
  external_id: string | null;
  amount_cents: number;
  refunded_amount_cents: number;
  status: OnlineTransactionStatus;
  pix_qr_code_base64: string | null;
  pix_copy_paste: string | null;
  pix_expires_at: string | null;
  checkout_url: string | null;
  card_brand: string | null;
  card_last4: string | null;
  installments: number;
  provider_status: string | null;
  provider_payload: Record<string, unknown>;
  failure_reason: string | null;
  confirmed_at: string | null;
  refunded_at: string | null;
  last_reconciled_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentTransactionWithRelations extends PaymentTransaction {
  charge?: {
    id: string;
    charge_number: string;
    description: string;
    competence_month: string | null;
    due_date: string;
    final_amount_cents: number;
    paid_amount_cents: number;
    status: string;
    student?: { id: string; full_name: string } | null;
  } | null;
  guardian?: {
    id: string;
    full_name: string;
    email: string | null;
    cpf: string | null;
  } | null;
}

export interface PaymentWebhookEvent {
  id: string;
  school_id: string | null;
  provider: OnlinePaymentProvider;
  event_id: string;
  event_type: string;
  external_transaction_id: string | null;
  payment_transaction_id: string | null;
  signature_valid: boolean;
  processing_status: WebhookProcessingStatus;
  attempts: number;
  error_message: string | null;
  request_headers: Record<string, unknown>;
  raw_payload: Record<string, unknown>;
  received_at: string;
  processed_at: string | null;
}

export interface ProviderRuntimeStatus {
  provider: OnlinePaymentProvider;
  credentialsConfigured: boolean;
  webhookSecretConfigured: boolean;
  missingEnvVars: string[];
  recommendedForSchool: boolean;
}

export interface ProviderCatalogEntry {
  provider: OnlinePaymentProvider;
  name: string;
  tagline: string;
  recommendedForBrazilSchools: boolean;
  supportsPixQrCode: boolean;
  supportsPixCopyPaste: boolean;
  supportsCreditCard: boolean;
  supportsDebitCard: boolean;
  supportsRecurringLinks: boolean;
  webhookSignatureMethod: string;
  estimatedFeesSummary: string;
  requirements: string[];
  strengths: string[];
  limitations: string[];
  requiredEnvVars: {
    apiKey: string;
    webhookSecret: string;
    optionalBaseUrl?: string;
  };
  docsUrl: string;
}

export const ONLINE_PROVIDER_LABELS: Record<OnlinePaymentProvider, string> = {
  asaas: "Asaas",
  pagarme: "Pagar.me (Stone)",
  mercado_pago: "Mercado Pago",
  stripe: "Stripe Brasil",
};

export const ONLINE_TRANSACTION_STATUS_LABELS: Record<OnlineTransactionStatus, string> = {
  created: "Criada",
  pending: "Aguardando pagamento",
  authorized: "Autorizada",
  paid: "Paga (confirmada)",
  failed: "Falhou",
  expired: "Expirada",
  cancelled: "Cancelada",
  refunded: "Estornada",
  partially_refunded: "Estorno parcial",
};

export const WEBHOOK_STATUS_LABELS: Record<WebhookProcessingStatus, string> = {
  received: "Recebido",
  processed: "Processado",
  ignored_duplicate: "Duplicado ignorado",
  failed: "Falha no processamento",
};
