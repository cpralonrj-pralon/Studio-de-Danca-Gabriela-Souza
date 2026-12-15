import { afterEach, describe, expect, it } from "vitest";
import { canAccessRoute } from "@/lib/auth/permissions";
import { computeHmacSha256Hex, safeCompareStrings } from "@/lib/payments/crypto";
import { PAYMENT_PROVIDER_CATALOG } from "@/lib/payments/catalog";
import {
  getAllProvidersRuntimeStatus,
  getPaymentProviderAdapter,
  isSupportedOnlineProvider,
} from "@/lib/payments/registry";
import { ProviderNotConfiguredError } from "@/lib/payments/types";
import {
  createOnlineChargeSchema,
  refundOnlineTransactionSchema,
  saveProviderConfigSchema,
} from "@/lib/validations/online-payment-schemas";

const ENV_BACKUP = {
  ASAAS_API_KEY: process.env.ASAAS_API_KEY,
  ASAAS_WEBHOOK_TOKEN: process.env.ASAAS_WEBHOOK_TOKEN,
  PAGARME_SECRET_KEY: process.env.PAGARME_SECRET_KEY,
  PAGARME_WEBHOOK_SECRET: process.env.PAGARME_WEBHOOK_SECRET,
  MERCADOPAGO_ACCESS_TOKEN: process.env.MERCADOPAGO_ACCESS_TOKEN,
  MERCADOPAGO_WEBHOOK_SECRET: process.env.MERCADOPAGO_WEBHOOK_SECRET,
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
};

