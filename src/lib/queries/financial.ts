import { createServerSupabaseClient } from "@/lib/supabase/server";
import { toSaoPauloDateKey } from "@/lib/formatters";
import {
  computeSchoolFinancialDashboard,
  type RawActiveStudentForDashboard,
  type RawBillingPaymentForDashboard,
  type RawChargeForDashboard,
} from "@/lib/financial/engine";
import type {
  BillingGenerationRunRecord,
  BillingPaymentListItem,
  BillingPaymentMethod,
  BillingPaymentStatus,
  BillingReceiptListItem,
  BillingReceiptSnapshot,
  BillingSettingsRecord,
  ChargeListItem,
  ChargeStatus,
  ChargeTypeRecord,
  SchoolFinancialSummary,
} from "@/types/financial";

const PAGE_SIZE = 1000;

export function buildDefaultBillingSettings(schoolId: string): BillingSettingsRecord {
  return {
    school_id: schoolId,
    late_fee_percent: 2,
    monthly_interest_percent: 1,
    punctuality_discount_percent: 0,
    punctuality_days_before: 0,
    sibling_discount_percent: 0,
    default_due_day: 10,
    grace_days: 0,
    auto_generate_enrollment_fee: true,
    receipt_footer: "Recibo válido como comprovante de quitação financeira escolar.",
  };
}

export async function getBillingSettings(schoolId: string): Promise<{
  settings: BillingSettingsRecord;
  schemaMissing?: boolean;
}> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("billing_settings")
    .select("*")
    .eq("school_id", schoolId)
    .maybeSingle();

  if (error) {
    return { settings: buildDefaultBillingSettings(schoolId), schemaMissing: true };
  }

  if (!data) {
    return { settings: buildDefaultBillingSettings(schoolId) };
  }

  return {
    settings: {
      school_id: data.school_id,
      late_fee_percent: Number(data.late_fee_percent ?? 2),
      monthly_interest_percent: Number(data.monthly_interest_percent ?? 1),
      punctuality_discount_percent: Number(data.punctuality_discount_percent ?? 0),
      punctuality_days_before: Number(data.punctuality_days_before ?? 0),
      sibling_discount_percent: Number(data.sibling_discount_percent ?? 0),
      default_due_day: Number(data.default_due_day ?? 10),
      grace_days: Number(data.grace_days ?? 0),
      auto_generate_enrollment_fee: Boolean(data.auto_generate_enrollment_fee ?? true),
      receipt_footer: data.receipt_footer ?? null,
    },
  };
}

export async function getChargeTypes(schoolId: string): Promise<ChargeTypeRecord[]> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("charge_types")
    .select("*")
    .eq("school_id", schoolId)
    .eq("is_active", true)
    .order("display_order", { ascending: true });
  return (data ?? []) as ChargeTypeRecord[];
}

export async function getGenerationRuns(schoolId: string): Promise<BillingGenerationRunRecord[]> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("billing_generation_runs")
    .select("*")
    .eq("school_id", schoolId)
    .order("created_at", { ascending: false })
    .limit(24);
  return (data ?? []) as BillingGenerationRunRecord[];
}

export interface ChargesFilterParams {
  search?: string;
  status?: string;
  chargeTypeId?: string;
  competenceMonth?: string;
  studentId?: string;
  guardianId?: string;
}

