"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { toSaoPauloDateKey } from "@/lib/formatters";
import { getBillingReceiptById } from "@/lib/queries/financial";
import { sendBillingReceiptEmail } from "@/lib/email/billing-mailer";
import {
  billingSettingsSchema,
  cancelChargeSchema,
  createManualChargeSchema,
  generateMonthlyTuitionSchema,
  refundBillingPaymentSchema,
  registerManualPaymentSchema,
  sendBillingReceiptEmailSchema,
} from "@/lib/validations/financial-schemas";
import type { ActionResult } from "./auth.actions";

function revalidateAllFinancialPaths() {
  revalidatePath("/admin/financeiro");
  revalidatePath("/admin/cobrancas");
  revalidatePath("/admin/pagamentos");
  revalidatePath("/admin/inadimplencia");
  revalidatePath("/admin/recibos");
  revalidatePath("/admin/dashboard");
  revalidatePath("/admin/alunos");
}

export async function updateBillingSettingsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requirePermission("billing:manage");
  const parsed = billingSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Regras financeiras inválidas.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("billing_settings").upsert(
    {
      school_id: ctx.school.id,
      ...parsed.data,
      receipt_footer: parsed.data.receipt_footer || null,
    },
    { onConflict: "school_id" }
  );

  if (error) return { success: false, error: error.message };

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "BILLING_SETTINGS_UPDATED",
    entity_type: "billing_settings",
    entity_id: ctx.school.id,
    new_data: parsed.data,
  });

  revalidateAllFinancialPaths();
  return { success: true };
}

export async function refreshOverdueChargesAction(): Promise<ActionResult<{ updated: number }>> {
  await requirePermission("billing:manage");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("refresh_overdue_charges", {});
  if (error) return { success: false, error: error.message };

  revalidateAllFinancialPaths();
  return { success: true, data: { updated: Number(data ?? 0) } };
}

export async function generateMonthlyTuitionAction(input: unknown): Promise<
  ActionResult<{
    run_id: string;
    competence_month: string;
    total_active_enrollments: number;
    created_count: number;
    skipped_existing_count: number;
    zero_value_count: number;
  }>
> {
  await requirePermission("billing:manage");
  const parsed = generateMonthlyTuitionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Competência inválida.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("generate_monthly_tuition_charges", {
    p_competence_month: parsed.data.competence_month,
    p_trigger_source: "manual",
  });

  if (error) return { success: false, error: error.message };

  revalidateAllFinancialPaths();
  return {
    success: true,
    data: data as {
      run_id: string;
      competence_month: string;
      total_active_enrollments: number;
      created_count: number;
      skipped_existing_count: number;
      zero_value_count: number;
    },
  };
}

export async function createManualChargeAction(
  input: unknown
): Promise<ActionResult<{ id: string; charge_number: string }>> {
  const ctx = await requirePermission("billing:manage");
  const parsed = createManualChargeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados da cobrança inválidos.",
    };
  }

  const discount = Math.min(parsed.data.discount_cents, parsed.data.original_amount_cents);
  const finalCents = Math.max(parsed.data.original_amount_cents - discount, 0);
  const today = toSaoPauloDateKey(new Date());

  const initialStatus =
    finalCents === 0
      ? "paid"
      : parsed.data.due_date < today
        ? "overdue"
        : parsed.data.due_date <= today
          ? "pending"
          : "upcoming";

  const year = parsed.data.due_date.slice(0, 4);
  const chargeNumber = `COB-${year}-${Math.floor(10000 + Math.random() * 89999)}`;

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("charges")
    .insert({
      school_id: ctx.school.id,
      charge_number: chargeNumber,
      student_id: parsed.data.student_id,
      financial_guardian_id: parsed.data.financial_guardian_id,
      enrollment_id: parsed.data.enrollment_id || null,
      charge_type_id: parsed.data.charge_type_id,
      description: parsed.data.description,
      competence_month: parsed.data.competence_month || null,
      installment_label: parsed.data.installment_label || null,
      original_amount_cents: parsed.data.original_amount_cents,
      discount_cents: discount,
      fine_cents: 0,
      interest_cents: 0,
      final_amount_cents: finalCents,
      paid_amount_cents: 0,
      issued_at: today,
      due_date: parsed.data.due_date,
      paid_at: finalCents === 0 ? new Date().toISOString() : null,
      status: initialStatus,
      notes: parsed.data.notes || null,
      created_by: ctx.user.id,
    })
    .select("id, charge_number")
    .single();

  if (error || !data) {
    if (error?.message.includes("uq_charges_idempotent_monthly")) {
      return {
        success: false,
        error:
          "Já existe uma mensalidade ativa para esta matrícula nesta competência. Informe uma parcela/identificação se for cobrança adicional.",
      };
    }
    return { success: false, error: error?.message ?? "Erro ao criar cobrança." };
  }

  await supabase.from("charge_items").insert({
    school_id: ctx.school.id,
    charge_id: data.id,
    description: parsed.data.description,
    quantity: 1,
    unit_amount_cents: parsed.data.original_amount_cents,
    total_amount_cents: parsed.data.original_amount_cents,
  });

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "CHARGE_CREATED",
    entity_type: "charges",
    entity_id: data.id,
    new_data: {
      charge_number: data.charge_number,
      final_amount_cents: finalCents,
      due_date: parsed.data.due_date,
    },
  });

  revalidateAllFinancialPaths();
  revalidatePath(`/admin/alunos/${parsed.data.student_id}`);
  return { success: true, data };
}

