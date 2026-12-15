import { describe, expect, it } from "vitest";
import { canAccessRoute, hasPermission } from "@/lib/auth/permissions";
import { createSaleSchema } from "@/lib/validations/schemas";

const VALID_EVENT_ID = "00000000-0000-4000-8000-000000000001";
const VALID_SEAT_ID = "00000000-0000-4000-8000-000000000002";
const VALID_STUDENT_ID = "00000000-0000-4000-8000-000000000003";
const VALID_GUARDIAN_ID = "00000000-0000-4000-8000-000000000004";

describe("Fase 7 — Integração e Homologação Regressiva da Bilheteria", () => {
  it("permite venda presencial para comprador externo SEM exigir aluno ou responsável", () => {
    const externalBuyerSale = createSaleSchema.safeParse({
      event_id: VALID_EVENT_ID,
      event_seat_ids: [VALID_SEAT_ID],
      sale_type: "box_office",
      buyer_name: "Carlos Visitante Externo",
      buyer_phone: "(21) 99999-1111",
      buyer_email: "carlos@example.com",
      payment_method: "pix",
    });

    expect(externalBuyerSale.success).toBe(true);
    if (externalBuyerSale.success) {
      expect(externalBuyerSale.data.student_id).toBeUndefined();
      expect(externalBuyerSale.data.guardian_id).toBeUndefined();
    }
  });

  it("aceita vínculo opcional com aluno e responsável no mesmo pedido de bilheteria", () => {
    const familyLinkedSale = createSaleSchema.safeParse({
      event_id: VALID_EVENT_ID,
      event_seat_ids: [VALID_SEAT_ID],
      sale_type: "box_office",
      buyer_name: "Fernanda Mãe",
      buyer_phone: "(21) 98888-2222",
      buyer_email: "fernanda@example.com",
      payment_method: "credit_card",
      student_id: VALID_STUDENT_ID,
      guardian_id: VALID_GUARDIAN_ID,
    });

    expect(familyLinkedSale.success).toBe(true);
    if (familyLinkedSale.success) {
      expect(familyLinkedSale.data.student_id).toBe(VALID_STUDENT_ID);
      expect(familyLinkedSale.data.guardian_id).toBe(VALID_GUARDIAN_ID);
    }
  });

  it("preserva modos de Ingresso Físico (histórico) e Cortesia da V1", () => {
    const historical = createSaleSchema.safeParse({
      event_id: VALID_EVENT_ID,
      event_seat_ids: [VALID_SEAT_ID],
      sale_type: "historical",
      payment_method: "cash",
      sold_at: "2026-10-10T15:30",
    });
    expect(historical.success).toBe(true);

    const complimentary = createSaleSchema.safeParse({
      event_id: VALID_EVENT_ID,
      event_seat_ids: [VALID_SEAT_ID],
      sale_type: "complimentary",
      payment_method: "complimentary",
      complimentary_reason: "Convidado da direção",
    });
    expect(complimentary.success).toBe(true);

    const invalidComplimentary = createSaleSchema.safeParse({
      event_id: VALID_EVENT_ID,
      event_seat_ids: [VALID_SEAT_ID],
      sale_type: "complimentary",
      payment_method: "pix",
    });
    expect(invalidComplimentary.success).toBe(false);
  });

  it("preserva RBAC e separação de rotas entre Bilheteria e Financeiro Escolar", () => {
    // PDV Bilheteria
    expect(canAccessRoute("admin", "/admin/bilheteria")).toBe(true);
    expect(canAccessRoute("secretary", "/admin/bilheteria")).toBe(true);
    expect(canAccessRoute("operator", "/admin/bilheteria")).toBe(true);
    expect(canAccessRoute("finance", "/admin/bilheteria")).toBe(false);
    expect(canAccessRoute("teacher", "/admin/bilheteria")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/bilheteria")).toBe(false);

    // Financeiro da Bilheteria separado do Escolar
    expect(canAccessRoute("admin", "/admin/bilheteria/financeiro")).toBe(true);
    expect(canAccessRoute("finance", "/admin/bilheteria/financeiro")).toBe(true);
    expect(canAccessRoute("operator", "/admin/bilheteria/financeiro")).toBe(false);
    expect(canAccessRoute("secretary", "/admin/bilheteria/financeiro")).toBe(false);

    // Cancelamento continua exclusivo de admin
    expect(hasPermission("admin", "sales:cancel")).toBe(true);
    expect(hasPermission("operator", "sales:cancel")).toBe(false);
    expect(hasPermission("secretary", "sales:cancel")).toBe(false);
    expect(hasPermission("finance", "sales:cancel")).toBe(false);
  });
});
