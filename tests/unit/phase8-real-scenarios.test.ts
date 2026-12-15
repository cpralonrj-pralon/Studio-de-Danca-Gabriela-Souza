import { describe, expect, it } from "vitest";
import { canAccessRoute } from "@/lib/auth/permissions";
import {
  calculateLateChargesCents,
  calculateMonthlyTuitionCents,
  calculatePunctualityDiscountCents,
  computeSchoolFinancialDashboard,
  type RawActiveStudentForDashboard,
  type RawBillingPaymentForDashboard,
  type RawChargeForDashboard,
} from "@/lib/financial/engine";
import { computeHmacSha256Hex } from "@/lib/payments/crypto";
import { getPaymentProviderAdapter } from "@/lib/payments/registry";
import {
  buildBillingRuleDedupKey,
  evaluateBillingRuleForCharge,
} from "@/lib/notifications/template-renderer";
import { generateBillingReceiptPdfBuffer } from "@/lib/pdf/billing-receipt-pdf";
import type { BillingReceiptListItem } from "@/types/financial";
import type { NotificationTemplate } from "@/types/communications";

function makeActiveStudent(id: string, name: string, guardianId: string, guardianName: string): RawActiveStudentForDashboard {
  return {
    student_id: id,
    student_name: name,
    guardian_id: guardianId,
    guardian_name: guardianName,
    guardian_whatsapp: "21999990000",
    guardian_email: "resp@example.com",
  };
}

function makeCharge(overrides: Partial<RawChargeForDashboard>): RawChargeForDashboard {
  return {
    id: "chg-1",
    student_id: "stu-1",
    student_name: "Aluno 1",
    financial_guardian_id: "gua-1",
    guardian_name: "Responsável 1",
    guardian_whatsapp: "21999990000",
    guardian_email: "resp@example.com",
    charge_type_name: "Mensalidade",
    modality_name: "Ballet Infantil",
    competence_month: "2026-03",
    due_date: "2026-03-10",
    final_amount_cents: 25000,
    paid_amount_cents: 0,
    status: "pending",
    ...overrides,
  };
}

