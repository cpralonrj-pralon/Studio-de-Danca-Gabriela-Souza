import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  calculateLateChargesCents,
  calculateMonthlyTuitionCents,
  calculatePunctualityDiscountCents,
  computeSchoolFinancialDashboard,
  type RawActiveStudentForDashboard,
  type RawBillingPaymentForDashboard,
  type RawChargeForDashboard,
} from "@/lib/financial/engine";
import {
  buildBillingReceiptEmailContent,
  generateBillingReceiptPdfBuffer,
} from "@/lib/pdf/billing-receipt-pdf";
import {
  billingSettingsSchema,
  createManualChargeSchema,
  generateMonthlyTuitionSchema,
  refundBillingPaymentSchema,
  registerManualPaymentSchema,
} from "@/lib/validations/financial-schemas";
import type { BillingReceiptListItem } from "@/types/financial";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";

describe("Fase 3 — Motor Financeiro: Descontos, Bolsas, Irmãos, Multa e Juros", () => {
  it("calcula mensalidade com bolsa integral, bolsa parcial + desconto irmãos + fixo sem float", () => {
    // Bolsa integral = 0
    expect(
      calculateMonthlyTuitionCents({ baseCents: 25000, scholarshipPercent: 100 })
    ).toEqual({ finalCents: 0, totalDiscountCents: 25000 });

    // R$ 200,00 com 10% irmãos = R$ 180,00; menos R$ 20,00 fixo = R$ 160,00
    expect(
      calculateMonthlyTuitionCents({
        baseCents: 20000,
        siblingDiscountPercent: 10,
        fixedDiscountCents: 2000,
      })
    ).toEqual({ finalCents: 16000, totalDiscountCents: 4000 });
  });

  it("calcula multa de 2% e juros pro-rata de 1% a.m. após dias de carência", () => {
    // 30 dias de atraso sobre R$ 200,00 (20000 centavos):
    // Multa 2% = 400 centavos; Juros 1% a.m. em 30 dias = 200 centavos; Total = 20600
    const res = calculateLateChargesCents({
      openPrincipalCents: 20000,
      dueDate: "2026-11-10",
      referenceDate: "2026-12-10",
      lateFeePercent: 2,
      monthlyInterestPercent: 1,
      graceDays: 0,
    });

    expect(res.daysOverdue).toBe(30);
    expect(res.fineCents).toBe(400);
    expect(res.interestCents).toBe(200);
    expect(res.totalDueCents).toBe(20600);

    // Dentro da carência (3 dias atraso, carência 5 dias) => sem multa/juros
    const inGrace = calculateLateChargesCents({
      openPrincipalCents: 20000,
      dueDate: "2026-12-07",
      referenceDate: "2026-12-10",
      lateFeePercent: 2,
      monthlyInterestPercent: 1,
      graceDays: 5,
    });
    expect(inGrace.fineCents).toBe(0);
    expect(inGrace.interestCents).toBe(0);
  });

  it("aplica desconto de pontualidade apenas quando pago com antecedência mínima", () => {
    expect(
      calculatePunctualityDiscountCents({
        baseCents: 20000,
        dueDate: "2026-12-10",
        paymentDate: "2026-12-05",
        punctualityDiscountPercent: 5,
        punctualityDaysBefore: 3,
      })
    ).toBe(1000);

    expect(
      calculatePunctualityDiscountCents({
        baseCents: 20000,
        dueDate: "2026-12-10",
        paymentDate: "2026-12-09",
        punctualityDiscountPercent: 5,
        punctualityDaysBefore: 3,
      })
    ).toBe(0);
  });
});

