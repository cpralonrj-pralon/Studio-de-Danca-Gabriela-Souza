import { z } from "zod";

export const billingSettingsSchema = z.object({
  late_fee_percent: z.coerce.number().min(0).max(20),
  monthly_interest_percent: z.coerce.number().min(0).max(15),
  punctuality_discount_percent: z.coerce.number().min(0).max(50),
  punctuality_days_before: z.coerce.number().int().min(0).max(20),
  sibling_discount_percent: z.coerce.number().min(0).max(50),
  default_due_day: z.coerce.number().int().min(1).max(28),
  grace_days: z.coerce.number().int().min(0).max(15),
  auto_generate_enrollment_fee: z.boolean().default(true),
  receipt_footer: z.string().trim().max(400).optional().nullable(),
});

export const generateMonthlyTuitionSchema = z.object({
  competence_month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Informe a competência no formato AAAA-MM"),
});

export const createManualChargeSchema = z.object({
  student_id: z.string().uuid("Selecione um aluno"),
  financial_guardian_id: z.string().uuid("Selecione o responsável financeiro"),
  enrollment_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  charge_type_id: z.string().uuid("Selecione o tipo de cobrança"),
  description: z.string().trim().min(3, "Informe a descrição da cobrança").max(200),
  competence_month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Competência inválida (AAAA-MM)")
    .optional()
    .or(z.literal(""))
    .nullable(),
  installment_label: z.string().trim().max(30).optional().nullable(),
  original_amount_cents: z.coerce.number().int().min(1, "Informe um valor maior que zero"),
  discount_cents: z.coerce.number().int().min(0).default(0),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data de vencimento inválida"),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const registerManualPaymentSchema = z.object({
  financial_guardian_id: z.string().uuid("Responsável financeiro inválido"),
  method: z.enum(["pix", "credit_card", "debit_card", "cash", "bank_transfer", "other"]),
  paid_at: z.string().optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  allocations: z
    .array(
      z.object({
        charge_id: z.string().uuid(),
        amount_cents: z.coerce.number().int().min(1, "Valor deve ser maior que zero"),
      })
    )
    .min(1, "Selecione ao menos uma cobrança para quitar"),
});

export const refundBillingPaymentSchema = z.object({
  billing_payment_id: z.string().uuid(),
  amount_cents: z.coerce.number().int().min(1).optional().nullable(),
  reason: z.string().trim().min(3, "Informe o motivo do estorno").max(500),
});

export const cancelChargeSchema = z.object({
  charge_id: z.string().uuid(),
  reason: z.string().trim().min(3, "Informe o motivo do cancelamento").max(400),
});

export const sendBillingReceiptEmailSchema = z.object({
  receipt_id: z.string().uuid(),
  recipient_email: z.string().trim().email("Informe um e-mail válido"),
});
