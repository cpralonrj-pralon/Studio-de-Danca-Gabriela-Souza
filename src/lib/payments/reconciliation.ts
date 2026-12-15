import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type {
  OnlinePaymentEnvironment,
  OnlinePaymentProvider,
  OnlineTransactionStatus,
} from "@/types/online-payments";
import { getPaymentProviderAdapter } from "./registry";
import { ProviderNotConfiguredError } from "./types";

export interface ReconcileSingleResult {
  transactionId: string;
  previousStatus: OnlineTransactionStatus;
  newStatus: OnlineTransactionStatus;
  confirmed: boolean;
  message: string;
}

export async function reconcileOnlineTransactionById(
  transactionId: string,
  schoolId: string
): Promise<ReconcileSingleResult> {
  const admin = createAdminSupabaseClient();
  const { data: tx, error } = await admin
    .from("payment_transactions")
    .select("*")
    .eq("id", transactionId)
    .eq("school_id", schoolId)
    .maybeSingle();

  if (error || !tx) {
    throw new Error("Transação online não encontrada.");
  }

  const previousStatus = tx.status as OnlineTransactionStatus;
  if (!tx.external_id) {
    throw new Error("Esta transação ainda não possui identificador externo no provedor.");
  }

  const provider = tx.provider as OnlinePaymentProvider;
  const environment = tx.environment as OnlinePaymentEnvironment;
  const adapter = getPaymentProviderAdapter(provider);

  const missing = adapter.getMissingCredentials().apiMissing;
  if (missing.length > 0) {
    throw new ProviderNotConfiguredError(provider, missing);
  }

  const remote = await adapter.getTransactionStatus(tx.external_id as string, environment);

  if (remote.status === "paid") {
    const { data, error: rpcErr } = await admin.rpc("confirm_online_payment_transaction", {
      p_transaction_id: transactionId,
      p_paid_at: remote.paidAt ?? new Date().toISOString(),
      p_provider_status: remote.providerStatus,
      p_provider_payload: remote.rawPayload,
      p_card_brand: remote.cardBrand ?? null,
      p_card_last4: remote.cardLast4 ?? null,
    });
    if (rpcErr) throw new Error(rpcErr.message);
    const res = (data ?? {}) as { already_confirmed?: boolean };
    return {
      transactionId,
      previousStatus,
      newStatus: "paid",
      confirmed: !res.already_confirmed,
      message: res.already_confirmed
        ? "Transação já estava confirmada."
        : "Pagamento confirmado via reconciliação e recibo gerado.",
    };
  }

  if (remote.status === "refunded" || remote.status === "partially_refunded") {
    const { error: rpcErr } = await admin.rpc("mark_online_payment_refunded", {
      p_transaction_id: transactionId,
      p_reason: `Estorno detectado via reconciliação (${provider})`,
      p_amount_cents: null,
      p_provider_status: remote.providerStatus,
      p_provider_payload: remote.rawPayload,
      p_operator_id: null,
    });
    if (rpcErr) throw new Error(rpcErr.message);
    return {
      transactionId,
      previousStatus,
      newStatus: remote.status,
      confirmed: false,
      message: "Estorno reconciliado com o provedor.",
    };
  }

  const { error: statusErr } = await admin.rpc("reconcile_online_payment_status", {
    p_transaction_id: transactionId,
    p_new_status: remote.status,
    p_provider_status: remote.providerStatus,
    p_failure_reason: remote.failureReason ?? null,
    p_provider_payload: remote.rawPayload,
  });
  if (statusErr) throw new Error(statusErr.message);

  return {
    transactionId,
    previousStatus,
    newStatus: remote.status,
    confirmed: false,
    message: `Status consultado no provedor: ${remote.providerStatus}.`,
  };
}

export async function reconcilePendingOnlineTransactions(schoolId: string) {
  const admin = createAdminSupabaseClient();
  const { data: pendingList, error } = await admin
    .from("payment_transactions")
    .select("id")
    .eq("school_id", schoolId)
    .in("status", ["created", "pending", "authorized"])
    .not("external_id", "is", null)
    .order("created_at", { ascending: true })
    .limit(50);

  if (error) {
    throw new Error(`Erro ao listar transações pendentes: ${error.message}`);
  }

  let checked = 0;
  let confirmed = 0;
  let updated = 0;
  const errors: string[] = [];

  for (const row of pendingList ?? []) {
    checked += 1;
    try {
      const res = await reconcileOnlineTransactionById(row.id as string, schoolId);
      if (res.confirmed) confirmed += 1;
      if (res.newStatus !== res.previousStatus) updated += 1;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "Erro de reconciliação.");
    }
  }

  return { checked, confirmed, updated, errors };
}