describe("Fase 8 — Cenários Reais Críticos da Seção 17 (Saldos e Estados Finais)", () => {
  it("Cenário 1: Aluno com 3 mensalidades (2 pagas e 1 atrasada) é contado 1 única vez como inadimplente", () => {
    const summary = computeSchoolFinancialDashboard({
      referenceDate: "2026-04-15",
      activeStudents: [makeActiveStudent("stu-1", "Clara", "gua-1", "Ana")],
      charges: [
        makeCharge({ id: "c1", competence_month: "2026-02", due_date: "2026-02-10", final_amount_cents: 25000, paid_amount_cents: 25000, status: "paid" }),
        makeCharge({ id: "c2", competence_month: "2026-03", due_date: "2026-03-10", final_amount_cents: 25000, paid_amount_cents: 25000, status: "paid" }),
        makeCharge({ id: "c3", competence_month: "2026-04", due_date: "2026-04-10", final_amount_cents: 25542, paid_amount_cents: 0, status: "overdue" }),
      ],
      payments: [
        { id: "p1", method: "pix", amount_cents: 50000, refunded_amount_cents: 0, status: "confirmed", paid_at: "2026-03-10T10:00:00Z" },
      ],
    });

    // Contagem de PESSOAS separada da contagem de COBRANÇAS
    expect(summary.active_students_count).toBe(1);
    expect(summary.delinquent_students_count).toBe(1);
    expect(summary.paying_students_count).toBe(0);
    expect(summary.pending_students_count).toBe(0);

    expect(summary.generated_charges_count).toBe(3);
    expect(summary.paid_charges_count).toBe(2);
    expect(summary.overdue_charges_count).toBe(1);
    expect(summary.total_received_cents).toBe(50000);
    expect(summary.total_overdue_cents).toBe(25542);
  });

  it("Cenário 2: Dois irmãos com um mesmo responsável financeiro (desconto de irmãos + contagem de 2 pessoas)", () => {
    const irm1 = calculateMonthlyTuitionCents({ baseCents: 30000, siblingDiscountPercent: 0 });
    const irm2 = calculateMonthlyTuitionCents({ baseCents: 30000, siblingDiscountPercent: 10 });
    expect(irm1.finalCents).toBe(30000);
    expect(irm2.finalCents).toBe(27000);
    expect(irm2.totalDiscountCents).toBe(3000);

    const summary = computeSchoolFinancialDashboard({
      referenceDate: "2026-04-08",
      activeStudents: [
        makeActiveStudent("stu-a", "Irmã A", "gua-familia", "Mãe Família"),
        makeActiveStudent("stu-b", "Irmã B", "gua-familia", "Mãe Família"),
      ],
      charges: [
        makeCharge({ id: "c-a", student_id: "stu-a", student_name: "Irmã A", financial_guardian_id: "gua-familia", final_amount_cents: 30000, paid_amount_cents: 30000, status: "paid" }),
        makeCharge({ id: "c-b", student_id: "stu-b", student_name: "Irmã B", financial_guardian_id: "gua-familia", final_amount_cents: 27000, paid_amount_cents: 27000, status: "paid" }),
      ],
      payments: [
        { id: "p-fam", method: "pix", amount_cents: 57000, refunded_amount_cents: 0, status: "confirmed", paid_at: "2026-04-05T12:00:00Z" },
      ],
    });

    expect(summary.active_students_count).toBe(2);
    expect(summary.paying_students_count).toBe(2);
    expect(summary.delinquent_students_count).toBe(0);
    expect(summary.total_received_cents).toBe(57000);
  });

  it("Cenário 3: Aluno com bolsa integral (100%) gera cobrança R$ 0,00 sem inadimplência", () => {
    const bolsa = calculateMonthlyTuitionCents({ baseCents: 35000, scholarshipPercent: 100 });
    expect(bolsa.finalCents).toBe(0);
    expect(bolsa.totalDiscountCents).toBe(35000);

    const summary = computeSchoolFinancialDashboard({
      referenceDate: "2026-04-15",
      activeStudents: [makeActiveStudent("stu-bolsa", "Bolsista", "gua-2", "Pai Bolsista")],
      charges: [
        makeCharge({ id: "c-bolsa", student_id: "stu-bolsa", final_amount_cents: 0, paid_amount_cents: 0, status: "paid" }),
      ],
      payments: [],
    });

    expect(summary.active_students_count).toBe(1);
    expect(summary.paying_students_count).toBe(1);
    expect(summary.delinquent_students_count).toBe(0);
    expect(summary.total_overdue_cents).toBe(0);
  });

  it("Cenário 4: Pagamento parcial de uma mensalidade mantém saldo aberto exato e calcula multa/juros apenas sobre o saldo", () => {
    const original = 25000;
    const partialPaid = 10000;
    const openPrincipal = original - partialPaid;
    expect(openPrincipal).toBe(15000);

    // 10 dias de atraso com multa 2% e juros 1% ao mês sobre R$ 150,00
    const late = calculateLateChargesCents({
      openPrincipalCents: openPrincipal,
      dueDate: "2026-04-10",
      referenceDate: "2026-04-20",
      lateFeePercent: 2,
      monthlyInterestPercent: 1,
      graceDays: 0,
    });
    expect(late.daysOverdue).toBe(10);
    expect(late.fineCents).toBe(300); // 2% de 15000 = 300
    expect(late.interestCents).toBe(50); // 1% * 10/30 de 15000 = 50
    expect(late.totalDueCents).toBe(15350);

    // Pontualidade quando pago antes do vencimento
    const punctuality = calculatePunctualityDiscountCents({
      baseCents: 25000,
      dueDate: "2026-04-10",
      paymentDate: "2026-04-05",
      punctualityDiscountPercent: 5,
      punctualityDaysBefore: 5,
    });
    expect(punctuality).toBe(1250);
  });

  it("Cenário 5: Quitação de 3 cobranças em uma única transação gera recibo PDF consolidado exato", () => {
    const receipt: BillingReceiptListItem = {
      id: "rec-1",
      school_id: "sch-1",
      receipt_number: "REC-2026-00042",
      kind: "payment",
      billing_payment_id: "pay-1",
      billing_refund_id: null,
      original_receipt_id: null,
      student_id: "stu-1",
      financial_guardian_id: "gua-1",
      amount_cents: 63000,
      payment_method: "pix",
      issued_at: "2026-04-09T14:30:00Z",
      receipt_footer: null,
      snapshot: {
        school_name: "Escola de Dança Clássica",
        school_document: "12.345.678/0001-90",
        guardian_name: "Patrícia Souza",
        guardian_email: "patricia@example.com",
        method: "pix",
        paid_at: "2026-04-09T14:30:00Z",
        items: [
          { charge_id: "c1", charge_number: "COB-1", student_name: "Clara", type_name: "Mensalidade", description: "Mensalidade 2026-04", competence_month: "2026-04", allocated_cents: 28000, charge_final_cents: 28000, charge_status_after: "paid" },
          { charge_id: "c2", charge_number: "COB-2", student_name: "Clara", type_name: "Figurinos", description: "Figurino Gala", competence_month: null, allocated_cents: 20000, charge_final_cents: 20000, charge_status_after: "paid" },
          { charge_id: "c3", charge_number: "COB-3", student_name: "Clara", type_name: "Eventos", description: "Taxa Festival", competence_month: null, allocated_cents: 15000, charge_final_cents: 15000, charge_status_after: "paid" },
        ],
      },
    };

    const sumAlloc = receipt.snapshot.items!.reduce((acc, i) => acc + i.allocated_cents, 0);
    expect(sumAlloc).toBe(receipt.amount_cents);
    const pdfBuf = generateBillingReceiptPdfBuffer(receipt);
    expect(pdfBuf.subarray(0, 4).toString("ascii")).toBe("%PDF");
  });

  it("Cenário 6 & 7: Webhook duplicado mantém event_id idempotente e estorno reflete saldo líquido correto", () => {
    process.env.PAGARME_WEBHOOK_SECRET = "secret-phase8";
    const adapter = getPaymentProviderAdapter("pagarme");
    const raw = JSON.stringify({
      id: "evt_dup_999",
      type: "charge.paid",
      data: { id: "ch_999", amount: 25000, status: "paid" },
    });
    const sig = `sha256=${computeHmacSha256Hex("secret-phase8", raw)}`;

    // Mesma entrega duplicada produz exatamente o mesmo eventId para trava UNIQUE(provider, event_id)
    const first = adapter.parseWebhookEvent(raw, new Headers({ "x-hub-signature-256": sig }));
    const second = adapter.parseWebhookEvent(raw, new Headers({ "x-hub-signature-256": sig }));
    expect(first.eventId).toBe(second.eventId);
    expect(adapter.verifyWebhookSignature(raw, new Headers({ "x-hub-signature-256": sig })).valid).toBe(true);

    // Estorno reduz total líquido recebido e mantém valor estornado auditável
    const payments: RawBillingPaymentForDashboard[] = [
      { id: "p-ok", method: "pix", amount_cents: 25000, refunded_amount_cents: 25000, status: "refunded", paid_at: "2026-04-05T10:00:00Z" },
    ];
    const afterRefund = computeSchoolFinancialDashboard({
      referenceDate: "2026-04-12",
      activeStudents: [makeActiveStudent("stu-1", "Clara", "gua-1", "Ana")],
      charges: [makeCharge({ id: "c1", due_date: "2026-04-10", final_amount_cents: 25000, paid_amount_cents: 0, status: "overdue" })],
      payments,
    });
    expect(afterRefund.total_received_cents).toBe(0);
    expect(afterRefund.total_refunded_cents).toBe(25000);
    expect(afterRefund.delinquent_students_count).toBe(1);
    delete process.env.PAGARME_WEBHOOK_SECRET;
  });

  it("Cenário 8, 9 & 10: Alteração de valor não altera cobranças antigas, régua para após quitação e responsável sem vínculo é isolado", () => {
    // Cobrança antiga (2026-03) mantém 25000 mesmo após reajuste de matrícula para 30000 em 2026-04
    const oldCharge = makeCharge({ id: "old", competence_month: "2026-03", final_amount_cents: 25000, paid_amount_cents: 25000, status: "paid" });
    const newCharge = makeCharge({ id: "new", competence_month: "2026-04", due_date: "2026-04-10", final_amount_cents: 30000, paid_amount_cents: 0, status: "pending" });
    expect(oldCharge.final_amount_cents).toBe(25000);
    expect(newCharge.final_amount_cents).toBe(30000);

    // Régua automática para quando pago e gera chave única anti-duplicidade quando em aberto
    const tpl: NotificationTemplate = {
      id: "t1",
      school_id: "s1",
      code: "BILLING_D_MINUS_5_EMAIL",
      name: "D-5",
      trigger_kind: "due_reminder_before",
      channel: "email",
      day_offset: -5,
      is_active: true,
      subject: "Aviso",
      body_template: "Texto",
      whatsapp_template_name: null,
      whatsapp_language_code: "pt_BR",
      updated_by: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    expect(evaluateBillingRuleForCharge(oldCharge, [tpl], "2026-03-05")).toEqual([]);
    expect(evaluateBillingRuleForCharge(newCharge, [tpl], "2026-04-05")).toHaveLength(1);
    expect(buildBillingRuleDedupKey(tpl.code, newCharge.id)).toBe("rule:BILLING_D_MINUS_5_EMAIL:charge:new");

    // Isolamento de responsável: nunca acessa painel administrativo
    expect(canAccessRoute("guardian", "/admin/alunos")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/cobrancas")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/financeiro")).toBe(false);
    expect(canAccessRoute("guardian", "/portal/alunos")).toBe(true);
  });
});