export async function getChargesList(
  schoolId: string,
  filters: ChargesFilterParams = {}
): Promise<{ items: ChargeListItem[]; schemaMissing?: boolean }> {
  const supabase = await createServerSupabaseClient();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allRows: any[] = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from("charges")
      .select(
        `*,
        students!inner(full_name),
        guardians!inner(full_name, whatsapp, email),
        charge_types!inner(code, name),
        enrollments(modalities(name))`
      )
      .eq("school_id", schoolId)
      .order("due_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (filters.status) query = query.eq("status", filters.status);
    if (filters.chargeTypeId) query = query.eq("charge_type_id", filters.chargeTypeId);
    if (filters.competenceMonth) query = query.eq("competence_month", filters.competenceMonth);
    if (filters.studentId) query = query.eq("student_id", filters.studentId);
    if (filters.guardianId) query = query.eq("financial_guardian_id", filters.guardianId);

    const { data, error } = await query;
    if (error) return { items: [], schemaMissing: true };

    const chunk = data ?? [];
    allRows.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let items: ChargeListItem[] = allRows.map((row: any) => {
    const st = Array.isArray(row.students) ? row.students[0] : row.students;
    const g = Array.isArray(row.guardians) ? row.guardians[0] : row.guardians;
    const ct = Array.isArray(row.charge_types) ? row.charge_types[0] : row.charge_types;
    const en = Array.isArray(row.enrollments) ? row.enrollments[0] : row.enrollments;
    const mod = en ? (Array.isArray(en.modalities) ? en.modalities[0] : en.modalities) : null;

    return {
      ...row,
      student_name: st?.full_name ?? "—",
      guardian_name: g?.full_name ?? "—",
      guardian_whatsapp: g?.whatsapp ?? null,
      guardian_email: g?.email ?? null,
      charge_type_code: ct?.code ?? "other",
      charge_type_name: ct?.name ?? "—",
      modality_name: mod?.name ?? null,
      open_amount_cents: Math.max((row.final_amount_cents ?? 0) - (row.paid_amount_cents ?? 0), 0),
    };
  });

  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    items = items.filter(
      (c) =>
        c.charge_number.toLowerCase().includes(q) ||
        c.student_name.toLowerCase().includes(q) ||
        c.guardian_name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
    );
  }

  return { items };
}

export async function getBillingPaymentsList(
  schoolId: string
): Promise<{ items: BillingPaymentListItem[]; schemaMissing?: boolean }> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("billing_payments")
    .select(
      `*,
      guardians!inner(full_name, email),
      operator:users!billing_payments_operator_id_fkey(full_name),
      payment_allocations(
        allocated_cents,
        charge_id,
        charges!inner(charge_number, description, students!inner(full_name))
      ),
      billing_receipts(id, receipt_number, kind)`
    )
    .eq("school_id", schoolId)
    .order("paid_at", { ascending: false })
    .limit(500);

  if (error) return { items: [], schemaMissing: true };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items: BillingPaymentListItem[] = (data ?? []).map((row: any) => {
    const g = Array.isArray(row.guardians) ? row.guardians[0] : row.guardians;
    const op = Array.isArray(row.operator) ? row.operator[0] : row.operator;
    const receipts = Array.isArray(row.billing_receipts) ? row.billing_receipts : [];
    const paymentReceipt = receipts.find((r: { kind: string }) => r.kind === "payment") ?? receipts[0];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const allocations = (row.payment_allocations ?? []).map((al: any) => {
      const ch = Array.isArray(al.charges) ? al.charges[0] : al.charges;
      const st = ch ? (Array.isArray(ch.students) ? ch.students[0] : ch.students) : null;
      return {
        charge_id: al.charge_id as string,
        charge_number: (ch?.charge_number as string) ?? "—",
        student_name: (st?.full_name as string) ?? "—",
        description: (ch?.description as string) ?? "—",
        allocated_cents: Number(al.allocated_cents ?? 0),
      };
    });

    return {
      id: row.id,
      school_id: row.school_id,
      financial_guardian_id: row.financial_guardian_id,
      guardian_name: g?.full_name ?? "—",
      guardian_email: g?.email ?? null,
      method: row.method as BillingPaymentMethod,
      amount_cents: row.amount_cents,
      refunded_amount_cents: row.refunded_amount_cents ?? 0,
      status: row.status as BillingPaymentStatus,
      paid_at: row.paid_at,
      operator_name: op?.full_name ?? "Sistema",
      external_provider: row.external_provider ?? null,
      external_reference: row.external_reference ?? null,
      notes: row.notes ?? null,
      allocations,
      receipt_id: paymentReceipt?.id ?? null,
      receipt_number: paymentReceipt?.receipt_number ?? null,
    };
  });

  return { items };
}

export async function getBillingReceiptsList(
  schoolId: string,
  studentId?: string
): Promise<{ items: BillingReceiptListItem[]; schemaMissing?: boolean }> {
  const supabase = await createServerSupabaseClient();
  const [{ settings }, receiptQuery] = await Promise.all([
    getBillingSettings(schoolId),
    (async () => {
      let q = supabase
        .from("billing_receipts")
        .select("*")
        .eq("school_id", schoolId)
        .order("issued_at", { ascending: false })
        .limit(500);
      if (studentId) q = q.eq("student_id", studentId);
      return q;
    })(),
  ]);

  if (receiptQuery.error) return { items: [], schemaMissing: true };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items: BillingReceiptListItem[] = (receiptQuery.data ?? []).map((row: any) => ({
    ...row,
    snapshot: (row.snapshot ?? {}) as BillingReceiptSnapshot,
    receipt_footer: settings.receipt_footer,
  }));

  return { items };
}

