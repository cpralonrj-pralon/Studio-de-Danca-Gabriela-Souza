import { toSaoPauloDateKey } from "@/lib/formatters";
import type {
  BillingPaymentMethod,
  BillingPaymentStatus,
  ChargeStatus,
  SchoolFinancialSummary,
  StudentFinancialPersonSummary,
} from "@/types/financial";

export const CHARGE_STATUS_LABELS: Record<ChargeStatus, string> = {
  upcoming: "A vencer",
  pending: "Pendente",
  partially_paid: "Parcialmente paga",
  paid: "Paga",
  overdue: "Em atraso",
  cancelled: "Cancelada",
  disputed: "Em contestação",
};

export const BILLING_PAYMENT_METHOD_LABELS: Record<BillingPaymentMethod, string> = {
  pix: "PIX",
  credit_card: "Cartão de crédito",
  debit_card: "Cartão de débito",
  cash: "Dinheiro",
  bank_transfer: "Transferência",
  other: "Outro",
};

export const BILLING_PAYMENT_STATUS_LABELS: Record<BillingPaymentStatus, string> = {
  confirmed: "Confirmado",
  pending: "Pendente",
  partially_refunded: "Parcialmente estornado",
  refunded: "Estornado",
  cancelled: "Cancelado",
};

function diffDaysIso(startDateStr: string, endDateStr: string): number {
  const [sy, sm, sd] = startDateStr.split("-").map(Number);
  const [ey, em, ed] = endDateStr.split("-").map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.floor((endUtc - startUtc) / (24 * 60 * 60 * 1000));
}

/**
 * Calcula multa e juros pro-rata diários em centavos inteiros (sem ponto flutuante).
 * Multa: aplicada uma única vez sobre o principal em aberto após dias de carência.
 * Juros: pro-rata diário (monthlyInterestPercent / 30 * daysOverdue) sobre o principal em aberto.
 */
export function calculateLateChargesCents(params: {
  openPrincipalCents: number;
  dueDate: string;
  referenceDate: string;
  lateFeePercent: number;
  monthlyInterestPercent: number;
  graceDays?: number;
}): {
  daysOverdue: number;
  fineCents: number;
  interestCents: number;
  totalDueCents: number;
} {
  const principal = Math.max(0, Math.round(params.openPrincipalCents));
  const daysOverdue = Math.max(0, diffDaysIso(params.dueDate, params.referenceDate));
  const grace = Math.max(0, Math.round(params.graceDays ?? 0));

  if (principal === 0 || daysOverdue <= grace) {
    return { daysOverdue, fineCents: 0, interestCents: 0, totalDueCents: principal };
  }

  const feeBps = Math.round(Math.max(0, params.lateFeePercent) * 100);
  const fineCents = Math.round((principal * feeBps) / 10000);

  const interestBps = Math.round(Math.max(0, params.monthlyInterestPercent) * 100);
  const interestCents = Math.round((principal * interestBps * daysOverdue) / 300000);

  return {
    daysOverdue,
    fineCents,
    interestCents,
    totalDueCents: principal + fineCents + interestCents,
  };
}

/**
 * Calcula desconto por pontualidade em centavos inteiros quando pago com antecedência.
 */
export function calculatePunctualityDiscountCents(params: {
  baseCents: number;
  dueDate: string;
  paymentDate: string;
  punctualityDiscountPercent: number;
  punctualityDaysBefore?: number;
}): number {
  const base = Math.max(0, Math.round(params.baseCents));
  if (base === 0 || params.punctualityDiscountPercent <= 0) return 0;

  const daysBefore = diffDaysIso(params.paymentDate, params.dueDate);
  if (daysBefore < Math.max(0, params.punctualityDaysBefore ?? 0)) return 0;

  const bps = Math.round(Math.min(Math.max(params.punctualityDiscountPercent, 0), 100) * 100);
  return Math.round((base * bps) / 10000);
}

