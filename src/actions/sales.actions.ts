"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSaleReceiptData } from "@/lib/queries/sales";
import { sendSaleReceiptEmail, type EmailSendResult } from "@/lib/email/mailer";
import { cancelSaleSchema, createSaleSchema } from "@/lib/validations/schemas";
import type { ActionResult } from "./auth.actions";

const resendEmailSchema = z.object({
  sale_id: z.string().uuid("Pedido inválido."),
  recipient_email: z.string().trim().email("Informe um e-mail válido."),
});

export async function createSaleAction(input: unknown): Promise<
  ActionResult<{
    sale_id: string;
    order_number: string;
    total_cents: number;
    email_status?: EmailSendResult;
  }>
> {
  const ctx = await requirePermission("box_office:sell");
  const parsed = createSaleSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados da venda inválidos.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("create_box_office_sale", {
    p_event_id: parsed.data.event_id,
    p_event_seat_ids: parsed.data.event_seat_ids,
    p_sale_type: parsed.data.sale_type,
    p_payment_method: parsed.data.payment_method,
    p_buyer_name: parsed.data.buyer_name || null,
    p_buyer_phone: parsed.data.buyer_phone || null,
    p_buyer_email: parsed.data.buyer_email || null,
    p_discount_cents: parsed.data.discount_cents ?? 0,
    p_sold_at: parsed.data.sold_at ? new Date(parsed.data.sold_at).toISOString() : null,
    p_complimentary_reason: parsed.data.complimentary_reason || null,
    p_notes: parsed.data.notes || null,
  });

  if (error) {
    const rawMsg = error.message || "";
    if (rawMsg.includes("SEAT_UNAVAILABLE")) {
      return {
        success: false,
        error:
          "Um ou mais assentos selecionados acabaram de ser vendidos ou bloqueados. Atualizamos o mapa — escolha outros assentos.",
      };
    }
    if (rawMsg.includes("EVENT_NOT_OPEN")) {
      return {
        success: false,
        error:
          "Este espetáculo não está com status 'Venda aberta'. Altere o status em Espetáculos ou use o modo Venda Histórica.",
      };
    }
    return { success: false, error: rawMsg };
  }

  const result = data as { sale_id: string; order_number: string; total_cents: number };

  // Vinculo opcional com aluno/responsavel da escola (Fase 7) — compradores externos continuam sem vinculo
  if (parsed.data.student_id || parsed.data.guardian_id) {
    await supabase.rpc("link_sale_to_school_family", {
      p_sale_id: result.sale_id,
      p_student_id: parsed.data.student_id ?? null,
      p_guardian_id: parsed.data.guardian_id ?? null,
    });
  }

  let emailStatus: EmailSendResult | undefined;

  // Envio automatico nao-bloqueante do comprovante quando o e-mail foi informado
  const buyerEmail = parsed.data.buyer_email?.trim();
  if (buyerEmail) {
    const receipt = await getSaleReceiptData(result.sale_id, ctx.school.id);
    if (receipt) {
      emailStatus = await sendSaleReceiptEmail(receipt, buyerEmail);
      await supabase.from("audit_logs").insert({
        school_id: ctx.school.id,
        actor_id: ctx.user.id,
        action: emailStatus.sent ? "RECEIPT_EMAIL_SENT" : "RECEIPT_EMAIL_FAILED",
        entity_type: "sales",
        entity_id: result.sale_id,
        new_data: {
          recipient: buyerEmail,
          provider: emailStatus.provider ?? null,
          skipped: emailStatus.skipped ?? false,
          error: emailStatus.error ?? null,
        },
      });
    }
  }

  revalidatePath("/admin/bilheteria");
  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/vendas");
  revalidatePath("/admin/dashboard");
  revalidatePath("/admin/bilheteria/financeiro");
  revalidatePath("/admin/relatorios");
  revalidatePath("/admin/clientes");

  return {
    success: true,
    data: {
      ...result,
      email_status: emailStatus,
    },
  };
}

export async function resendReceiptEmailAction(input: unknown): Promise<
  ActionResult<{ recipient: string; provider?: string }>
> {
  const ctx = await requirePermission("sales:view");
  const parsed = resendEmailSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Informe um e-mail válido.",
    };
  }

  const receipt = await getSaleReceiptData(parsed.data.sale_id, ctx.school.id);
  if (!receipt) {
    return { success: false, error: "Pedido não encontrado." };
  }

  const emailRes = await sendSaleReceiptEmail(receipt, parsed.data.recipient_email);
  const supabase = await createServerSupabaseClient();

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: emailRes.sent ? "RECEIPT_EMAIL_RESENT" : "RECEIPT_EMAIL_FAILED",
    entity_type: "sales",
    entity_id: receipt.sale_id,
    new_data: {
      recipient: parsed.data.recipient_email,
      provider: emailRes.provider ?? null,
      error: emailRes.error ?? null,
    },
  });

  if (!emailRes.sent) {
    return {
      success: false,
      error: emailRes.error ?? "Falha ao enviar o comprovante por e-mail.",
    };
  }

  return {
    success: true,
    data: {
      recipient: parsed.data.recipient_email,
      provider: emailRes.provider,
    },
  };
}

export async function cancelSaleAction(
  input: unknown
): Promise<ActionResult<{ order_number: string; released_seats: number }>> {
  await requirePermission("sales:cancel");
  const parsed = cancelSaleSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Informe o motivo do cancelamento.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("cancel_sale", {
    p_sale_id: parsed.data.sale_id,
    p_reason: parsed.data.reason,
  });

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/admin/vendas");
  revalidatePath(`/admin/vendas/${parsed.data.sale_id}`);
  revalidatePath(`/comprovantes/${parsed.data.sale_id}`);
  revalidatePath("/admin/bilheteria");
  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/dashboard");
  revalidatePath("/admin/bilheteria/financeiro");
  revalidatePath("/admin/relatorios");

  return {
    success: true,
    data: data as { order_number: string; released_seats: number },
  };
}