describe("Fase 3 — Contagem Exata de Alunos (Pagantes / Inadimplentes / Pendentes) vs Cobranças", () => {
  it("CENÁRIO REAL: aluno com 3 mensalidades (2 pagas + 1 atrasada) conta 1 vez como inadimplente", () => {
    const activeStudents: RawActiveStudentForDashboard[] = [
      // Aluno 1: 3 mensalidades (2 pagas + 1 atrasada) -> Inadimplente
      {
        student_id: "st-1",
        student_name: "Ana Clara",
        guardian_id: "g-1",
        guardian_name: "Patrícia",
        guardian_whatsapp: "21999990001",
        guardian_email: "patricia@example.com",
      },
      // Aluno 2 (irmão sob mesmo responsável): 2 mensalidades totalmente pagas -> Pagante
      {
        student_id: "st-2",
        student_name: "Beatriz",
        guardian_id: "g-1",
        guardian_name: "Patrícia",
        guardian_whatsapp: "21999990001",
        guardian_email: "patricia@example.com",
      },
      // Aluno 3: 1 cobrança a vencer (não vencida) + 1 pagamento parcial -> Pendente
      {
        student_id: "st-3",
        student_name: "Helena",
        guardian_id: "g-2",
        guardian_name: "Marcos",
        guardian_whatsapp: "21999990002",
        guardian_email: "marcos@example.com",
      },
    ];

    const charges: RawChargeForDashboard[] = [
      // st-1: 2 pagas + 1 vencida
      {
        id: "c1",
        student_id: "st-1",
        student_name: "Ana Clara",
        financial_guardian_id: "g-1",
        guardian_name: "Patrícia",
        guardian_whatsapp: "21999990001",
        guardian_email: "patricia@example.com",
        charge_type_name: "Mensalidade",
        modality_name: "Ballet Infantil",
        competence_month: "2026-10",
        due_date: "2026-10-10",
        final_amount_cents: 20000,
        paid_amount_cents: 20000,
        status: "paid",
      },
      {
        id: "c2",
        student_id: "st-1",
        student_name: "Ana Clara",
        financial_guardian_id: "g-1",
        guardian_name: "Patrícia",
        guardian_whatsapp: "21999990001",
        guardian_email: "patricia@example.com",
        charge_type_name: "Mensalidade",
        modality_name: "Ballet Infantil",
        competence_month: "2026-11",
        due_date: "2026-11-10",
        final_amount_cents: 20000,
        paid_amount_cents: 20000,
        status: "paid",
      },
      {
        id: "c3",
        student_id: "st-1",
        student_name: "Ana Clara",
        financial_guardian_id: "g-1",
        guardian_name: "Patrícia",
        guardian_whatsapp: "21999990001",
        guardian_email: "patricia@example.com",
        charge_type_name: "Mensalidade",
        modality_name: "Ballet Infantil",
        competence_month: "2026-12",
        due_date: "2026-12-05",
        final_amount_cents: 20400,
        paid_amount_cents: 0,
        status: "overdue",
      },
      // st-2: 2 pagas (incluindo 1 bolsa integral = 0)
      {
        id: "c4",
        student_id: "st-2",
        student_name: "Beatriz",
        financial_guardian_id: "g-1",
        guardian_name: "Patrícia",
        guardian_whatsapp: "21999990001",
        guardian_email: "patricia@example.com",
        charge_type_name: "Mensalidade",
        modality_name: "Jazz",
        competence_month: "2026-11",
        due_date: "2026-11-10",
        final_amount_cents: 18000,
        paid_amount_cents: 18000,
        status: "paid",
      },
      {
        id: "c5",
        student_id: "st-2",
        student_name: "Beatriz",
        financial_guardian_id: "g-1",
        guardian_name: "Patrícia",
        guardian_whatsapp: "21999990001",
        guardian_email: "patricia@example.com",
        charge_type_name: "Mensalidade",
        modality_name: "Jazz",
        competence_month: "2026-12",
        due_date: "2026-12-10",
        final_amount_cents: 0,
        paid_amount_cents: 0,
        status: "paid",
      },
      // st-3: pagamento parcial numa cobrança futura (não vencida)
      {
        id: "c6",
        student_id: "st-3",
        student_name: "Helena",
        financial_guardian_id: "g-2",
        guardian_name: "Marcos",
        guardian_whatsapp: "21999990002",
        guardian_email: "marcos@example.com",
        charge_type_name: "Figurinos",
        modality_name: "Ballet Baby",
        competence_month: "2026-12",
        due_date: "2026-12-20",
        final_amount_cents: 15000,
        paid_amount_cents: 5000,
        status: "partially_paid",
      },
    ];

    const payments: RawBillingPaymentForDashboard[] = [
      {
        id: "p1",
        method: "pix",
        amount_cents: 63000, // Quitação múltipla + parcial
        refunded_amount_cents: 0,
        status: "confirmed",
        paid_at: "2026-11-10T14:00:00Z",
      },
    ];

    const summary = computeSchoolFinancialDashboard({
      activeStudents,
      charges,
      payments,
      referenceDate: "2026-12-12",
    });

    // Contagem de PESSOAS (cada aluno contado no máximo 1 vez!)
    expect(summary.active_students_count).toBe(3);
    expect(summary.delinquent_students_count).toBe(1); // apenas st-1
    expect(summary.paying_students_count).toBe(1); // apenas st-2
    expect(summary.pending_students_count).toBe(1); // apenas st-3
    expect(summary.delinquency_rate_percent).toBe(33.3);

    // Contagem de COBRANÇAS separada da contagem de pessoas
    expect(summary.generated_charges_count).toBe(6);
    expect(summary.paid_charges_count).toBe(4);
    expect(summary.overdue_charges_count).toBe(1);
    expect(summary.pending_charges_count).toBe(1);

    // Saldos exatos em centavos
    expect(summary.total_received_cents).toBe(63000);
    expect(summary.total_overdue_cents).toBe(20400);
    expect(summary.total_pending_cents).toBe(10000); // 15000 - 5000 parcial
    expect(summary.total_receivable_cents).toBe(30400);
  });
});

