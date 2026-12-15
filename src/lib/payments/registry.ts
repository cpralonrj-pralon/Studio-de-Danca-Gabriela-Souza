import type { OnlinePaymentProvider, ProviderRuntimeStatus } from "@/types/online-payments";
import { AsaasPaymentAdapter } from "./adapters/asaas";
import { MercadoPagoPaymentAdapter } from "./adapters/mercado-pago";
import { PagarmePaymentAdapter } from "./adapters/pagarme";
import { StripePaymentAdapter } from "./adapters/stripe";
import { PAYMENT_PROVIDER_CATALOG } from "./catalog";
import type { PaymentProviderAdapter } from "./types";

const ADAPTERS: Record<OnlinePaymentProvider, PaymentProviderAdapter> = {
  asaas: new AsaasPaymentAdapter(),
  pagarme: new PagarmePaymentAdapter(),
  mercado_pago: new MercadoPagoPaymentAdapter(),
  stripe: new StripePaymentAdapter(),
};

export function isSupportedOnlineProvider(value: string): value is OnlinePaymentProvider {
  return value in ADAPTERS;
}

export function getPaymentProviderAdapter(provider: OnlinePaymentProvider): PaymentProviderAdapter {
  const adapter = ADAPTERS[provider];
  if (!adapter) {
    throw new Error(`Adaptador não registrado para o provedor: ${provider}`);
  }
  return adapter;
}

export function getProviderRuntimeStatus(provider: OnlinePaymentProvider): ProviderRuntimeStatus {
  const adapter = getPaymentProviderAdapter(provider);
  const catalog = PAYMENT_PROVIDER_CATALOG.find((item) => item.provider === provider);
  const { apiMissing, webhookMissing } = adapter.getMissingCredentials();
  return {
    provider,
    credentialsConfigured: apiMissing.length === 0,
    webhookSecretConfigured: webhookMissing.length === 0,
    missingEnvVars: [...apiMissing, ...webhookMissing],
    recommendedForSchool: Boolean(catalog?.recommendedForBrazilSchools),
  };
}

export function getAllProvidersRuntimeStatus(): ProviderRuntimeStatus[] {
  return PAYMENT_PROVIDER_CATALOG.map((entry) => getProviderRuntimeStatus(entry.provider));
}
