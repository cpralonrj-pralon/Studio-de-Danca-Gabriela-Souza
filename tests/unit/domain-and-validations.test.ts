import { describe, expect, it } from "vitest";
import {
  cancelSaleSchema,
  createSaleSchema,
  eventSchema,
  floorSchema,
  generateSeatsSchema,
  rowSchema,
} from "@/lib/validations/schemas";
import { canAccessRoute, hasPermission } from "@/lib/auth/permissions";
import { formatCents, parseCurrencyInputToCents } from "@/lib/formatters";
import {
  computeFinancialSummary,
  type RawComplimentaryForFinance,
  type RawSaleForFinance,
} from "@/lib/queries/analytics-calculations";

const SAMPLE_UUID = "11111111-1111-4111-8111-111111111111";
const SAMPLE_UUID_2 = "22222222-2222-4222-8222-222222222222";

describe("Validações de cadastros obrigatórios", () => {
  it("valida cadastro de espetáculo com todos os campos obrigatórios", () => {
    const result = eventSchema.safeParse({
      name: "O Lago dos Cisnes — Gala 2026",
      school_display_name: "Studio de Balé Clássico",
      description: "Espetáculo anual de encerramento",
      event_date: "2026-12-18",
      event_time: "19:30",
      venue_id: SAMPLE_UUID,
      venue_name_snapshot: "Teatro Bangu Shopping",
      venue_address_snapshot: "Rua Fonseca, 240 — Rio de Janeiro/RJ",
      capacity: 420,
      status: "open",
    });
    expect(result.success).toBe(true);
  });

  it("valida cadastro de pisos (1º Piso Plateia e 2º Piso Balcão)", () => {
    const floor1 = floorSchema.safeParse({
      venue_id: SAMPLE_UUID,
      name: "1º Piso — Plateia",
      floor_number: 1,
      capacity: 0,
      display_order: 1,
      row_label_position: "center",
      top_barrier_label: "PALCO",
    });
    const floor2 = floorSchema.safeParse({
      venue_id: SAMPLE_UUID,
      name: "2º Piso — Balcão",
      floor_number: 2,
      capacity: 0,
      display_order: 2,
      row_label_position: "sides",
      top_barrier_label: "Guarda-Corpo Espelhado",
    });
    expect(floor1.success).toBe(true);
    expect(floor2.success).toBe(true);
  });

  it("valida cadastro de fileira com corredor e obstáculo (ex.: Controle de Som e Luz)", () => {
    const row = rowSchema.safeParse({
      venue_floor_id: SAMPLE_UUID,
      sector_id: SAMPLE_UUID_2,
      label: "G",
      display_order: 7,
      visual_offset_x: 0,
      visual_offset_y: 0,
      alignment: "center",
      has_central_aisle: true,
      aisle_positions: [
        { after_index: 4, width_units: 4, label: "Controle de Som e Luz", kind: "obstacle" },
      ],
    });
    expect(row.success).toBe(true);
  });

  it("valida geração de assentos com numeração configurável e rejeita passo zero", () => {
    const ok = generateSeatsSchema.safeParse({
      seating_row_id: SAMPLE_UUID,
      sector_id: SAMPLE_UUID_2,
      side: "left",
      quantity: 12,
      start_number: 1,
      step: 2,
      seat_type: "standard",
    });
    expect(ok.success).toBe(true);

    const invalid = generateSeatsSchema.safeParse({
      seating_row_id: SAMPLE_UUID,
      sector_id: SAMPLE_UUID_2,
      side: "left",
      quantity: 10,
      start_number: 1,
      step: 0,
    });
    expect(invalid.success).toBe(false);
  });
});

describe("Validações de venda presencial, histórica, cortesia e cancelamento", () => {
  it("exige comprador (nome e telefone) em venda presencial simples", () => {
    const missingBuyer = createSaleSchema.safeParse({
      event_id: SAMPLE_UUID,
      event_seat_ids: [SAMPLE_UUID_2],
      sale_type: "box_office",
      payment_method: "pix",
    });
    expect(missingBuyer.success).toBe(false);

    const valid = createSaleSchema.safeParse({
      event_id: SAMPLE_UUID,
      event_seat_ids: [SAMPLE_UUID_2],
      sale_type: "box_office",
      buyer_name: "Maria Silva",
      buyer_phone: "(21) 99999-1234",
      payment_method: "pix",
    });
    expect(valid.success).toBe(true);
  });

  it("permite venda histórica com comprador opcional e data retroativa", () => {
    const historical = createSaleSchema.safeParse({
      event_id: SAMPLE_UUID,
      event_seat_ids: [SAMPLE_UUID_2],
      sale_type: "historical",
      payment_method: "cash",
      sold_at: "2026-10-15T14:30:00Z",
    });
    expect(historical.success).toBe(true);
  });

  it("exige forma de pagamento 'complimentary' para cortesias", () => {
    const wrongMethod = createSaleSchema.safeParse({
      event_id: SAMPLE_UUID,
      event_seat_ids: [SAMPLE_UUID_2],
      sale_type: "complimentary",
      payment_method: "pix",
    });
    expect(wrongMethod.success).toBe(false);

    const rightMethod = createSaleSchema.safeParse({
      event_id: SAMPLE_UUID,
      event_seat_ids: [SAMPLE_UUID_2],
      sale_type: "complimentary",
      payment_method: "complimentary",
      complimentary_reason: "Professora convidada",
    });
    expect(rightMethod.success).toBe(true);
  });

  it("exige motivo para cancelamento de venda", () => {
    expect(cancelSaleSchema.safeParse({ sale_id: SAMPLE_UUID, reason: "" }).success).toBe(false);
    expect(
      cancelSaleSchema.safeParse({ sale_id: SAMPLE_UUID, reason: "Desistência do comprador" })
        .success
    ).toBe(true);
  });
});

