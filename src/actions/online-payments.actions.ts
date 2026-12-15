"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { requirePermission } from "@/lib/auth/session";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getPaymentProviderAdapter } from "@/lib/payments/registry";
import {
  reconcileOnlineTransactionById,
  reconcilePendingOnlineTransactions,
} from "@/lib/payments/reconciliation";
import { reprocessFailedWebhookEvent } from "@/lib/payments/webhook-processor";
import { ProviderNotConfiguredError, ProviderOperationError } from "@/lib/payments/types";
import {
  createOnlineChargeSchema,
  refundOnlineTransactionSchema,
  saveProviderConfigSchema,
} from "@/lib/validations/online-payment-schemas";
import type {
  OnlinePaymentEnvironment,
  OnlinePaymentProvider,
  PaymentProviderConfig,
  PaymentTransaction,
} from "@/types/online-payments";

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; missingEnvVars?: string[] };

function revalidateOnlinePaths() {
  revalidatePath("/admin/pagamentos-online");
  revalidatePath("/admin/cobrancas");
  revalidatePath("/admin/pagamentos");
  revalidatePath("/admin/financeiro");
  revalidatePath("/admin/inadimplencia");
  revalidatePath("/admin/recibos");
  revalidatePath("/admin/dashboard");
}

export async function savePaymentProviderConfigAction(
  input: unknown
): Promise<ActionResult<PaymentProviderConfig>> {
  const { user, school } = await requirePermission("billing:manage");
  const parsed = saveProviderConfigSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Configuração inválida." };
  }

  const payload = parsed.data;
  const adapter = getPaymentProviderAdapter(payload.provider);
  const { apiMissing, webhookMissing } = adapter.getMissingCredentials();

  // Impede ativar ambiente de produção sem credenciais reais configuradas no servidor
  if (payload.is_active && payload.environment === "production" && apiMissing.length > 0) {
    return {
      ok: false,
      code: "PROVIDER_NOT_CONFIGURED",
      missingEnvVars: [...apiMissing, ...webhookMissing],
      error: `Não é possível ativar produção sem configurar as credenciais no servidor: ${apiMissing.join(", ")}.`,
    };
  }

  const supabase = await createServerSupabaseClient();

  // Se estiver ativando este provedor, desativa os demais da escola para manter 1 provedor principal ativo
  if (payload.is_active) {
    await supabase
      .from("payment_provider_configs")
      .update({ is_active: false })
      .eq("school_id", school.id)
      .neq("provider", payload.provider);
  }

  const { data, error } = await supabase
    .from("payment_provider_configs")
    .upsert(
      {
        school_id: school.id,
        provider: payload.provider,
        environment: payload.environment,
        is_active: payload.is_active,
        pix_enabled: payload.pix_enabled && adapter.supportsMethod("pix"),
        credit_card_enabled: payload.credit_card_enabled && adapter.supportsMethod("credit_card"),
        debit_card_enabled: payload.debit_card_enabled && adapter.supportsMethod("debit_card"),
        pix_expiration_minutes: payload.pix_expiration_minutes,
        max_installments: payload.max_installments,
        notes: payload.notes ?? null,
        updated_by: user.id,
      },
      { onConflict: "school_id,provider" }
    )
    .select("*")
    .single();

  if (error) {
    return { ok: false, error: `Erro ao salvar configuração do provedor: ${error.message}` };
  }

  await supabase.from("audit_logs").insert({
    school_id: school.id,
    actor_id: user.id,
    action: "PAYMENT_PROVIDER_CONFIG_SAVED",
    entity_type: "payment_provider_configs",
    entity_id: data.id,
    new_data: {
      provider: payload.provider,
      environment: payload.environment,
      is_active: payload.is_active,
      pix_enabled: payload.pix_enabled,
      credit_card_enabled: payload.credit_card_enabled,
      debit_card_enabled: payload.debit_card_enabled,
    },
  });

  revalidateOnlinePaths();
  return { ok: true, data: data as PaymentProviderConfig };
}

