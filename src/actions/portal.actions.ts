"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { requirePermission } from "@/lib/auth/session";
import { getPaymentProviderAdapter } from "@/lib/payments/registry";
import { ProviderNotConfiguredError, ProviderOperationError } from "@/lib/payments/types";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  portalCreateOnlinePaymentSchema,
  updateGuardianPortalProfileSchema,
} from "@/lib/validations/communications-schemas";
import {
  createGuardianChangeRequestSchema,
  reviewGuardianChangeRequestSchema,
} from "@/lib/portal/helpers";
import type { PaymentProviderConfig, PaymentTransaction } from "@/types/online-payments";

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

export async function updatePortalProfileAction(
  input: unknown
): Promise<ActionResult<{ updated: boolean }>> {
  const { user, school } = await requirePermission("portal:view");
  const parsed = updateGuardianPortalProfileSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await createServerSupabaseClient();
  const { data: rpcData, error: rpcErr } = await supabase.rpc("update_guardian_self_profile", {
    p_phone: parsed.data.phone ?? null,
    p_whatsapp: parsed.data.whatsapp ?? null,
    p_email: parsed.data.email || null,
    p_address: parsed.data.address ?? null,
  });

  if (rpcErr) {
    return { ok: false, error: rpcErr.message };
  }

  const guardianId = (rpcData as { guardian_id?: string } | null)?.guardian_id;
  if (guardianId) {
    const { error: prefErr } = await supabase.from("communication_preferences").upsert(
      {
        school_id: school.id,
        guardian_id: guardianId,
        allow_email_billing: parsed.data.allow_email_billing,
        allow_whatsapp_billing: parsed.data.allow_whatsapp_billing,
        allow_email_announcements: parsed.data.allow_email_announcements,
        allow_whatsapp_announcements: parsed.data.allow_whatsapp_announcements,
        updated_by: user.id,
      },
      { onConflict: "school_id,guardian_id" }
    );
    if (prefErr) {
      return { ok: false, error: `Dados salvos, mas erro nas preferências: ${prefErr.message}` };
    }
  }

  revalidatePath("/portal");
  revalidatePath("/portal/perfil");
  revalidatePath("/portal/familia");
  revalidatePath("/portal/comunicados");
  return { ok: true, data: { updated: true } };
}

export async function submitGuardianChangeRequestAction(
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  const { user, school } = await requirePermission("portal:view");
  const parsed = createGuardianChangeRequestSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await createServerSupabaseClient();
  const { data: guardian } = await supabase
    .from("guardians")
    .select("id")
    .eq("school_id", school.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!guardian) {
    return { ok: false, error: "Seu usuário ainda não está vinculado a um cadastro de responsável." };
  }

  // Validação explícita no servidor do vínculo familiar (nunca confiar apenas no frontend)
  if (parsed.data.target_type === "student" && parsed.data.student_id) {
    const { data: link } = await supabase
      .from("student_guardians")
      .select("id, is_legal_guardian")
      .eq("school_id", school.id)
      .eq("guardian_id", guardian.id)
      .eq("student_id", parsed.data.student_id)
      .maybeSingle();

    if (!link) {
      return {
        ok: false,
        error: "Acesso negado: você não possui vínculo autorizado com este aluno.",
      };
    }
  }

  const requestedFields: Record<string, string> = {};
  if (parsed.data.full_name) requestedFields.full_name = parsed.data.full_name;
  if (parsed.data.birth_date) requestedFields.birth_date = parsed.data.birth_date;
  if (parsed.data.cpf) requestedFields.cpf = parsed.data.cpf;
  if (parsed.data.phone) requestedFields.phone = parsed.data.phone;
  if (parsed.data.whatsapp) requestedFields.whatsapp = parsed.data.whatsapp;
  if (parsed.data.email) requestedFields.email = parsed.data.email;
  if (parsed.data.address) requestedFields.address = parsed.data.address;

  const { data: inserted, error } = await supabase
    .from("guardian_change_requests")
    .insert({
      school_id: school.id,
      guardian_id: guardian.id,
      target_type: parsed.data.target_type,
      student_id: parsed.data.target_type === "student" ? parsed.data.student_id : null,
      requested_fields: requestedFields,
      reason: parsed.data.reason,
      status: "pending",
    })
    .select("id")
    .single();

  if (error) {
    return {
      ok: false,
      error: `Não foi possível registrar a solicitação (${error.message}). Verifique se a migration 0014 foi aplicada.`,
    };
  }

  revalidatePath("/portal/perfil");
  if (parsed.data.student_id) {
    revalidatePath(`/portal/alunos/${parsed.data.student_id}`);
  }
  revalidatePath("/admin/responsaveis");
  return { ok: true, data: { id: inserted.id as string } };
}

