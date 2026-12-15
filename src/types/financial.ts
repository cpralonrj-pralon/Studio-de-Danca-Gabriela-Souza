export type ChargeStatus =
  | "upcoming"
  | "pending"
  | "partially_paid"
  | "paid"
  | "overdue"
  | "cancelled"
  | "disputed";

export type BillingPaymentMethod =
  | "pix"
  | "credit_card"
  | "debit_card"
  | "cash"
  | "bank_transfer"
  | "other";

export type BillingPaymentStatus =
  | "confirmed"
  | "pending"
  | "partially_refunded"
  | "refunded"
  | "cancelled";

export type ReceiptKind = "payment" | "refund";

export interface ChargeTypeRecord {
  id: string;
  school_id: string;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  is_active: boolean;
  display_order: number;
}

export interface BillingSettingsRecord {
  school_id: string;
  late_fee_percent: number;
  monthly_interest_percent: number;
  punctuality_discount_percent: number;
  punctuality_days_before: number;
  sibling_discount_percent: number;
  default_due_day: number;
  grace_days: number;
  auto_generate_enrollment_fee: boolean;
  receipt_footer: string | null;
}

export interface BillingGenerationRunRecord {
  id: string;
  school_id: string;
  competence_month: string;
  triggered_by: string | null;
  trigger_source: "manual" | "cron";
  total_active_enrollments: number;
  created_count: number;
  skipped_existing_count: number;
  zero_value_count: number;
  status: "completed" | "failed";
  created_at: string;
}

export interface ChargeRecord {
  id: string;
  school_id: string;
  charge_number: string;
  student_id: string;
  financial_guardian_id: string;
  enrollment_id: string | null;
  charge_type_id: string;
  generation_run_id: string | null;
  description: string;
  competence_month: string | null;
  installment_label: string | null;
  original_amount_cents: number;
  discount_cents: number;
  fine_cents: number;
  interest_cents: number;
  final_amount_cents: number;
  paid_amount_cents: number;
  issued_at: string;
  due_date: string;
  paid_at: string | null;
  status: ChargeStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChargeListItem extends ChargeRecord {
  student_name: string;
  guardian_name: string;
  guardian_whatsapp: string | null;
  guardian_email: string | null;
  charge_type_code: string;
  charge_type_name: string;
  modality_name: string | null;
  open_amount_cents: number;
}

export interface BillingPaymentListItem {
  id: string;
  school_id: string;
  financial_guardian_id: string;
  guardian_name: string;
  guardian_email: string | null;
  method: BillingPaymentMethod;
  amount_cents: number;
  refunded_amount_cents: number;
  status: BillingPaymentStatus;
  paid_at: string;
  operator_name: string;
  external_provider: string | null;
  external_reference: string | null;
  notes: string | null;
  allocations: Array<{
    charge_id: string;
    charge_number: string;
    student_name: string;
    description: string;
    allocated_cents: number;
  }>;
  receipt_id: string | null;
  receipt_number: string | null;
}

export interface BillingReceiptSnapshotItem {
  charge_id: string;
  charge_number: string;
  student_name: string;
  type_name: string;
  description: string;
  competence_month: string | null;
  allocated_cents: number;
  charge_final_cents: number;
  charge_status_after: string;
}

export interface BillingReceiptSnapshot {
  school_name: string;
  school_document?: string | null;
  school_phone?: string | null;
  school_email?: string | null;
  guardian_name: string;
  guardian_cpf?: string | null;
  guardian_email?: string | null;
  method: BillingPaymentMethod;
  paid_at: string;
  notes?: string | null;
  items: BillingReceiptSnapshotItem[];
  refund_reason?: string;
  original_receipt_number?: string;
  refunded_at?: string;
}

export interface BillingReceiptListItem {
  id: string;
  school_id: string;
  receipt_number: string;
  kind: ReceiptKind;
  billing_payment_id: string;
  billing_refund_id: string | null;
  original_receipt_id: string | null;
  student_id: string | null;
  financial_guardian_id: string;
  amount_cents: number;
  payment_method: BillingPaymentMethod;
  snapshot: BillingReceiptSnapshot;
  issued_at: string;
  receipt_footer: string | null;
}

export interface StudentFinancialPersonSummary {
  student_id: string;
  student_name: string;
  guardian_id: string;
  guardian_name: string;
  guardian_whatsapp: string | null;
  guardian_email: string | null;
  overdue_charges_count: number;
  overdue_amount_cents: number;
  pending_charges_count: number;
  pending_amount_cents: number;
  paid_charges_count: number;
  paid_amount_cents: number;
  oldest_overdue_date: string | null;
}

export interface SchoolFinancialSummary {
  // Valores (centavos)
  total_generated_cents: number;
  total_receivable_cents: number;
  total_received_cents: number;
  total_pending_cents: number;
  total_overdue_cents: number;
  total_refunded_cents: number;
  // Contagem de COBRANCAS (separada da contagem de ALUNOS!)
  generated_charges_count: number;
  paid_charges_count: number;
  pending_charges_count: number;
  overdue_charges_count: number;
  // Contagem de ALUNOS UNICOS (cada aluno contado no maximo 1 vez por indicador)
  active_students_count: number;
  paying_students_count: number;
  delinquent_students_count: number;
  pending_students_count: number;
  delinquency_rate_percent: number;
  // Listas para detalhamento ao clicar nos indicadores
  active_students_list: StudentFinancialPersonSummary[];
  paying_students_list: StudentFinancialPersonSummary[];
  delinquent_students_list: StudentFinancialPersonSummary[];
  pending_students_list: StudentFinancialPersonSummary[];
  // Quebras e graficos
  by_payment_method: Array<{
    method: BillingPaymentMethod;
    count: number;
    amount_cents: number;
  }>;
  by_competence: Array<{
    competence: string;
    expected_cents: number;
    received_cents: number;
    overdue_cents: number;
    delinquency_rate_percent: number;
  }>;
  by_modality: Array<{
    modality_name: string;
    expected_cents: number;
    received_cents: number;
  }>;
  by_charge_type: Array<{
    type_name: string;
    count: number;
    expected_cents: number;
    received_cents: number;
  }>;
}