export async function createOnlineChargeAction(
  input: unknown
): Promise<ActionResult<PaymentTransaction>> {
  const { user, school } = await requirePermission("billing:manage");
  const parsed = createOnlineChargeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const { charge_id, method, installments, provider: requestedProvider } = parsed.data;
  const supabase = await createServerSupabaseClient();

  // 1. Busca configuração ativa (ou solicitada)
  const configQuery = supabase
    .from("payment_provider_configs")
    .select("*")
    .eq("school_id", school.id);

  const { data: configRow } = requestedProvider
    ? await configQuery.eq("provider", requestedProvider).maybeSingle()
    : await configQuery.eq("is_active", true).maybeSingle();

  if (!configRow) {
    return {
      ok: false,
      code: "NO_ACTIVE_PROVIDER",
      error:
        "Nenhum provedor de pagamento online ativo configurado. Acesse Pagamentos Online para escolher e configurar um provedor.",
    };
  }

  const config = configRow as PaymentProviderConfig;
  if (method === "pix" && !config.pix_enabled) {
    return { ok: false, error: "PIX está desabilitado na configuração atual do provedor." };
  }
  if (method === "credit_card" && !config.credit_card_enabled) {
    return {
      ok: false,
      error: "Cartão de crédito está desabilitado na configuração atual do provedor.",
    };
  }
  if (method === "debit_card" && !config.debit_card_enabled) {
    return {
      ok: false,
      error: "Cartão de débito está desabilitado na configuração atual do provedor.",
    };
  }
  if (installments > config.max_installments) {
    return {
      ok: false,
      error: `Parcelamento máximo configurado para esta escola é de ${config.max_installments}x.`,
    };
  }

  const adapter = getPaymentProviderAdapter(config.provider);
  if (!adapter.supportsMethod(method)) {
    return {
      ok: false,
      error: `O provedor ${config.provider} não suporta o método selecionado (${method}).`,
    };
  }

  const { apiMissing } = adapter.getMissingCredentials();
  if (apiMissing.length > 0) {
    return {
      ok: false,
      code: "PROVIDER_NOT_CONFIGURED",
      missingEnvVars: apiMissing,
      error: `Credenciais do provedor ${config.provider} não configuradas no servidor (${apiMissing.join(", ")}). Nenhum pagamento foi simulado.`,
    };
  }

  // 2. Carrega cobrança e valida saldo em aberto no servidor
  const { data: charge, error: chargeError } = await supabase
    .from("charges")
    .select(
      `
      id, school_id, charge_number, description, due_date, final_amount_cents, paid_amount_cents, status,
      financial_guardian_id,
      guardian:guardians(id, full_name, email, cpf, phone)
    `
    )
    .eq("id", charge_id)
    .eq("school_id", school.id)
    .maybeSingle();

  if (chargeError || !charge) {
    return { ok: false, error: "Cobrança não encontrada." };
  }

  if (charge.status === "paid" || charge.status === "cancelled") {
    return { ok: false, error: `A cobrança ${charge.charge_number} não está disponível para pagamento online.` };
  }

  const openAmountCents = Number(charge.final_amount_cents) - Number(charge.paid_amount_cents);
  if (openAmountCents <= 0) {
    return { ok: false, error: "Esta cobrança não possui saldo em aberto." };
  }

  const guardianObj = Array.isArray(charge.guardian) ? charge.guardian[0] : charge.guardian;
  const idempotencyKey = `bt_${charge.id}_${method}_${randomUUID().slice(0, 8)}`;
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
              name: guardianObj?.full_name ?? "Responsável Financeiro",
              email: guardianObj?.email ?? null,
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
            installments: method === "credit_card" ? installments : 1,
            idempotencyKey,
            environment: config.environment,
            successUrl: `${appUrl}/admin/pagamentos-online?checkout=sucesso`,
            cancelUrl: `${appUrl}/admin/pagamentos-online?checkout=cancelado`,
            customer: {
              name: guardianObj?.full_name ?? "Responsável Financeiro",
              email: guardianObj?.email ?? null,
              cpfCnpj: guardianObj?.cpf ?? null,
              phone: guardianObj?.phone ?? null,
            },
          });

    // Gera imagem QR Code PNG base64 caso o provedor devolva apenas o código PIX Copia e Cola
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
        installments: method === "credit_card" ? installments : 1,
        provider_status: providerResult.providerStatus,
        provider_payload: providerResult.rawPayload,
        created_by: user.id,
      })
      .select("*")
      .single();

    if (insertErr) {
      return { ok: false, error: `Falha ao registrar transação online: ${insertErr.message}` };
    }

    await admin.from("audit_logs").insert({
      school_id: school.id,
      actor_id: user.id,
      action: "ONLINE_TRANSACTION_CREATED",
      entity_type: "payment_transactions",
      entity_id: insertedTx.id,
      new_data: {
        charge_id: charge.id,
        provider: config.provider,
        method,
        amount_cents: openAmountCents,
        external_id: providerResult.externalId,
      },
    });

    revalidateOnlinePaths();
    return { ok: true, data: insertedTx as PaymentTransaction };
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return {
        ok: false,
        code: err.code,
        missingEnvVars: err.missingEnvVars,
        error: err.message,
      };
    }
    if (err instanceof ProviderOperationError) {
      return { ok: false, code: err.code, error: err.message };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao criar cobrança no provedor online.",
    };
  }
}