export async function reviewGuardianChangeRequestAction(
  input: unknown
): Promise<ActionResult<{ id: string; status: string }>> {
  await requirePermission("guardians:manage");
  const parsed = reviewGuardianChangeRequestSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("review_guardian_change_request", {
    p_request_id: parsed.data.request_id,
    p_decision: parsed.data.decision,
    p_review_notes: parsed.data.review_notes || null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/admin/responsaveis");
  revalidatePath("/admin/alunos");
  revalidatePath("/portal", "layout");

  const res = (data ?? {}) as { id?: string; status?: string };
  return {
    ok: true,
    data: { id: res.id ?? parsed.data.request_id, status: res.status ?? parsed.data.decision },
  };
}

export async function markPortalNotificationReadAction(
  notificationId: string
): Promise<ActionResult<{ read: boolean }>> {
  await requirePermission("portal:view");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("mark_portal_notification_read", {
    p_notification_id: notificationId,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  revalidatePath("/portal");
  revalidatePath("/portal/comunicados");
  return { ok: true, data: { read: Boolean(data) } };
}

export async function getPortalDocumentSignedUrlAction(
  documentId: string
): Promise<ActionResult<{ url: string; fileName: string }>> {
  const { school } = await requirePermission("portal:view");
  const supabase = await createServerSupabaseClient();

  // RLS garante que o responsável só lê documentos de seus próprios alunos vinculados
  const { data: doc, error } = await supabase
    .from("student_documents")
    .select("id, storage_path, file_name")
    .eq("id", documentId)
    .eq("school_id", school.id)
    .maybeSingle();

  if (error || !doc) {
    return { ok: false, error: "Documento não encontrado ou sem autorização de acesso." };
  }

  const admin = createAdminSupabaseClient();
  const { data: signed, error: signErr } = await admin.storage
    .from("student-documents")
    .createSignedUrl(doc.storage_path as string, 60);

  if (signErr || !signed?.signedUrl) {
    return { ok: false, error: "Não foi possível gerar link seguro para o documento." };
  }

  return {
    ok: true,
    data: { url: signed.signedUrl, fileName: doc.file_name as string },
  };
}

/**
 * Permite ao responsável iniciar pagamento online (PIX ou Cartão) EXCLUSIVAMENTE
 * para cobranças autorizadas via RLS (mensalidade, evento, figurino, matrícula).
 * Nunca simula sucesso caso o provedor não esteja configurado.
 */
export async function createPortalOnlinePaymentAction(
  input: unknown
): Promise<ActionResult<PaymentTransaction>> {
  const { user, school } = await requirePermission("portal:view");
  const parsed = portalCreateOnlinePaymentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados de pagamento inválidos." };
  }

  const supabase = await createServerSupabaseClient();

  // 1. Verifica propriedade e visibilidade da cobrança via RLS do próprio responsável
  const { data: charge, error: chargeErr } = await supabase
    .from("charges")
    .select(
      `
      id, school_id, charge_number, description, due_date,
      final_amount_cents, paid_amount_cents, status, financial_guardian_id,
      guardian:guardians(id, full_name, email, cpf, phone)
    `
    )
    .eq("id", parsed.data.charge_id)
    .eq("school_id", school.id)
    .maybeSingle();

  if (chargeErr || !charge) {
    return { ok: false, error: "Cobrança não encontrada ou sem autorização para pagamento." };
  }

  if (charge.status === "paid" || charge.status === "cancelled") {
    return { ok: false, error: "Esta cobrança não está mais em aberto." };
  }

  const openAmountCents = Number(charge.final_amount_cents) - Number(charge.paid_amount_cents);
  if (openAmountCents <= 0) {
    return { ok: false, error: "Não há saldo em aberto nesta cobrança." };
  }

  // 2. Busca provedor ativo configurado pela escola
  const { data: cfgRow } = await supabase
    .from("payment_provider_configs")
    .select("*")
    .eq("school_id", school.id)
    .eq("is_active", true)
    .maybeSingle();

  if (!cfgRow) {
    return {
      ok: false,
      code: "NO_ACTIVE_PROVIDER",
      error:
        "O pagamento online ainda não foi ativado pela secretaria financeira da escola. Entre em contato com a escola para quitar manualmente.",
    };
  }

  const config = cfgRow as PaymentProviderConfig;
  const { method, installments } = parsed.data;
  if (method === "pix" && !config.pix_enabled) {
    return { ok: false, error: "PIX online não está habilitado no momento." };
  }
  if (method === "credit_card" && !config.credit_card_enabled) {
    return { ok: false, error: "Cartão de crédito online não está habilitado no momento." };
  }
  if (method === "debit_card" && !config.debit_card_enabled) {
    return { ok: false, error: "Cartão de débito online não está habilitado no momento." };
  }

  const adapter = getPaymentProviderAdapter(config.provider);
  const { apiMissing } = adapter.getMissingCredentials();
  if (apiMissing.length > 0) {
    return {
      ok: false,
      code: "PROVIDER_NOT_CONFIGURED",
      error:
        "A escola ainda está finalizando a ativação das credenciais de pagamento online. Nenhum pagamento foi simulado.",
    };
  }

  const guardianObj = Array.isArray(charge.guardian) ? charge.guardian[0] : charge.guardian;
  const idempotencyKey = `portal_${charge.id}_${method}_${randomUUID().slice(0, 8)}`;
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

  try {
    const providerResult =
      method === "pix"
        ? await adapter.createPixCharge({
            schoolId: school.id,
            chargeId: charge.id as string,
            chargeNumber: charge.charge_number as string,
            description: charge.description as string,
            amountCents: openAmountCents,
            dueDate: charge.due_date as string,
            expirationMinutes: config.pix_expiration_minutes,
            idempotencyKey,
            environment: config.environment,
            customer: {
              name: guardianObj?.full_name ?? user.full_name,
              email: guardianObj?.email ?? user.email,
              cpfCnpj: guardianObj?.cpf ?? null,
              phone: guardianObj?.phone ?? null,
            },
          })
        : await adapter.createCardCheckout({
            schoolId: school.id,
            chargeId: charge.id as string,
            chargeNumber: charge.charge_number as string,
            description: charge.description as string,
            amountCents: openAmountCents,
            method,
            installments: Math.min(installments, config.max_installments),
            idempotencyKey,
            environment: config.environment,
            successUrl: `${appUrl}/portal/cobrancas?pagamento=em_processamento`,
            cancelUrl: `${appUrl}/portal/cobrancas?pagamento=cancelado`,
            customer: {
              name: guardianObj?.full_name ?? user.full_name,
              email: guardianObj?.email ?? user.email,
              cpfCnpj: guardianObj?.cpf ?? null,
              phone: guardianObj?.phone ?? null,
            },
          });

    let qrBase64 = providerResult.pixQrCodeBase64 ?? null;
    if (method === "pix" && !qrBase64 && providerResult.pixCopyPaste) {
      const dataUrl = await QRCode.toDataURL(providerResult.pixCopyPaste, { width: 280, margin: 1 });
      qrBase64 = dataUrl.replace(/^data:image\/png;base64,/, "");
    }

    const admin = createAdminSupabaseClient();
    const { data: insertedTx, error: insertErr } = await admin
      .from("payment_transactions")
      .insert({
        school_id: school.id,
        charge_id: charge.id,
        financial_guardian_id: charge.financial_guardian_id,
        provider: config.provider,
        environment: config.environment,
        method,
        idempotency_key: idempotencyKey,
        external_id: providerResult.externalId,
        amount_cents: openAmountCents,
        status: providerResult.status === "paid" ? "pending" : providerResult.status,
        pix_qr_code_base64: qrBase64,
        pix_copy_paste: providerResult.pixCopyPaste ?? null,
        pix_expires_at: providerResult.pixExpiresAt ?? null,
        checkout_url: providerResult.checkoutUrl ?? null,
        installments: method === "credit_card" ? Math.min(installments, config.max_installments) : 1,
        provider_status: providerResult.providerStatus,
        provider_payload: providerResult.rawPayload,
        created_by: user.id,
      })
      .select("*")
      .single();

    if (insertErr) {
      return { ok: false, error: `Falha ao registrar transação: ${insertErr.message}` };
    }

    revalidatePath("/portal");
    revalidatePath("/portal/cobrancas");
    revalidatePath("/portal/financeiro");
    return { ok: true, data: insertedTx as PaymentTransaction };
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return {
        ok: false,
        code: err.code,
        error: "Pagamento online aguardando configuração de credenciais pela escola.",
      };
    }
    if (err instanceof ProviderOperationError) {
      return { ok: false, code: err.code, error: err.message };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao gerar pagamento online.",
    };
  }
}
