import { describe, expect, it, vi } from "vitest";
import {
  buildTicketPaymentIdempotencyKey,
  computeTicketOrderTotals,
  startTicketCheckoutSchema,
} from "@/lib/ticketing/online-checkout";

vi.mock("server-only", () => ({}));
import { processTicketPaymentWebhook } from "@/lib/ticketing/ticket-webhook-processor";

const RES_ID = "11111111-1111-4111-8111-111111111111";
const SEAT_ID = "22222222-2222-4222-8222-222222222222";

describe("Fase 5 — Pagamentos Online & Checkout da Bilheteria", () => {
  it("calcula totais do pedido 100% em centavos inteiros com teto seguro de desconto", () => {
    const totals = computeTicketOrderTotals({
      unitPricesCents: [8000, 8000, 6000],
      discountCents: 2000,
      convenienceFeeCents: 500,
    });

    expect(totals.seatCount).toBe(3);
    expect(totals.subtotalCents).toBe(22000);
    expect(totals.discountCents).toBe(2000);
    expect(totals.convenienceFeeCents).toBe(500);
    expect(totals.totalCents).toBe(20500);

    // Desconto maior que subtotal nunca resulta em total negativo
    const capped = computeTicketOrderTotals({
      unitPricesCents: [6000],
      discountCents: 99999,
    });
    expect(capped.discountCents).toBe(6000);
    expect(capped.totalCents).toBe(0);
  });

  it("gera chave de idempotência determinística para prevenir cobrança duplicada", () => {
    const k1 = buildTicketPaymentIdempotencyKey({
      reservationId: RES_ID,
      method: "pix",
      amountCents: 16000,
      installments: 1,
    });
    const k2 = buildTicketPaymentIdempotencyKey({
      reservationId: RES_ID,
      method: "pix",
      amountCents: 16000,
      installments: 1,
    });
    const kCard = buildTicketPaymentIdempotencyKey({
      reservationId: RES_ID,
      method: "credit_card",
      amountCents: 16000,
      installments: 2,
    });

    expect(k1).toBe(k2);
    expect(k1).not.toBe(kCard);
  });

  it("valida schema de checkout e dados opcionais dos portadores", () => {
    const ok = startTicketCheckoutSchema.safeParse({
      reservation_id: RES_ID,
      method: "pix",
      installments: 1,
      buyer_name: "Maria Silva",
      buyer_email: "maria@exemplo.com",
      buyer_phone: "(21) 99999-8888",
      buyer_cpf: "123.456.789-00",
      holders: [{ event_seat_id: SEAT_ID, holder_name: "Ana Silva" }],
    });
    expect(ok.success).toBe(true);

    const invalidInstallments = startTicketCheckoutSchema.safeParse({
      reservation_id: RES_ID,
      method: "credit_card",
      installments: 24,
      buyer_name: "Maria Silva",
      buyer_email: "maria@exemplo.com",
      buyer_phone: "(21) 99999-8888",
    });
    expect(invalidInstallments.success).toBe(false);
  });

  it("rejeita webhook de bilheteria sem assinatura criptográfica válida com HTTP 401", async () => {
    const outcome = await processTicketPaymentWebhook({
      providerParam: "asaas",
      rawBody: JSON.stringify({ id: "evt_fake_1", event: "PAYMENT_RECEIVED" }),
      headers: new Headers(),
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.httpStatus).toBe(401);
    expect(outcome.status).toBe("invalid_signature");
  });
});