/**
 * Calcula o valor final de mensalidade aplicando:
 * bolsa (%) -> desconto (%) -> desconto de irmãos (%) -> desconto fixo (centavos).
 */
export function calculateMonthlyTuitionCents(params: {
  baseCents: number;
  scholarshipPercent?: number;
  discountPercent?: number;
  siblingDiscountPercent?: number;
  fixedDiscountCents?: number;
}): { finalCents: number; totalDiscountCents: number } {
  const base = Math.max(0, Math.round(params.baseCents));
  const sch = Math.min(Math.max(params.scholarshipPercent ?? 0, 0), 100);
  if (sch >= 100 || base === 0) {
    return { finalCents: 0, totalDiscountCents: base };
  }

  const schBps = Math.round(sch * 100);
  const afterSch = Math.round((base * (10000 - schBps)) / 10000);

  const discBps = Math.round(Math.min(Math.max(params.discountPercent ?? 0, 0), 100) * 100);
  const afterDisc = Math.round((afterSch * (10000 - discBps)) / 10000);

  const sibBps = Math.round(Math.min(Math.max(params.siblingDiscountPercent ?? 0, 0), 100) * 100);
  const afterSib = Math.round((afterDisc * (10000 - sibBps)) / 10000);

  const fixed = Math.max(0, Math.round(params.fixedDiscountCents ?? 0));
  const finalCents = Math.max(afterSib - fixed, 0);

  return {
    finalCents,
    totalDiscountCents: Math.max(base - finalCents, 0),
  };
}

export interface RawChargeForDashboard {
  id: string;
  student_id: string;
  student_name: string;
  financial_guardian_id: string;
  guardian_name: string;
  guardian_whatsapp: string | null;
  guardian_email: string | null;
  charge_type_name: string;
  modality_name: string | null;
  competence_month: string | null;
  due_date: string;
  final_amount_cents: number;
  paid_amount_cents: number;
  status: ChargeStatus;
}

export interface RawBillingPaymentForDashboard {
  id: string;
  method: BillingPaymentMethod;
  amount_cents: number;
  refunded_amount_cents: number;
  status: BillingPaymentStatus;
  paid_at: string;
}

export interface RawActiveStudentForDashboard {
  student_id: string;
  student_name: string;
  guardian_id: string;
  guardian_name: string;
  guardian_whatsapp: string | null;
  guardian_email: string | null;
}

/**
 * Motor oficial de indicadores financeiros escolares e contagem de alunos (Seções 6.5 e 6.6):
 * - Aluno ativo: possui matrícula ativa na data consultada.
 * - Aluno inadimplente: possui >= 1 cobrança vencida com saldo em aberto.
 * - Aluno pendente: não inadimplente, possui >= 1 cobrança emitida não vencida com saldo em aberto.
 * - Aluno pagante: possui cobranças exigíveis no período totalmente quitadas (0 vencidas, 0 em aberto).
 * Cada aluno é contado NO MÁXIMO UMA VEZ em cada indicador de pessoas.
 * Contagem de cobranças é mantida estritamente separada da contagem de alunos.
 */