export async function reconcileOnlineTransactionAction(
  transactionId: string
): Promise<ActionResult<{ message: string; newStatus: string }>> {
  const { school } = await requirePermission("billing:manage");
  try {
    const res = await reconcileOnlineTransactionById(transactionId, school.id);
    revalidateOnlinePaths();
    return { ok: true, data: { message: res.message, newStatus: res.newStatus } };
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return {
        ok: false,
        code: err.code,
        missingEnvVars: err.missingEnvVars,
        error: err.message,
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao reconciliar transação.",
    };
  }
}

export async function reconcileAllPendingTransactionsAction(): Promise<
  ActionResult<{ checked: number; confirmed: number; updated: number; errors: string[] }>
> {
  const { school } = await requirePermission("billing:manage");
  try {
    const summary = await reconcilePendingOnlineTransactions(school.id);
    revalidateOnlinePaths();
    return { ok: true, data: summary };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao reconciliar transações pendentes.",
    };
  }
}

export async function refundOnlineTransactionAction(
  input: unknown
): Promise<ActionResult<{ refund_receipt_number?: string }>> {
  const { user, school } = await requirePermission("billing:manage");
  const parsed = refundOnlineTransactionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados de estorno inválidos." };
  }

  const { transaction_id, reason, amount_cents } = parsed.data;
  const admin = createAdminSupabaseClient();
  const { data: tx, error } = await admin
    .from("payment_transactions")
    .select("*")
    .eq("id", transaction_id)
    .eq("school_id", school.id)
    .maybeSingle();

  if (error || !tx) {
    return { ok: false, error: "Transação online não encontrada." };
  }

  if (tx.status !== "paid" && tx.status !== "partially_refunded") {
    return { ok: false, error: "Somente transações online confirmadas podem ser estornadas." };
  }

  if (!tx.external_id) {
    return { ok: false, error: "Transação sem identificador externo no provedor." };
  }

  const refundable = Number(tx.amount_cents) - Number(tx.refunded_amount_cents ?? 0);
  const refundAmount = amount_cents ?? refundable;
  if (refundAmount <= 0 || refundAmount > refundable) {
    return { ok: false, error: "Valor de estorno excede o saldo estornável da transação." };
  }

  const adapter = getPaymentProviderAdapter(tx.provider as OnlinePaymentProvider);
  try {
    const providerRefund = await adapter.refundTransaction({
      externalId: tx.external_id as string,
      amountCents: refundAmount,
      reason,
      environment: tx.environment as OnlinePaymentEnvironment,
    });

    const { data: rpcData, error: rpcErr } = await admin.rpc("mark_online_payment_refunded", {
      p_transaction_id: transaction_id,
      p_reason: reason,
      p_amount_cents: refundAmount,
      p_provider_status: providerRefund.providerStatus,
      p_provider_payload: providerRefund.rawPayload,
      p_operator_id: user.id,
    });
    if (rpcErr) {
      return { ok: false, error: rpcErr.message };
    }

    const res = (rpcData ?? {}) as { refund_receipt_number?: string };
    revalidateOnlinePaths();
    return { ok: true, data: { refund_receipt_number: res.refund_receipt_number } };
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError) {
      return {
        ok: false,
        code: err.code,
        missingEnvVars: err.missingEnvVars,
        error: err.message,
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao processar estorno no provedor.",
    };
  }
}

export async function reprocessWebhookEventAction(
  webhookEventId: string
): Promise<ActionResult<{ note: string }>> {
  const { school } = await requirePermission("billing:manage");
  try {
    const res = await reprocessFailedWebhookEvent(webhookEventId, school.id);
    revalidateOnlinePaths();
    return { ok: true, data: { note: res.note } };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao reprocessar webhook.",
    };
  }
}