export async function getBillingReceiptById(
  receiptId: string,
  schoolId: string
): Promise<BillingReceiptListItem | null> {
  const supabase = await createServerSupabaseClient();
  const [{ settings }, { data }] = await Promise.all([
    getBillingSettings(schoolId),
    supabase
      .from("billing_receipts")
      .select("*")
      .eq("id", receiptId)
      .eq("school_id", schoolId)
      .single(),
  ]);

  if (!data) return null;

  return {
    ...data,
    snapshot: (data.snapshot ?? {}) as BillingReceiptSnapshot,
    receipt_footer: settings.receipt_footer,
  } as BillingReceiptListItem;
}

export async function getSchoolFinancialDashboardData(
  schoolId: string,
  competenceMonth?: string
): Promise<{
  available: boolean;
  summary: SchoolFinancialSummary;
  charges: ChargeListItem[];
}> {
  const supabase = await createServerSupabaseClient();
  const chargesRes = await getChargesList(schoolId, {
    competenceMonth: competenceMonth || undefined,
  });

  if (chargesRes.schemaMissing) {
    return {
      available: false,
      summary: computeSchoolFinancialDashboard({
        activeStudents: [],
        charges: [],
        payments: [],
      }),
      charges: [],
    };
  }

  // Busca alunos ativos com matricula ativa e pagamentos do periodo
  const [{ data: activeEnrollments }, { data: rawPayments }] = await Promise.all([
    supabase
      .from("enrollments")
      .select("student_id, financial_guardian_id, students!inner(full_name), guardians!inner(full_name, whatsapp, email)")
      .eq("school_id", schoolId)
      .eq("status", "active"),
    supabase
      .from("billing_payments")
      .select("id, method, amount_cents, refunded_amount_cents, status, paid_at")
      .eq("school_id", schoolId),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const activeStudents: RawActiveStudentForDashboard[] = (activeEnrollments ?? []).map((e: any) => {
    const st = Array.isArray(e.students) ? e.students[0] : e.students;
    const g = Array.isArray(e.guardians) ? e.guardians[0] : e.guardians;
    return {
      student_id: e.student_id,
      student_name: st?.full_name ?? "—",
      guardian_id: e.financial_guardian_id,
      guardian_name: g?.full_name ?? "—",
      guardian_whatsapp: g?.whatsapp ?? null,
      guardian_email: g?.email ?? null,
    };
  });

  const rawCharges: RawChargeForDashboard[] = chargesRes.items.map((c) => ({
    id: c.id,
    student_id: c.student_id,
    student_name: c.student_name,
    financial_guardian_id: c.financial_guardian_id,
    guardian_name: c.guardian_name,
    guardian_whatsapp: c.guardian_whatsapp,
    guardian_email: c.guardian_email,
    charge_type_name: c.charge_type_name,
    modality_name: c.modality_name,
    competence_month: c.competence_month,
    due_date: c.due_date,
    final_amount_cents: c.final_amount_cents,
    paid_amount_cents: c.paid_amount_cents,
    status: c.status as ChargeStatus,
  }));

  const filteredPayments: RawBillingPaymentForDashboard[] = (rawPayments ?? [])
    .filter((p) => {
      if (!competenceMonth) return true;
      return toSaoPauloDateKey(p.paid_at).startsWith(competenceMonth);
    })
    .map((p) => ({
      id: p.id,
      method: p.method as BillingPaymentMethod,
      amount_cents: p.amount_cents,
      refunded_amount_cents: p.refunded_amount_cents ?? 0,
      status: p.status as BillingPaymentStatus,
      paid_at: p.paid_at,
    }));

  const summary = computeSchoolFinancialDashboard({
    activeStudents,
    charges: rawCharges,
    payments: filteredPayments,
    referenceDate: toSaoPauloDateKey(new Date()),
  });

  return {
    available: true,
    summary,
    charges: chargesRes.items,
  };
}