afterEach(() => {
  for (const [k, v] of Object.entries(ENV_BACKUP)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("Fase 4 — Pagamentos Online (Arquitetura Independente de Provedor & Webhooks)", () => {
  it("registra todos os 4 provedores no catálogo e na registry sem credenciais hardcoded", () => {
    expect(PAYMENT_PROVIDER_CATALOG).toHaveLength(4);
    expect(isSupportedOnlineProvider("asaas")).toBe(true);
    expect(isSupportedOnlineProvider("pagarme")).toBe(true);
    expect(isSupportedOnlineProvider("mercado_pago")).toBe(true);
    expect(isSupportedOnlineProvider("stripe")).toBe(true);
    expect(isSupportedOnlineProvider("fake_provider")).toBe(false);

    delete process.env.ASAAS_API_KEY;
    delete process.env.ASAAS_WEBHOOK_TOKEN;
    const statuses = getAllProvidersRuntimeStatus();
    const asaas = statuses.find((s) => s.provider === "asaas");
    expect(asaas?.credentialsConfigured).toBe(false);
    expect(asaas?.missingEnvVars).toContain("ASAAS_API_KEY");
    expect(asaas?.missingEnvVars).toContain("ASAAS_WEBHOOK_TOKEN");
  });

  it("nunca simula cobrança PIX quando credenciais não estão configuradas", async () => {
    delete process.env.ASAAS_API_KEY;
    const asaas = getPaymentProviderAdapter("asaas");

    await expect(
      asaas.createPixCharge({
        schoolId: "00000000-0000-4000-8000-000000000001",
        chargeId: "00000000-0000-4000-8000-000000000002",
        chargeNumber: "COB-2026-00001",
        description: "Mensalidade 2026-03",
        amountCents: 25000,
        dueDate: "2026-03-10",
        expirationMinutes: 1440,
        idempotencyKey: "idem-001",
        environment: "sandbox",
        customer: {
          name: "Maria Responsável",
          email: "maria@example.com",
          cpfCnpj: "12345678901",
          phone: "21999999999",
        },
      })
    ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
  });

  it("valida assinatura e normaliza webhook do Asaas (pagamento e estorno)", () => {
    process.env.ASAAS_WEBHOOK_TOKEN = "asaas-test-token-123";
    const adapter = getPaymentProviderAdapter("asaas");

    const rawPaid = JSON.stringify({
      id: "evt_asaas_001",
      event: "PAYMENT_RECEIVED",
      payment: {
        id: "pay_asaas_999",
        value: 250.5,
        status: "RECEIVED",
        confirmedDate: "2026-03-10T14:00:00Z",
      },
    });

    expect(
      adapter.verifyWebhookSignature(rawPaid, new Headers({ "asaas-access-token": "asaas-test-token-123" }))
        .valid
    ).toBe(true);
    expect(
      adapter.verifyWebhookSignature(rawPaid, new Headers({ "asaas-access-token": "wrong-token" }))
        .valid
    ).toBe(false);

    const parsed = adapter.parseWebhookEvent(rawPaid, new Headers());
    expect(parsed.eventId).toBe("evt_asaas_001");
    expect(parsed.kind).toBe("payment.paid");
    expect(parsed.externalTransactionId).toBe("pay_asaas_999");
    expect(parsed.amountCents).toBe(25050);

    const rawRefund = JSON.stringify({
      id: "evt_asaas_002",
      event: "PAYMENT_REFUNDED",
      payment: { id: "pay_asaas_999", value: 250.5, status: "REFUNDED" },
    });
    expect(adapter.parseWebhookEvent(rawRefund, new Headers()).kind).toBe("payment.refunded");
  });

  it("valida assinatura HMAC-SHA256 e normaliza webhook do Pagar.me", () => {
    process.env.PAGARME_WEBHOOK_SECRET = "pagarme-secret-xyz";
    const adapter = getPaymentProviderAdapter("pagarme");

    const rawBody = JSON.stringify({
      id: "hook_pgm_01",
      type: "charge.paid",
      data: {
        id: "ch_pgm_123",
        amount: 32000,
        status: "paid",
        paid_at: "2026-03-10T15:00:00Z",
        last_transaction: { card: { brand: "Visa", last_four_digits: "4242" } },
      },
    });

    const sig = `sha256=${computeHmacSha256Hex("pagarme-secret-xyz", rawBody)}`;
    expect(
      adapter.verifyWebhookSignature(rawBody, new Headers({ "x-hub-signature-256": sig })).valid
    ).toBe(true);
    expect(
      adapter.verifyWebhookSignature(rawBody + " ", new Headers({ "x-hub-signature-256": sig })).valid
    ).toBe(false);

    const parsed = adapter.parseWebhookEvent(rawBody, new Headers());
    expect(parsed.kind).toBe("payment.paid");
    expect(parsed.externalTransactionId).toBe("ch_pgm_123");
    expect(parsed.amountCents).toBe(32000);
    expect(parsed.cardBrand).toBe("Visa");
    expect(parsed.cardLast4).toBe("4242");
  });

  it("valida assinatura HMAC-SHA256 do Mercado Pago com manifest id + request-id + ts", () => {
    process.env.MERCADOPAGO_WEBHOOK_SECRET = "mp-secret-777";
    const adapter = getPaymentProviderAdapter("mercado_pago");

    const rawBody = JSON.stringify({
      id: 987654,
      action: "payment.updated",
      data: { id: "1234567890", status: "approved" },
    });
    const requestId = "req-abc-001";
    const ts = "1700000123";
    const manifest = `id:1234567890;request-id:${requestId};ts:${ts};`;
    const v1 = computeHmacSha256Hex("mp-secret-777", manifest);

    const validHeaders = new Headers({
      "x-request-id": requestId,
      "x-signature": `ts=${ts},v1=${v1}`,
    });
    expect(adapter.verifyWebhookSignature(rawBody, validHeaders).valid).toBe(true);

    const tamperedHeaders = new Headers({
      "x-request-id": "req-tampered",
      "x-signature": `ts=${ts},v1=${v1}`,
    });
    expect(adapter.verifyWebhookSignature(rawBody, tamperedHeaders).valid).toBe(false);

    const parsed = adapter.parseWebhookEvent(rawBody, validHeaders);
    expect(parsed.eventId).toBe("987654");
    expect(parsed.externalTransactionId).toBe("1234567890");
    expect(parsed.kind).toBe("payment.paid");
  });

  it("valida assinatura HMAC-SHA256 e proteção anti-replay temporal da Stripe", () => {
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_stripe";
    const adapter = getPaymentProviderAdapter("stripe");

    const nowMs = 1_750_000_000_000;
    const tsValid = String(Math.floor(nowMs / 1000) - 30);
    const tsExpired = String(Math.floor(nowMs / 1000) - 600);
    const rawBody = JSON.stringify({
      id: "evt_stripe_1",
      type: "checkout.session.completed",
      data: { object: { id: "cs_test_123", amount_total: 18000, payment_status: "paid" } },
    });

    const validSig = computeHmacSha256Hex("whsec_test_stripe", `${tsValid}.${rawBody}`);
    expect(
      adapter.verifyWebhookSignature(
        rawBody,
        new Headers({ "stripe-signature": `t=${tsValid},v1=${validSig}` }),
        nowMs
      ).valid
    ).toBe(true);

    const expiredSig = computeHmacSha256Hex("whsec_test_stripe", `${tsExpired}.${rawBody}`);
    const expiredRes = adapter.verifyWebhookSignature(
      rawBody,
      new Headers({ "stripe-signature": `t=${tsExpired},v1=${expiredSig}` }),
      nowMs
    );
    expect(expiredRes.valid).toBe(false);

    const parsed = adapter.parseWebhookEvent(rawBody, new Headers());
    expect(parsed.kind).toBe("payment.paid");
    expect(parsed.externalTransactionId).toBe("cs_test_123");
    expect(parsed.amountCents).toBe(18000);
  });

  it("aplica matriz de suporte de métodos, valida schemas e restringe rota /admin/pagamentos-online por perfil", () => {
    expect(safeCompareStrings("abc", "abc")).toBe(true);
    expect(safeCompareStrings("abc", "abcd")).toBe(false);

    expect(getPaymentProviderAdapter("pagarme").supportsMethod("debit_card")).toBe(true);
    expect(getPaymentProviderAdapter("asaas").supportsMethod("debit_card")).toBe(false);
    expect(getPaymentProviderAdapter("stripe").supportsMethod("pix")).toBe(false);

    expect(
      saveProviderConfigSchema.safeParse({
        provider: "asaas",
        environment: "sandbox",
        is_active: true,
        pix_enabled: true,
        credit_card_enabled: true,
        debit_card_enabled: false,
        pix_expiration_minutes: 1440,
        max_installments: 3,
      }).success
    ).toBe(true);

    expect(
      createOnlineChargeSchema.safeParse({
        charge_id: "00000000-0000-4000-8000-000000000002",
        method: "pix",
        installments: 1,
      }).success
    ).toBe(true);

    expect(
      refundOnlineTransactionSchema.safeParse({
        transaction_id: "00000000-0000-4000-8000-000000000003",
        reason: "AB", // muito curto (< 3)
      }).success
    ).toBe(false);

    expect(canAccessRoute("admin", "/admin/pagamentos-online")).toBe(true);
    expect(canAccessRoute("finance", "/admin/pagamentos-online")).toBe(true);
    expect(canAccessRoute("teacher", "/admin/pagamentos-online")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/pagamentos-online")).toBe(false);
    expect(canAccessRoute("communication", "/admin/pagamentos-online")).toBe(false);
  });
});