export function computeSchoolFinancialDashboard(params: {
  activeStudents: RawActiveStudentForDashboard[];
  charges: RawChargeForDashboard[];
  payments: RawBillingPaymentForDashboard[];
  referenceDate?: string;
}): SchoolFinancialSummary {
  const refDate = params.referenceDate ?? toSaoPauloDateKey(new Date());

  let total_generated_cents = 0;
  let total_receivable_cents = 0;
  let total_received_cents = 0;
  let total_pending_cents = 0;
  let total_overdue_cents = 0;
  let total_refunded_cents = 0;

  let generated_charges_count = 0;
  let paid_charges_count = 0;
  let pending_charges_count = 0;
  let overdue_charges_count = 0;

  const peopleMap = new Map<string, StudentFinancialPersonSummary>();
  const activeStudentIds = new Set<string>();

  for (const st of params.activeStudents) {
    activeStudentIds.add(st.student_id);
    if (!peopleMap.has(st.student_id)) {
      peopleMap.set(st.student_id, {
        student_id: st.student_id,
        student_name: st.student_name,
        guardian_id: st.guardian_id,
        guardian_name: st.guardian_name,
        guardian_whatsapp: st.guardian_whatsapp,
        guardian_email: st.guardian_email,
        overdue_charges_count: 0,
        overdue_amount_cents: 0,
        pending_charges_count: 0,
        pending_amount_cents: 0,
        paid_charges_count: 0,
        paid_amount_cents: 0,
        oldest_overdue_date: null,
      });
    }
  }

  const competenceMap = new Map<
    string,
    { expected_cents: number; received_cents: number; overdue_cents: number }
  >();
  const modalityMap = new Map<string, { expected_cents: number; received_cents: number }>();
  const typeMap = new Map<string, { count: number; expected_cents: number; received_cents: number }>();

  for (const c of params.charges) {
    if (c.status === "cancelled") continue;

    generated_charges_count += 1;
    total_generated_cents += c.final_amount_cents;

    const openCents = Math.max(c.final_amount_cents - c.paid_amount_cents, 0);
    const isEffectivelyOverdue =
      openCents > 0 && (c.status === "overdue" || c.due_date < refDate);
    const isEffectivelyPaid = openCents === 0 || c.status === "paid";

    if (isEffectivelyPaid) {
      paid_charges_count += 1;
    } else if (isEffectivelyOverdue) {
      overdue_charges_count += 1;
      total_overdue_cents += openCents;
      total_receivable_cents += openCents;
    } else {
      pending_charges_count += 1;
      total_pending_cents += openCents;
      total_receivable_cents += openCents;
    }

    // Agregacao por aluno unico
    const person = peopleMap.get(c.student_id) ?? {
      student_id: c.student_id,
      student_name: c.student_name,
      guardian_id: c.financial_guardian_id,
      guardian_name: c.guardian_name,
      guardian_whatsapp: c.guardian_whatsapp,
      guardian_email: c.guardian_email,
      overdue_charges_count: 0,
      overdue_amount_cents: 0,
      pending_charges_count: 0,
      pending_amount_cents: 0,
      paid_charges_count: 0,
      paid_amount_cents: 0,
      oldest_overdue_date: null,
    };

    if (isEffectivelyPaid) {
      person.paid_charges_count += 1;
      person.paid_amount_cents += c.paid_amount_cents;
    } else if (isEffectivelyOverdue) {
      person.overdue_charges_count += 1;
      person.overdue_amount_cents += openCents;
      if (!person.oldest_overdue_date || c.due_date < person.oldest_overdue_date) {
        person.oldest_overdue_date = c.due_date;
      }
      if (c.paid_amount_cents > 0) {
        person.paid_amount_cents += c.paid_amount_cents;
      }
    } else {
      person.pending_charges_count += 1;
      person.pending_amount_cents += openCents;
      if (c.paid_amount_cents > 0) {
        person.paid_amount_cents += c.paid_amount_cents;
      }
    }
    peopleMap.set(c.student_id, person);

    // Por competencia
    const compKey = c.competence_month ?? c.due_date.slice(0, 7);
    const comp = competenceMap.get(compKey) ?? {
      expected_cents: 0,
      received_cents: 0,
      overdue_cents: 0,
    };
    comp.expected_cents += c.final_amount_cents;
    comp.received_cents += c.paid_amount_cents;
    if (isEffectivelyOverdue) comp.overdue_cents += openCents;
    competenceMap.set(compKey, comp);

    // Por modalidade
    const modKey = c.modality_name ?? "Avulso / Geral";
    const mod = modalityMap.get(modKey) ?? { expected_cents: 0, received_cents: 0 };
    mod.expected_cents += c.final_amount_cents;
    mod.received_cents += c.paid_amount_cents;
    modalityMap.set(modKey, mod);

    // Por tipo de cobranca
    const tp = typeMap.get(c.charge_type_name) ?? {
      count: 0,
      expected_cents: 0,
      received_cents: 0,
    };
    tp.count += 1;
    tp.expected_cents += c.final_amount_cents;
    tp.received_cents += c.paid_amount_cents;
    typeMap.set(c.charge_type_name, tp);
  }

  // Pagamentos líquidos recebidos (separado de bilheteria!)
  const methodMap = new Map<BillingPaymentMethod, { count: number; amount_cents: number }>();
  for (const p of params.payments) {
    if (p.status === "cancelled" || p.status === "pending") continue;
    total_refunded_cents += p.refunded_amount_cents;
    const netReceived = Math.max(p.amount_cents - p.refunded_amount_cents, 0);
    total_received_cents += netReceived;

    if (netReceived > 0) {
      const m = methodMap.get(p.method) ?? { count: 0, amount_cents: 0 };
      m.count += 1;
      m.amount_cents += netReceived;
      methodMap.set(p.method, m);
    }
  }

  const active_students_list: StudentFinancialPersonSummary[] = [];
  const paying_students_list: StudentFinancialPersonSummary[] = [];
  const delinquent_students_list: StudentFinancialPersonSummary[] = [];
  const pending_students_list: StudentFinancialPersonSummary[] = [];

  for (const person of peopleMap.values()) {
    if (activeStudentIds.has(person.student_id)) {
      active_students_list.push(person);
    }

    if (person.overdue_charges_count > 0) {
      delinquent_students_list.push(person);
    } else if (person.pending_charges_count > 0) {
      pending_students_list.push(person);
    } else if (person.paid_charges_count > 0) {
      paying_students_list.push(person);
    }
  }

  active_students_list.sort((a, b) => a.student_name.localeCompare(b.student_name, "pt-BR"));
  paying_students_list.sort((a, b) => a.student_name.localeCompare(b.student_name, "pt-BR"));
  delinquent_students_list.sort((a, b) => b.overdue_amount_cents - a.overdue_amount_cents);
  pending_students_list.sort((a, b) => b.pending_amount_cents - a.pending_amount_cents);

  const studentsWithBillingBase =
    paying_students_list.length + delinquent_students_list.length + pending_students_list.length;
  const delinquencyDenom = Math.max(active_students_list.length, studentsWithBillingBase);
  const delinquency_rate_percent =
    delinquencyDenom > 0
      ? Number(((delinquent_students_list.length / delinquencyDenom) * 100).toFixed(1))
      : 0;

  return {
    total_generated_cents,
    total_receivable_cents,
    total_received_cents,
    total_pending_cents,
    total_overdue_cents,
    total_refunded_cents,
    generated_charges_count,
    paid_charges_count,
    pending_charges_count,
    overdue_charges_count,
    active_students_count: active_students_list.length,
    paying_students_count: paying_students_list.length,
    delinquent_students_count: delinquent_students_list.length,
    pending_students_count: pending_students_list.length,
    delinquency_rate_percent,
    active_students_list,
    paying_students_list,
    delinquent_students_list,
    pending_students_list,
    by_payment_method: Array.from(methodMap.entries())
      .map(([method, v]) => ({ method, ...v }))
      .sort((a, b) => b.amount_cents - a.amount_cents),
    by_competence: Array.from(competenceMap.entries())
      .map(([competence, v]) => ({
        competence,
        ...v,
        delinquency_rate_percent:
          v.expected_cents > 0
            ? Number(((v.overdue_cents / v.expected_cents) * 100).toFixed(1))
            : 0,
      }))
      .sort((a, b) => a.competence.localeCompare(b.competence)),
    by_modality: Array.from(modalityMap.entries())
      .map(([modality_name, v]) => ({ modality_name, ...v }))
      .sort((a, b) => b.received_cents - a.received_cents),
    by_charge_type: Array.from(typeMap.entries())
      .map(([type_name, v]) => ({ type_name, ...v }))
      .sort((a, b) => b.expected_cents - a.expected_cents),
  };
}
