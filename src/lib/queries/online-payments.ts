import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getAllProvidersRuntimeStatus } from "@/lib/payments/registry";
import type {
  PaymentProviderConfig,
  PaymentTransactionWithRelations,
  PaymentWebhookEvent,
  ProviderRuntimeStatus,
} from "@/types/online-payments";

export interface OnlinePaymentsOverview {
  migrationReady: boolean;
  configs: PaymentProviderConfig[];
  runtimeStatuses: ProviderRuntimeStatus[];
  transactions: PaymentTransactionWithRelations[];
  webhookEvents: PaymentWebhookEvent[];
  openCharges: Array<{
    id: string;
    charge_number: string;
    description: string;
    due_date: string;
    final_amount_cents: number;
    paid_amount_cents: number;
    status: string;
    student_name: string;
    guardian_name: string;
    guardian_cpf: string | null;
    guardian_email: string | null;
  }>;
  summary: {
    totalTransactions: number;
    pendingCount: number;
    paidCount: number;
    paidVolumeCents: number;
    failedOrExpiredCount: number;
    webhookProcessedCount: number;
    webhookDuplicateCount: number;
    webhookFailedCount: number;
  };
}

function isMissingRelationError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    Boolean(error.message?.includes("does not exist")) ||
    Boolean(error.message?.includes("Could not find the table"))
  );
}

export async function getOnlinePaymentsOverview(schoolId: string): Promise<OnlinePaymentsOverview> {
  const supabase = await createServerSupabaseClient();
  const runtimeStatuses = getAllProvidersRuntimeStatus();

  const [configsRes, txRes, webhooksRes, openChargesRes] = await Promise.all([
    supabase
      .from("payment_provider_configs")
      .select("*")
      .eq("school_id", schoolId)
      .order("provider", { ascending: true }),
    supabase
      .from("payment_transactions")
      .select(
        `
        *,
        charge:charges(
          id, charge_number, description, competence_month, due_date, final_amount_cents, paid_amount_cents, status,
          student:students(id, full_name)
        ),
        guardian:guardians(id, full_name, email, cpf)
      `
      )
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("payment_webhook_events")
      .select("*")
      .order("received_at", { ascending: false })
      .limit(100),
    supabase
      .from("charges")
      .select(
        `
        id, charge_number, description, due_date, final_amount_cents, paid_amount_cents, status,
        student:students(full_name),
        guardian:guardians(full_name, cpf, email)
      `
      )
      .eq("school_id", schoolId)
      .in("status", ["upcoming", "pending", "partially_paid", "overdue"])
      .order("due_date", { ascending: true })
      .limit(100),
  ]);

  if (isMissingRelationError(configsRes.error) || isMissingRelationError(txRes.error)) {
    return {
      migrationReady: false,
      configs: [],
      runtimeStatuses,
      transactions: [],
      webhookEvents: [],
      openCharges: [],
      summary: {
        totalTransactions: 0,
        pendingCount: 0,
        paidCount: 0,
        paidVolumeCents: 0,
        failedOrExpiredCount: 0,
        webhookProcessedCount: 0,
        webhookDuplicateCount: 0,
        webhookFailedCount: 0,
      },
    };
  }

  const configs = (configsRes.data ?? []) as PaymentProviderConfig[];
  const transactions = (txRes.data ?? []) as unknown as PaymentTransactionWithRelations[];
  const webhookEvents = (webhooksRes.data ?? []) as PaymentWebhookEvent[];

  const openCharges = ((openChargesRes.data ?? []) as Array<{
    id: string;
    charge_number: string;
    description: string;
    due_date: string;
    final_amount_cents: number;
    paid_amount_cents: number;
    status: string;
    student?: { full_name?: string } | Array<{ full_name?: string }> | null;
    guardian?: { full_name?: string; cpf?: string | null; email?: string | null } | Array<{ full_name?: string; cpf?: string | null; email?: string | null }> | null;
  }>)
    .filter((c) => c.final_amount_cents > c.paid_amount_cents)
    .map((c) => {
      const studentObj = Array.isArray(c.student) ? c.student[0] : c.student;
      const guardianObj = Array.isArray(c.guardian) ? c.guardian[0] : c.guardian;
      return {
        id: c.id,
        charge_number: c.charge_number,
        description: c.description,
        due_date: c.due_date,
        final_amount_cents: c.final_amount_cents,
        paid_amount_cents: c.paid_amount_cents,
        status: c.status,
        student_name: studentObj?.full_name ?? "Aluno",
        guardian_name: guardianObj?.full_name ?? "Responsável",
        guardian_cpf: guardianObj?.cpf ?? null,
        guardian_email: guardianObj?.email ?? null,
      };
    });

  let pendingCount = 0;
  let paidCount = 0;
  let paidVolumeCents = 0;
  let failedOrExpiredCount = 0;

  for (const tx of transactions) {
    if (tx.status === "created" || tx.status === "pending" || tx.status === "authorized") {
      pendingCount += 1;
    } else if (tx.status === "paid") {
      paidCount += 1;
      paidVolumeCents += tx.amount_cents;
    } else if (tx.status === "failed" || tx.status === "expired" || tx.status === "cancelled") {
      failedOrExpiredCount += 1;
    }
  }

  let webhookProcessedCount = 0;
  let webhookDuplicateCount = 0;
  let webhookFailedCount = 0;
  for (const ev of webhookEvents) {
    if (ev.processing_status === "processed") webhookProcessedCount += 1;
    else if (ev.processing_status === "ignored_duplicate") webhookDuplicateCount += 1;
    else if (ev.processing_status === "failed") webhookFailedCount += 1;
  }

  return {
    migrationReady: true,
    configs,
    runtimeStatuses,
    transactions,
    webhookEvents,
    openCharges,
    summary: {
      totalTransactions: transactions.length,
      pendingCount,
      paidCount,
      paidVolumeCents,
      failedOrExpiredCount,
      webhookProcessedCount,
      webhookDuplicateCount,
      webhookFailedCount,
    },
  };
}