describe("Fase 3 — Validações Zod, Recibos PDF e Estorno Vinculado", () => {
  it("valida schemas financeiros e pagamento múltiplo em uma transação", () => {
    expect(generateMonthlyTuitionSchema.safeParse({ competence_month: "2026-12" }).success).toBe(true);
    expect(generateMonthlyTuitionSchema.safeParse({ competence_month: "2026-13" }).success).toBe(false);

    expect(
      createManualChargeSchema.safeParse({
        student_id: UUID_1,
        financial_guardian_id: UUID_2,
        charge_type_id: UUID_3,
        description: "Figurino Gala 2026",
        original_amount_cents: 18000,
        due_date: "2026-12-20",
      }).success
    ).toBe(true);

    // Pagamento de 3 cobranças em uma única transação
    expect(
      registerManualPaymentSchema.safeParse({
        financial_guardian_id: UUID_1,
        method: "pix",
        allocations: [
          { charge_id: UUID_1, amount_cents: 20000 },
          { charge_id: UUID_2, amount_cents: 18000 },
          { charge_id: UUID_3, amount_cents: 10000 },
        ],
      }).success
    ).toBe(true);

    expect(
      refundBillingPaymentSchema.safeParse({
        billing_payment_id: UUID_1,
        reason: "Estorno por cobrança duplicada",
      }).success
    ).toBe(true);

    expect(
      billingSettingsSchema.safeParse({
        late_fee_percent: 2,
        monthly_interest_percent: 1,
        punctuality_discount_percent: 5,
        punctuality_days_before: 3,
        sibling_discount_percent: 10,
        default_due_day: 10,
        grace_days: 2,
        auto_generate_enrollment_fee: true,
      }).success
    ).toBe(true);
  });

  it("gera PDF válido para Recibo de Pagamento e Comprovante de Estorno + HTML seguro", () => {
    const sampleReceipt: BillingReceiptListItem = {
      id: UUID_1,
      school_id: UUID_2,
      receipt_number: "REC-2026-00010",
      kind: "payment",
      billing_payment_id: UUID_3,
      billing_refund_id: null,
      original_receipt_id: null,
      student_id: UUID_1,
      financial_guardian_id: UUID_2,
      amount_cents: 38000,
      payment_method: "pix",
      issued_at: "2026-12-12T15:00:00Z",
      receipt_footer: "Recibo válido como quitação.",
      snapshot: {
        school_name: "Studio Gabriela Souza",
        school_document: "12.345.678/0001-99",
        guardian_name: "Patrícia <Mãe>",
        guardian_cpf: "12345678901",
        guardian_email: "patricia@example.com",
        method: "pix",
        paid_at: "2026-12-12T15:00:00Z",
        items: [
          {
            charge_id: UUID_1,
            charge_number: "COB-2026-00001",
            student_name: "Ana Clara",
            type_name: "Mensalidade",
            description: "Mensalidade 2026-12",
            competence_month: "2026-12",
            allocated_cents: 20000,
            charge_final_cents: 20000,
            charge_status_after: "paid",
          },
          {
            charge_id: UUID_2,
            charge_number: "COB-2026-00002",
            student_name: "Beatriz",
            type_name: "Mensalidade",
            description: "Mensalidade 2026-12",
            competence_month: "2026-12",
            allocated_cents: 18000,
            charge_final_cents: 18000,
            charge_status_after: "paid",
          },
        ],
      },
    };

    const pdfPay = generateBillingReceiptPdfBuffer(sampleReceipt);
    expect(pdfPay.byteLength).toBeGreaterThan(1000);
    expect(pdfPay.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const pdfRefund = generateBillingReceiptPdfBuffer({
      ...sampleReceipt,
      receipt_number: "EST-2026-00011",
      kind: "refund",
      snapshot: {
        ...sampleReceipt.snapshot,
        original_receipt_number: "REC-2026-00010",
        refund_reason: "Estorno solicitado",
      },
    });
    expect(pdfRefund.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const email = buildBillingReceiptEmailContent(sampleReceipt);
    expect(email.html).toContain("Patrícia &lt;Mãe&gt;");
    expect(email.subject).toContain("REC-2026-00010");
  });
});

describe("Verificação estrutural da migration 0008 (Financeiro Escolar isolado da Bilheteria)", () => {
  const sql = readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0008_financial_billing.sql"),
    "utf8"
  );

  it("garante 12 tabelas financeiras, índice de idempotência mensal, RLS e REVOKE nas RPCs", () => {
    const tables = [
      "charge_types",
      "billing_settings",
      "discount_rules",
      "scholarships",
      "billing_generation_runs",
      "charges",
      "charge_items",
      "billing_payments",
      "payment_allocations",
      "billing_refunds",
      "billing_receipts",
      "billing_receipt_deliveries",
    ];
    for (const tbl of tables) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS public.${tbl}`);
      expect(sql).toContain(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`);
    }
    expect(sql).toContain("uq_charges_idempotent_monthly");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.generate_monthly_tuition_charges");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.register_manual_billing_payment");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.refund_billing_payment");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.refresh_overdue_charges");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.register_manual_billing_payment");
    expect(sql).toContain("'billing-receipts'");
  });
});