describe("Segurança e controle de permissões por perfil", () => {
  it("impede operador de alterar teatro, cancelar vendas ou acessar financeiro", () => {
    expect(hasPermission("operator", "box_office:sell")).toBe(true);
    expect(hasPermission("operator", "sales:view")).toBe(true);
    expect(hasPermission("operator", "venue:manage")).toBe(false);
    expect(hasPermission("operator", "sales:cancel")).toBe(false);
    expect(hasPermission("operator", "settings:manage")).toBe(false);
    expect(canAccessRoute("operator", "/mapa-assentos/configurar")).toBe(false);
    expect(canAccessRoute("operator", "/financeiro")).toBe(false);
  });

  it("restringe perfil financeiro a consultas e relatórios", () => {
    expect(hasPermission("finance", "finance:view")).toBe(true);
    expect(hasPermission("finance", "reports:view")).toBe(true);
    expect(hasPermission("finance", "box_office:sell")).toBe(false);
    expect(hasPermission("finance", "sales:cancel")).toBe(false);
    expect(hasPermission("finance", "venue:manage")).toBe(false);
  });

  it("concede acesso completo ao administrador", () => {
    expect(hasPermission("admin", "venue:manage")).toBe(true);
    expect(hasPermission("admin", "sales:cancel")).toBe(true);
    expect(hasPermission("admin", "settings:manage")).toBe(true);
    expect(hasPermission("admin", "finance:view")).toBe(true);
  });
});

describe("Cálculos financeiros e atualização do Dashboard", () => {
  it("converte valores monetários em centavos sem erro de ponto flutuante", () => {
    expect(parseCurrencyInputToCents("80,00")).toBe(8000);
    expect(parseCurrencyInputToCents("1.250,50")).toBe(125050);
    expect(formatCents(8000)).toContain("80,00");
  });

  it("separa faturamento recebido, cancelamentos e cortesias corretamente", () => {
    const sales: RawSaleForFinance[] = [
      {
        id: "s1",
        event_id: "e1",
        event_name: "Gala 2026",
        sale_type: "box_office",
        status: "confirmed",
        subtotal_cents: 16000,
        total_cents: 16000,
        sold_at: "2026-12-06T14:00:00Z",
        payment_method: "pix",
        payment_status: "paid",
        payment_amount_cents: 16000,
        items: [
          { floor_name: "1º Piso — Plateia", unit_price_cents: 8000, status: "active" },
          { floor_name: "1º Piso — Plateia", unit_price_cents: 8000, status: "active" },
        ],
      },
      {
        id: "s2",
        event_id: "e1",
        event_name: "Gala 2026",
        sale_type: "historical",
        status: "confirmed",
        subtotal_cents: 6000,
        total_cents: 6000,
        sold_at: "2026-11-20T10:00:00Z",
        payment_method: "cash",
        payment_status: "paid",
        payment_amount_cents: 6000,
        items: [{ floor_name: "2º Piso — Balcão", unit_price_cents: 6000, status: "active" }],
      },
      {
        id: "s3",
        event_id: "e1",
        event_name: "Gala 2026",
        sale_type: "box_office",
        status: "cancelled",
        subtotal_cents: 8000,
        total_cents: 8000,
        sold_at: "2026-12-06T15:00:00Z",
        payment_method: "credit_card",
        payment_status: "refunded",
        payment_amount_cents: 8000,
        items: [{ floor_name: "1º Piso — Plateia", unit_price_cents: 8000, status: "cancelled" }],
      },
      {
        id: "s4",
        event_id: "e1",
        event_name: "Gala 2026",
        sale_type: "complimentary",
        status: "confirmed",
        subtotal_cents: 8000,
        total_cents: 0,
        sold_at: "2026-12-06T16:00:00Z",
        payment_method: "complimentary",
        payment_status: "paid",
        payment_amount_cents: 0,
        items: [{ floor_name: "1º Piso — Plateia", unit_price_cents: 0, status: "active" }],
      },
    ];

    const complimentary: RawComplimentaryForFinance[] = [
      { id: "c1", event_id: "e1", reference_value_cents: 8000, sale_status: "confirmed" },
    ];

    const summary = computeFinancialSummary(sales, complimentary, "2026-12-06");

    expect(summary.gross_billed_cents).toBe(22000);
    expect(summary.total_received_cents).toBe(22000);
    expect(summary.total_cancelled_cents).toBe(8000);
    expect(summary.complimentary_count).toBe(1);
    expect(summary.complimentary_reference_cents).toBe(8000);
    expect(summary.today_sales_count).toBe(2); // s1 + s4 (s3 foi cancelada)
    expect(summary.today_received_cents).toBe(16000);
    expect(summary.by_floor.find((f) => f.floor_name === "1º Piso — Plateia")?.tickets_count).toBe(3);
    expect(summary.by_floor.find((f) => f.floor_name === "2º Piso — Balcão")?.tickets_count).toBe(1);
  });
});