export async function cancelChargeAction(input: unknown): Promise<ActionResult> {
  const ctx = await requirePermission("billing:manage");
  const parsed = cancelChargeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Informe o motivo do cancelamento.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: charge } = await supabase
    .from("charges")
    .select("id, status, paid_amount_cents, charge_number, student_id")
    .eq("id", parsed.data.charge_id)
    .eq("school_id", ctx.school.id)
    .single();

  if (!charge) return { success: false, error: "Cobrança não encontrada." };
  if (charge.paid_amount_cents > 0) {
    return {
      success: false,
      error: "Não é possível cancelar uma cobrança que já recebeu pagamento. Estorne o pagamento primeiro.",
    };
  }

  const { error } = await supabase
    .from("charges")
    .update({
      status: "cancelled",
      notes: `Cancelada: ${parsed.data.reason}`,
    })
    .eq("id", charge.id)
    .eq("school_id", ctx.school.id);

  if (error) return { success: false, error: error.message };

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "CHARGE_CANCELLED",
    entity_type: "charges",
    entity_id: charge.id,
    old_data: { status: charge.status },
    new_data: { status: "cancelled", reason: parsed.data.reason },
  });

  revalidateAllFinancialPaths();
  revalidatePath(`/admin/alunos/${charge.student_id}`);
  return { success: true };
}

export async function registerManualPaymentAction(input: unknown): Promise<
  ActionResult<{
    payment_id: string;
    receipt_id: string;
    receipt_number: string;
    amount_cents: number;
  }>
> {
  await requirePermission("billing:manage");
  const parsed = registerManualPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do pagamento inválidos.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("register_manual_billing_payment", {
    p_financial_guardian_id: parsed.data.financial_guardian_id,
    p_allocations: parsed.data.allocations,
    p_method: parsed.data.method,
    p_paid_at: parsed.data.paid_at ? new Date(parsed.data.paid_at).toISOString() : new Date().toISOString(),
    p_notes: parsed.data.notes || null,
  });

  if (error) {
    const msg = error.message || "";
    if (msg.includes("OVERPAYMENT")) {
      return { success: false, error: "O valor informado excede o saldo em aberto da cobrança." };
    }
    if (msg.includes("CHARGE_NOT_PAYABLE")) {
      return { success: false, error: "Uma das cobranças selecionadas já está paga ou cancelada." };
    }
    return { success: false, error: msg };
  }

  revalidateAllFinancialPaths();
  return {
    success: true,
    data: data as {
      payment_id: string;
      receipt_id: string;
      receipt_number: string;
      amount_cents: number;
    },
  };
}

export async function refundBillingPaymentAction(input: unknown): Promise<
  ActionResult<{
    refund_id: string;
    refund_receipt_id: string;
    refund_receipt_number: string;
    amount_cents: number;
  }>
> {
  await requirePermission("billing:manage");
  const parsed = refundBillingPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do estorno inválidos.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("refund_billing_payment", {
    p_billing_payment_id: parsed.data.billing_payment_id,
    p_reason: parsed.data.reason,
    p_amount_cents: parsed.data.amount_cents ?? null,
  });

  if (error) return { success: false, error: error.message };

  revalidateAllFinancialPaths();
  return {
    success: true,
    data: data as {
      refund_id: string;
      refund_receipt_id: string;
      refund_receipt_number: string;
      amount_cents: number;
    },
  };
}

export async function sendBillingReceiptEmailAction(
  input: unknown
): Promise<ActionResult<{ recipient: string }>> {
  const ctx = await requirePermission("billing:view");
  const parsed = sendBillingReceiptEmailSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Informe um e-mail válido.",
    };
  }

  const receipt = await getBillingReceiptById(parsed.data.receipt_id, ctx.school.id);
  if (!receipt) return { success: false, error: "Recibo não encontrado." };

  const res = await sendBillingReceiptEmail(receipt, parsed.data.recipient_email);
  const supabase = await createServerSupabaseClient();

  await supabase.from("billing_receipt_deliveries").insert({
    school_id: ctx.school.id,
    receipt_id: receipt.id,
    channel: "email",
    recipient: parsed.data.recipient_email,
    status: res.sent ? "sent" : res.skipped ? "skipped" : "failed",
    provider: res.provider ?? null,
    error_message: res.error ?? null,
    sent_by: ctx.user.id,
  });

  if (!res.sent) {
    return { success: false, error: res.error ?? "Falha ao enviar recibo por e-mail." };
  }

  return { success: true, data: { recipient: parsed.data.recipient_email } };
}
