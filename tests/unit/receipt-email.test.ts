import { describe, expect, it } from "vitest";
import { buildReceiptEmailContent } from "@/lib/email/receipt-template";
import {
  generateReceiptPdfBuffer,
  generateReceiptQrArtifacts,
} from "@/lib/pdf/receipt-pdf-server";
import type { ReceiptViewData } from "@/lib/queries/sales-types";

const SAMPLE_RECEIPT: ReceiptViewData = {
  sale_id: "11111111-1111-4111-8111-111111111111",
  order_number: "BT-2026-00042",
  sale_type: "box_office",
  status: "confirmed",
  sold_at: "2026-12-06T21:00:00Z",
  subtotal_cents: 16000,
  discount_cents: 0,
  total_cents: 16000,
  notes: null,
  cancellation_reason: null,
  cancelled_at: null,
  system_name: "BalletTicket",
  school_name: "Studio Gabriela Souza",
  receipt_footer: "Apresente este comprovante na entrada do teatro.",
  event_id: "22222222-2222-4222-8222-222222222222",
  event_name: "O Quebra-Nozes",
  school_display_name: "Studio Gabriela Souza",
  event_date: "2026-12-19",
  event_time: "19:30:00",
  venue_name: "Teatro Bangu Shopping",
  venue_address: "Rua Fonseca, 240 — Bangu Shopping",
  buyer_name: "Ana Carolina <Teste>",
  buyer_phone: "(21) 99999-0000",
  buyer_email: "ana@example.com",
  operator_name: "Claudio Pralon",
  payment_method: "pix",
  payment_status: "paid",
  items: [
    {
      sale_item_id: "33333333-3333-4333-8333-333333333333",
      ticket_code: "44444444-4444-4444-8444-444444444444",
      qr_payload: '{"v":1,"order":"BT-2026-00042"}',
      floor_name: "1º Piso — Plateia",
      sector_name: "Plateia",
      row_label: "A",
      seat_number: "1",
      unit_price_cents: 8000,
      status: "active",
    },
    {
      sale_item_id: "55555555-5555-4555-8555-555555555555",
      ticket_code: "66666666-6666-4666-8666-666666666666",
      qr_payload: '{"v":1,"order":"BT-2026-00042"}',
      floor_name: "1º Piso — Plateia",
      sector_name: "Plateia",
      row_label: "A",
      seat_number: "3",
      unit_price_cents: 8000,
      status: "active",
    },
  ],
};

describe("E-mail de comprovante (HTML + QR Code + PDF no servidor)", () => {
  it("monta HTML e texto com escape seguro e todos os dados da venda", () => {
    const content = buildReceiptEmailContent(SAMPLE_RECEIPT, {
      qrImageSrc: "cid:ticket-qr@balletticket",
    });

    expect(content.subject).toContain("O Quebra-Nozes");
    expect(content.subject).toContain("BT-2026-00042");
    expect(content.html).toContain("Ana Carolina &lt;Teste&gt;");
    expect(content.html).toContain("Teatro Bangu Shopping");
    expect(content.html).toContain("1º Piso — Plateia");
    expect(content.html).toContain("cid:ticket-qr@balletticket");
    expect(content.text).toContain("BT-2026-00042");
    expect(content.text).toContain("Fileira A | Assento 1");
  });

  it("gera QR Code PNG e PDF binário válido no servidor para anexo", async () => {
    const qr = await generateReceiptQrArtifacts(SAMPLE_RECEIPT);
    expect(qr.pngBuffer.subarray(0, 4).toString("hex")).toBe("89504e47"); // assinatura PNG
    expect(qr.dataUrl.startsWith("data:image/png;base64,")).toBe(true);

    const pdf = await generateReceiptPdfBuffer(SAMPLE_RECEIPT, qr.dataUrl);
    expect(pdf.byteLength).toBeGreaterThan(1000);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
