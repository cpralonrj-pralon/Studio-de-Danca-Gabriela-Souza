import type { OnlinePaymentProvider, ProviderCatalogEntry } from "@/types/online-payments";

/**
 * Catálogo comparativo de provedores compatíveis para escolas de dança no Brasil.
 * Nenhuma credencial é pré-definida ou simulada; todas dependem de aprovação da
 * diretoria e configuração explícita em variáveis de ambiente no servidor.
 */
export const PAYMENT_PROVIDER_CATALOG: ProviderCatalogEntry[] = [
  {
    provider: "asaas",
    name: "Asaas",
    tagline: "Focado em cobranças recorrentes, escolas e serviços no Brasil",
    recommendedForBrazilSchools: true,
    supportsPixQrCode: true,
    supportsPixCopyPaste: true,
    supportsCreditCard: true,
    supportsDebitCard: false,
    supportsRecurringLinks: true,
    webhookSignatureMethod: "Header asaas-access-token validado em tempo constante",
    estimatedFeesSummary:
      "PIX tipicamente por taxa fixa reduzida (~R$ 0,99 a R$ 1,99/transação); Cartão ~2,99% + taxa fixa (sujeito ao plano vigente no contrato Asaas).",
    requirements: [
      "Conta PJ (CNPJ da escola) ou PF aprovada no Asaas",
      "Chave de API Sandbox/Produção configurada em ASAAS_API_KEY",
      "Token de autenticação do webhook configurado em ASAAS_WEBHOOK_TOKEN",
      "CPF/CNPJ do responsável financeiro obrigatório para emissão de cobranças",
    ],
    strengths: [
      "API simples e madura para mensalidades escolares, PIX QR Code/Copia e Cola e links de cartão",
      "Ambiente Sandbox gratuito sem burocracia para homologação",
      "Webhooks detalhados para confirmação, atraso e estorno",
    ],
    limitations: [
      "Não oferece cartão de débito nativo na maioria dos planos padrão",
      "Exige cadastro/sincronização de cliente com CPF/CNPJ válido antes da cobrança",
    ],
    requiredEnvVars: {
      apiKey: "ASAAS_API_KEY",
      webhookSecret: "ASAAS_WEBHOOK_TOKEN",
      optionalBaseUrl: "ASAAS_API_BASE_URL",
    },
    docsUrl: "https://docs.asaas.com/",
  },
  {
    provider: "pagarme",
    name: "Pagar.me (Stone)",
    tagline: "Gateway brasileiro completo com PIX, crédito e débito (API v5)",
    recommendedForBrazilSchools: true,
    supportsPixQrCode: true,
    supportsPixCopyPaste: true,
    supportsCreditCard: true,
    supportsDebitCard: true,
    supportsRecurringLinks: true,
    webhookSignatureMethod: "Assinatura HMAC-SHA256 (x-hub-signature-256) validada em tempo constante",
    estimatedFeesSummary:
      "PIX tipicamente ~0,99% a 1,19%; Cartão de crédito/débito negociado por volume com a Stone/Pagar.me.",
    requirements: [
      "Conta PJ (CNPJ) aprovada no Pagar.me v5",
      "Chave secreta (sk_test_... / sk_live_...) em PAGARME_SECRET_KEY",
      "Segredo de assinatura de webhook em PAGARME_WEBHOOK_SECRET",
      "CPF/CNPJ e endereço do pagador para antifraude de cartão",
    ],
    strengths: [
      "Suporta PIX, Cartão de Crédito e Cartão de Débito no mesmo provedor",
      "Alta estabilidade e conciliação bancária robusta (ecossistema Stone)",
      "Excelente suporte a split e parcelamento",
    ],
    limitations: [
      "Processo de onboarding PJ e análise de risco um pouco mais rigoroso",
      "Débito online depende de autenticação 3DS do banco emissor do responsável",
    ],
    requiredEnvVars: {
      apiKey: "PAGARME_SECRET_KEY",
      webhookSecret: "PAGARME_WEBHOOK_SECRET",
      optionalBaseUrl: "PAGARME_API_BASE_URL",
    },
    docsUrl: "https://docs.pagar.me/",
  },
  {
    provider: "mercado_pago",
    name: "Mercado Pago",
    tagline: "Alta aceitação popular com Checkout Pro, PIX, Crédito e Débito",
    recommendedForBrazilSchools: false,
    supportsPixQrCode: true,
    supportsPixCopyPaste: true,
    supportsCreditCard: true,
    supportsDebitCard: true,
    supportsRecurringLinks: true,
    webhookSignatureMethod: "Assinatura HMAC-SHA256 no header x-signature (ts + v1) com x-request-id",
    estimatedFeesSummary:
      "PIX ~0,99%; Cartão de crédito ~4,98% (recebimento na hora) ou menor para 14/30 dias; Débito ~3,99% (sujeito à tabela vigente).",
    requirements: [
      "Conta Mercado Pago vinculada à escola",
      "Access Token de produção/teste em MERCADOPAGO_ACCESS_TOKEN",
      "Chave secreta de webhooks em MERCADOPAGO_WEBHOOK_SECRET",
    ],
    strengths: [
      "Marca amplamente conhecida pelos pais/responsáveis",
      "Suporta PIX, crédito, débito e saldo em conta Mercado Pago",
      "Aprovação rápida de conta e liberação ágil",
    ],
    limitations: [
      "Taxas de cartão geralmente mais altas que gateways dedicados para recebimento imediato",
      "Webhooks exigem consulta complementar na API de pagamentos para obter todos os metadados",
    ],
    requiredEnvVars: {
      apiKey: "MERCADOPAGO_ACCESS_TOKEN",
      webhookSecret: "MERCADOPAGO_WEBHOOK_SECRET",
    },
    docsUrl: "https://www.mercadopago.com.br/developers/pt/docs",
  },
  {
    provider: "stripe",
    name: "Stripe Brasil",
    tagline: "Infraestrutura global com Checkout hospedado, cartões e webhooks HMAC",
    recommendedForBrazilSchools: false,
    supportsPixQrCode: false,
    supportsPixCopyPaste: false,
    supportsCreditCard: true,
    supportsDebitCard: false,
    supportsRecurringLinks: true,
    webhookSignatureMethod: "Assinatura HMAC-SHA256 no header stripe-signature (t + v1) com tolerância temporal",
    estimatedFeesSummary:
      "Cartão de crédito nacional ~3,99% + R$ 0,39 por transação (sujeito à tabela vigente da Stripe Brasil).",
    requirements: [
      "Conta Stripe Brasil verificada (CNPJ)",
      "Secret Key (sk_test_... / sk_live_...) em STRIPE_SECRET_KEY",
      "Webhook Signing Secret (whsec_...) em STRIPE_WEBHOOK_SECRET",
    ],
    strengths: [
      "Melhor experiência de checkout hospedado para cartão de crédito e recorrência SaaS",
      "Observabilidade de webhooks e documentação de referência mundial",
      "Ideal caso a escola também queira cobrar mensalidades internacionais ou futura assinatura SaaS",
    ],
    limitations: [
      "PIX na Stripe Brasil tem disponibilidade restrita (exige habilitação específica / EBANX), não sendo nativo para todas as contas",
      "Não oferece cartão de débito nacional brasileiro de forma ampla",
    ],
    requiredEnvVars: {
      apiKey: "STRIPE_SECRET_KEY",
      webhookSecret: "STRIPE_WEBHOOK_SECRET",
    },
    docsUrl: "https://docs.stripe.com/",
  },
];

export function getProviderCatalogEntry(provider: OnlinePaymentProvider): ProviderCatalogEntry {
  const entry = PAYMENT_PROVIDER_CATALOG.find((item) => item.provider === provider);
  if (!entry) {
    throw new Error(`Provedor de pagamento desconhecido: ${provider}`);
  }
  return entry;
}
