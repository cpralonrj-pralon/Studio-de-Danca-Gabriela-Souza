-- ============================================================================
-- BalletTicket V2.0 — Migration 0008: Modulo Financeiro Escolar e Mensalidades
-- Isolado da Bilheteria (preserva public.payments para sales sem conflitos).
-- Calculos em centavos inteiros, geracao mensal idempotente, baixas parciais
-- e multiplas, estornos sem apagar recibos originais e RLS rigoroso.
-- ============================================================================

-- 1. Enums do modulo financeiro escolar
DO $$ BEGIN
  CREATE TYPE public.charge_status AS ENUM (
    'upcoming',
    'pending',
    'partially_paid',
    'paid',
    'overdue',
    'cancelled',
    'disputed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.billing_payment_method AS ENUM (
    'pix',
    'credit_card',
    'debit_card',
    'cash',
    'bank_transfer',
    'other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.billing_payment_status AS ENUM (
    'confirmed',
    'pending',
    'partially_refunded',
    'refunded',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.receipt_kind AS ENUM ('payment', 'refund');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Sequencias legiveis
CREATE SEQUENCE IF NOT EXISTS public.charge_number_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.billing_receipt_seq START WITH 1 INCREMENT BY 1;

-- 2. charge_types (4 tipos iniciais + extensivel pela escola)
CREATE TABLE IF NOT EXISTS public.charge_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_charge_types_school_code UNIQUE (school_id, code)
);

-- Seed idempotente dos 4 tipos iniciais para todas as escolas existentes
INSERT INTO public.charge_types (school_id, code, name, description, is_system, display_order)
SELECT s.id, t.code, t.name, t.description, TRUE, t.display_order
FROM public.schools s
CROSS JOIN (
  VALUES
    ('enrollment', 'Matrícula', 'Taxa de matrícula ou renovação contratual', 1),
    ('tuition', 'Mensalidade', 'Mensalidade recorrente das turmas/modalidades', 2),
    ('event', 'Eventos', 'Taxas de apresentações, festivais e eventos escolares', 3),
    ('costume', 'Figurinos', 'Cobranças de figurinos, uniformes e acessórios', 4)
) AS t(code, name, description, display_order)
ON CONFLICT (school_id, code) DO NOTHING;

-- 3. billing_settings (regras financeiras configuraveis por escola)
CREATE TABLE IF NOT EXISTS public.billing_settings (
  school_id UUID PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  late_fee_percent NUMERIC(5, 2) NOT NULL DEFAULT 2.00 CHECK (late_fee_percent >= 0 AND late_fee_percent <= 20),
  monthly_interest_percent NUMERIC(5, 2) NOT NULL DEFAULT 1.00 CHECK (monthly_interest_percent >= 0 AND monthly_interest_percent <= 15),
  punctuality_discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (punctuality_discount_percent >= 0 AND punctuality_discount_percent <= 50),
  punctuality_days_before SMALLINT NOT NULL DEFAULT 0 CHECK (punctuality_days_before >= 0 AND punctuality_days_before <= 20),
  sibling_discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (sibling_discount_percent >= 0 AND sibling_discount_percent <= 50),
  default_due_day SMALLINT NOT NULL DEFAULT 10 CHECK (default_due_day BETWEEN 1 AND 28),
  grace_days SMALLINT NOT NULL DEFAULT 0 CHECK (grace_days >= 0 AND grace_days <= 15),
  auto_generate_enrollment_fee BOOLEAN NOT NULL DEFAULT TRUE,
  receipt_footer TEXT DEFAULT 'Recibo válido como comprovante de quitação financeira escolar.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.billing_settings (school_id)
SELECT id FROM public.schools
ON CONFLICT (school_id) DO NOTHING;

-- 4. discount_rules
CREATE TABLE IF NOT EXISTS public.discount_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  rule_kind TEXT NOT NULL CHECK (rule_kind IN ('fixed', 'percent', 'sibling', 'punctuality')),
  value_cents INTEGER NOT NULL DEFAULT 0 CHECK (value_cents >= 0),
  value_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (value_percent >= 0 AND value_percent <= 100),
  min_siblings SMALLINT NOT NULL DEFAULT 2 CHECK (min_siblings >= 2),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. scholarships (bolsas parciais e integrais vinculadas ao aluno/matricula)
CREATE TABLE IF NOT EXISTS public.scholarships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  enrollment_id UUID REFERENCES public.enrollments(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  scholarship_type TEXT NOT NULL CHECK (scholarship_type IN ('partial', 'full')),
  percent NUMERIC(5, 2) NOT NULL CHECK (percent > 0 AND percent <= 100),
  valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_until DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. billing_generation_runs (logs de execucao da geracao automatica de mensalidades)
CREATE TABLE IF NOT EXISTS public.billing_generation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  competence_month TEXT NOT NULL CHECK (competence_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  triggered_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  trigger_source TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_source IN ('manual', 'cron')),
  total_active_enrollments INTEGER NOT NULL DEFAULT 0,
  created_count INTEGER NOT NULL DEFAULT 0,
  skipped_existing_count INTEGER NOT NULL DEFAULT 0,
  zero_value_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'failed')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. charges (cobrancas escolares)
CREATE TABLE IF NOT EXISTS public.charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  charge_number TEXT NOT NULL UNIQUE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  financial_guardian_id UUID NOT NULL REFERENCES public.guardians(id) ON DELETE RESTRICT,
  enrollment_id UUID REFERENCES public.enrollments(id) ON DELETE SET NULL,
  charge_type_id UUID NOT NULL REFERENCES public.charge_types(id) ON DELETE RESTRICT,
  generation_run_id UUID REFERENCES public.billing_generation_runs(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  competence_month TEXT CHECK (competence_month IS NULL OR competence_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  installment_label TEXT,
  original_amount_cents INTEGER NOT NULL CHECK (original_amount_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  fine_cents INTEGER NOT NULL DEFAULT 0 CHECK (fine_cents >= 0),
  interest_cents INTEGER NOT NULL DEFAULT 0 CHECK (interest_cents >= 0),
  final_amount_cents INTEGER NOT NULL CHECK (final_amount_cents >= 0),
  paid_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount_cents >= 0),
  issued_at DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,
  paid_at TIMESTAMPTZ,
  status public.charge_status NOT NULL DEFAULT 'upcoming',
  notes TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- GARANTIA DE IDEMPOTENCIA: uma matricula nunca gera duas mensalidades na mesma competencia
CREATE UNIQUE INDEX IF NOT EXISTS uq_charges_idempotent_monthly
  ON public.charges (enrollment_id, charge_type_id, competence_month)
  WHERE enrollment_id IS NOT NULL
    AND competence_month IS NOT NULL
    AND installment_label IS NULL
    AND status <> 'cancelled';

-- 8. charge_items (detalhamento de itens da cobranca)
CREATE TABLE IF NOT EXISTS public.charge_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  charge_id UUID NOT NULL REFERENCES public.charges(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  unit_amount_cents INTEGER NOT NULL CHECK (unit_amount_cents >= 0),
  total_amount_cents INTEGER NOT NULL CHECK (total_amount_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. billing_payments (pagamentos escolares — isolados de public.payments da Bilheteria)
CREATE TABLE IF NOT EXISTS public.billing_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  financial_guardian_id UUID NOT NULL REFERENCES public.guardians(id) ON DELETE RESTRICT,
  method public.billing_payment_method NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  refunded_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (refunded_amount_cents >= 0 AND refunded_amount_cents <= amount_cents),
  status public.billing_payment_status NOT NULL DEFAULT 'confirmed',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  operator_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  external_provider TEXT,
  external_reference TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. payment_allocations (suporta pagamento parcial e quitacao de varias cobrancas em 1 transacao)
CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  billing_payment_id UUID NOT NULL REFERENCES public.billing_payments(id) ON DELETE RESTRICT,
  charge_id UUID NOT NULL REFERENCES public.charges(id) ON DELETE RESTRICT,
  allocated_cents INTEGER NOT NULL CHECK (allocated_cents > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. billing_refunds (estornos auditaveis, sem excluir pagamentos nem recibos)
CREATE TABLE IF NOT EXISTS public.billing_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  billing_payment_id UUID NOT NULL REFERENCES public.billing_payments(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  operator_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  refunded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  external_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. billing_receipts (recibos imutaveis de pagamento e documentos de estorno vinculados)
CREATE TABLE IF NOT EXISTS public.billing_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  receipt_number TEXT NOT NULL UNIQUE,
  kind public.receipt_kind NOT NULL DEFAULT 'payment',
  billing_payment_id UUID NOT NULL REFERENCES public.billing_payments(id) ON DELETE RESTRICT,
  billing_refund_id UUID REFERENCES public.billing_refunds(id) ON DELETE RESTRICT,
  original_receipt_id UUID REFERENCES public.billing_receipts(id) ON DELETE RESTRICT,
  student_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
  financial_guardian_id UUID NOT NULL REFERENCES public.guardians(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  payment_method public.billing_payment_method NOT NULL,
  snapshot JSONB NOT NULL,
  storage_path TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. billing_receipt_deliveries (historico de envios por e-mail / WhatsApp)
CREATE TABLE IF NOT EXISTS public.billing_receipt_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  receipt_id UUID NOT NULL REFERENCES public.billing_receipts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  recipient TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  provider TEXT,
  error_message TEXT,
  sent_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indices de performance
CREATE INDEX IF NOT EXISTS idx_charge_types_school ON public.charge_types (school_id, display_order);
CREATE INDEX IF NOT EXISTS idx_scholarships_student_active ON public.scholarships (student_id, is_active);
CREATE INDEX IF NOT EXISTS idx_generation_runs_school_month ON public.billing_generation_runs (school_id, competence_month DESC);
CREATE INDEX IF NOT EXISTS idx_charges_school_status_due ON public.charges (school_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_charges_school_competence ON public.charges (school_id, competence_month);
CREATE INDEX IF NOT EXISTS idx_charges_student ON public.charges (student_id, due_date DESC);
CREATE INDEX IF NOT EXISTS idx_charges_guardian ON public.charges (financial_guardian_id, due_date DESC);
CREATE INDEX IF NOT EXISTS idx_charge_items_charge ON public.charge_items (charge_id);
CREATE INDEX IF NOT EXISTS idx_billing_payments_school_paid ON public.billing_payments (school_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_billing_payments_guardian ON public.billing_payments (financial_guardian_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment ON public.payment_allocations (billing_payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_charge ON public.payment_allocations (charge_id);
CREATE INDEX IF NOT EXISTS idx_billing_refunds_payment ON public.billing_refunds (billing_payment_id);
CREATE INDEX IF NOT EXISTS idx_billing_receipts_school_issued ON public.billing_receipts (school_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_billing_receipts_guardian ON public.billing_receipts (financial_guardian_id);
CREATE INDEX IF NOT EXISTS idx_billing_receipt_deliveries_receipt ON public.billing_receipt_deliveries (receipt_id, sent_at DESC);

-- Triggers updated_at
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'charge_types', 'billing_settings', 'discount_rules', 'scholarships', 'charges', 'billing_payments'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 14. RLS em todas as 12 tabelas financeiras
ALTER TABLE public.charge_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discount_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scholarships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_generation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.charge_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_receipt_deliveries ENABLE ROW LEVEL SECURITY;

-- charge_types
DROP POLICY IF EXISTS "charge_types_select_school" ON public.charge_types;
CREATE POLICY "charge_types_select_school" ON public.charge_types
  FOR SELECT USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "charge_types_manage_finance" ON public.charge_types;
CREATE POLICY "charge_types_manage_finance" ON public.charge_types
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin_or_finance())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

-- billing_settings
DROP POLICY IF EXISTS "billing_settings_select_finance" ON public.billing_settings;
CREATE POLICY "billing_settings_select_finance" ON public.billing_settings
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_staff());

DROP POLICY IF EXISTS "billing_settings_manage_finance" ON public.billing_settings;
CREATE POLICY "billing_settings_manage_finance" ON public.billing_settings
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin_or_finance())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

-- discount_rules & scholarships
DROP POLICY IF EXISTS "discount_rules_select_staff" ON public.discount_rules;
CREATE POLICY "discount_rules_select_staff" ON public.discount_rules
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_staff());

DROP POLICY IF EXISTS "discount_rules_manage_finance" ON public.discount_rules;
CREATE POLICY "discount_rules_manage_finance" ON public.discount_rules
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin_or_finance())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

DROP POLICY IF EXISTS "scholarships_select_staff" ON public.scholarships;
CREATE POLICY "scholarships_select_staff" ON public.scholarships
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_staff());

DROP POLICY IF EXISTS "scholarships_manage_finance" ON public.scholarships;
CREATE POLICY "scholarships_manage_finance" ON public.scholarships
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin_or_finance())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

-- billing_generation_runs
DROP POLICY IF EXISTS "generation_runs_select_finance" ON public.billing_generation_runs;
CREATE POLICY "generation_runs_select_finance" ON public.billing_generation_runs
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

-- charges (admin/finance/secretary + guardian somente seus proprios alunos)
DROP POLICY IF EXISTS "charges_select_authorized" ON public.charges;
CREATE POLICY "charges_select_authorized" ON public.charges
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary')
      OR public.is_guardian_of_student(student_id)
      OR EXISTS (
        SELECT 1 FROM public.guardians g
        WHERE g.id = charges.financial_guardian_id AND g.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "charges_manage_finance" ON public.charges;
CREATE POLICY "charges_manage_finance" ON public.charges
  FOR INSERT WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

DROP POLICY IF EXISTS "charges_update_finance" ON public.charges;
CREATE POLICY "charges_update_finance" ON public.charges
  FOR UPDATE USING (school_id = public.current_user_school_id() AND public.is_admin_or_finance())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

-- charge_items
DROP POLICY IF EXISTS "charge_items_select_authorized" ON public.charge_items;
CREATE POLICY "charge_items_select_authorized" ON public.charge_items
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND EXISTS (SELECT 1 FROM public.charges c WHERE c.id = charge_items.charge_id)
  );

DROP POLICY IF EXISTS "charge_items_insert_finance" ON public.charge_items;
CREATE POLICY "charge_items_insert_finance" ON public.charge_items
  FOR INSERT WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

-- billing_payments (NUNCA deletar pagamentos; mutacoes via RPC)
DROP POLICY IF EXISTS "billing_payments_select_authorized" ON public.billing_payments;
CREATE POLICY "billing_payments_select_authorized" ON public.billing_payments
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.is_admin_or_finance()
      OR EXISTS (
        SELECT 1 FROM public.guardians g
        WHERE g.id = billing_payments.financial_guardian_id AND g.user_id = auth.uid()
      )
    )
  );

-- payment_allocations
DROP POLICY IF EXISTS "payment_allocations_select_authorized" ON public.payment_allocations;
CREATE POLICY "payment_allocations_select_authorized" ON public.payment_allocations
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND EXISTS (SELECT 1 FROM public.billing_payments bp WHERE bp.id = payment_allocations.billing_payment_id)
  );

-- billing_refunds
DROP POLICY IF EXISTS "billing_refunds_select_authorized" ON public.billing_refunds;
CREATE POLICY "billing_refunds_select_authorized" ON public.billing_refunds
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND EXISTS (SELECT 1 FROM public.billing_payments bp WHERE bp.id = billing_refunds.billing_payment_id)
  );

-- billing_receipts (imutaveis — nunca deletar)
DROP POLICY IF EXISTS "billing_receipts_select_authorized" ON public.billing_receipts;
CREATE POLICY "billing_receipts_select_authorized" ON public.billing_receipts
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary')
      OR (student_id IS NOT NULL AND public.is_guardian_of_student(student_id))
      OR EXISTS (
        SELECT 1 FROM public.guardians g
        WHERE g.id = billing_receipts.financial_guardian_id AND g.user_id = auth.uid()
      )
    )
  );

-- billing_receipt_deliveries
DROP POLICY IF EXISTS "billing_receipt_deliveries_select_finance" ON public.billing_receipt_deliveries;
CREATE POLICY "billing_receipt_deliveries_select_finance" ON public.billing_receipt_deliveries
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

DROP POLICY IF EXISTS "billing_receipt_deliveries_insert_finance" ON public.billing_receipt_deliveries;
CREATE POLICY "billing_receipt_deliveries_insert_finance" ON public.billing_receipt_deliveries
  FOR INSERT WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

-- 15. RPC: Atualizacao automatica de atrasos, multa e juros no servidor
CREATE OR REPLACE FUNCTION public.refresh_overdue_charges(
  p_school_id UUID DEFAULT NULL,
  p_reference_date DATE DEFAULT (NOW() AT TIME ZONE 'America/Sao_Paulo')::DATE
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school_id UUID;
  v_settings RECORD;
  v_charge RECORD;
  v_days_overdue INTEGER;
  v_open_principal INTEGER;
  v_fine INTEGER;
  v_interest INTEGER;
  v_new_final INTEGER;
  v_updated INTEGER := 0;
BEGIN
  IF public.is_trusted_server_context() THEN
    v_school_id := p_school_id;
  ELSE
    IF auth.uid() IS NULL OR NOT public.is_admin_or_finance() THEN
      RAISE EXCEPTION 'FORBIDDEN: Apenas administração ou financeiro podem atualizar atrasos.';
    END IF;
    v_school_id := public.current_user_school_id();
  END IF;

  -- Promove upcoming -> pending quando faltam 5 dias ou menos para o vencimento
  UPDATE public.charges
  SET status = 'pending'
  WHERE (v_school_id IS NULL OR school_id = v_school_id)
    AND status = 'upcoming'
    AND due_date <= p_reference_date + INTERVAL '5 days'
    AND due_date >= p_reference_date;

  -- Calcula multa e juros pro-rata para cobrancas vencidas com saldo em aberto
  FOR v_charge IN
    SELECT c.*
    FROM public.charges c
    WHERE (v_school_id IS NULL OR c.school_id = v_school_id)
      AND c.status IN ('upcoming', 'pending', 'partially_paid', 'overdue')
      AND c.due_date < p_reference_date
      AND c.paid_amount_cents < c.final_amount_cents
    FOR UPDATE OF c
  LOOP
    SELECT * INTO v_settings
    FROM public.billing_settings
    WHERE school_id = v_charge.school_id;

    v_days_overdue := (p_reference_date - v_charge.due_date);

    IF v_days_overdue > COALESCE(v_settings.grace_days, 0) THEN
      v_open_principal := GREATEST((v_charge.original_amount_cents - v_charge.discount_cents) - v_charge.paid_amount_cents, 0);
      v_fine := ROUND((v_open_principal::NUMERIC * COALESCE(v_settings.late_fee_percent, 2.00)) / 100.0)::INTEGER;
      v_interest := ROUND((v_open_principal::NUMERIC * COALESCE(v_settings.monthly_interest_percent, 1.00) * v_days_overdue) / 3000.0)::INTEGER;
      v_new_final := GREATEST(v_charge.original_amount_cents - v_charge.discount_cents, 0) + v_fine + v_interest;

      UPDATE public.charges
      SET
        status = 'overdue',
        fine_cents = v_fine,
        interest_cents = v_interest,
        final_amount_cents = v_new_final
      WHERE id = v_charge.id;

      v_updated := v_updated + 1;
    END IF;
  END LOOP;

  RETURN v_updated;
END;
$$;

-- 16. RPC: Geracao automatica e IDEMPOTENTE de mensalidades por competencia
CREATE OR REPLACE FUNCTION public.generate_monthly_tuition_charges(
  p_competence_month TEXT,
  p_trigger_source TEXT DEFAULT 'manual',
  p_school_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school_id UUID;
  v_actor_id UUID := auth.uid();
  v_tuition_type_id UUID;
  v_settings RECORD;
  v_run_id UUID;
  v_month_start DATE;
  v_month_end DATE;
  v_en RECORD;
  v_sibling_count INTEGER;
  v_sibling_rank INTEGER;
  v_scholarship_pct NUMERIC;
  v_after_scholarship INTEGER;
  v_after_percent INTEGER;
  v_after_sibling INTEGER;
  v_final_cents INTEGER;
  v_discount_total INTEGER;
  v_due_date DATE;
  v_charge_id UUID;
  v_charge_number TEXT;
  v_today DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::DATE;
  v_total_active INTEGER := 0;
  v_created INTEGER := 0;
  v_skipped INTEGER := 0;
  v_zero_count INTEGER := 0;
  v_initial_status public.charge_status;
BEGIN
  IF p_competence_month IS NULL OR p_competence_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Competência inválida. Use o formato AAAA-MM.';
  END IF;

  IF public.is_trusted_server_context() THEN
    v_school_id := p_school_id;
  ELSE
    IF v_actor_id IS NULL OR NOT public.is_admin_or_finance() THEN
      RAISE EXCEPTION 'FORBIDDEN: Apenas administradores ou financeiro podem gerar mensalidades.';
    END IF;
    v_school_id := public.current_user_school_id();
  END IF;

  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Escola não identificada.';
  END IF;

  v_month_start := TO_DATE(p_competence_month || '-01', 'YYYY-MM-DD');
  v_month_end := (v_month_start + INTERVAL '1 month' - INTERVAL '1 day')::DATE;

  -- Garante tipo 'tuition' e billing_settings
  SELECT id INTO v_tuition_type_id
  FROM public.charge_types
  WHERE school_id = v_school_id AND code = 'tuition'
  LIMIT 1;

  IF v_tuition_type_id IS NULL THEN
    INSERT INTO public.charge_types (school_id, code, name, description, is_system, display_order)
    VALUES (v_school_id, 'tuition', 'Mensalidade', 'Mensalidade recorrente', TRUE, 2)
    RETURNING id INTO v_tuition_type_id;
  END IF;

  INSERT INTO public.billing_settings (school_id) VALUES (v_school_id) ON CONFLICT DO NOTHING;
  SELECT * INTO v_settings FROM public.billing_settings WHERE school_id = v_school_id;

  INSERT INTO public.billing_generation_runs (
    school_id, competence_month, triggered_by, trigger_source, status
  )
  VALUES (
    v_school_id, p_competence_month, v_actor_id,
    CASE WHEN p_trigger_source = 'cron' THEN 'cron' ELSE 'manual' END,
    'completed'
  )
  RETURNING id INTO v_run_id;

  FOR v_en IN
    SELECT
      e.*,
      m.name AS modality_name,
      st.full_name AS student_name
    FROM public.enrollments e
    JOIN public.modalities m ON m.id = e.modality_id
    JOIN public.students st ON st.id = e.student_id
    WHERE e.school_id = v_school_id
      AND e.status = 'active'
      AND e.start_date <= v_month_end
      AND (e.end_date IS NULL OR e.end_date >= v_month_start)
    ORDER BY e.financial_guardian_id, e.created_at
  LOOP
    v_total_active := v_total_active + 1;

    -- Idempotencia: pula se ja existir cobranca ativa para esta matricula + competencia
    IF EXISTS (
      SELECT 1 FROM public.charges c
      WHERE c.enrollment_id = v_en.id
        AND c.charge_type_id = v_tuition_type_id
        AND c.competence_month = p_competence_month
        AND c.installment_label IS NULL
        AND c.status <> 'cancelled'
    ) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    -- Maior bolsa ativa (tabela scholarships ou percentual da matricula)
    SELECT GREATEST(
      COALESCE(v_en.scholarship_percent, 0),
      COALESCE((
        SELECT MAX(sc.percent)
        FROM public.scholarships sc
        WHERE sc.school_id = v_school_id
          AND sc.student_id = v_en.student_id
          AND sc.is_active = TRUE
          AND (sc.enrollment_id IS NULL OR sc.enrollment_id = v_en.id)
          AND sc.valid_from <= v_month_end
          AND (sc.valid_until IS NULL OR sc.valid_until >= v_month_start)
      ), 0)
    ) INTO v_scholarship_pct;

    -- Verifica desconto de irmaos (2o+ aluno distinto ativo sob o mesmo responsavel financeiro)
    SELECT COUNT(DISTINCT e2.student_id) INTO v_sibling_count
    FROM public.enrollments e2
    WHERE e2.school_id = v_school_id
      AND e2.financial_guardian_id = v_en.financial_guardian_id
      AND e2.status = 'active';

    v_sibling_rank := 1;
    IF v_sibling_count >= 2 AND COALESCE(v_settings.sibling_discount_percent, 0) > 0 THEN
      SELECT COUNT(DISTINCT e3.student_id) INTO v_sibling_rank
      FROM public.enrollments e3
      WHERE e3.school_id = v_school_id
        AND e3.financial_guardian_id = v_en.financial_guardian_id
        AND e3.status = 'active'
        AND e3.student_id <= v_en.student_id;
    END IF;

    -- Calculo inteiro em centavos
    IF v_scholarship_pct >= 100 THEN
      v_final_cents := 0;
    ELSE
      v_after_scholarship := ROUND((v_en.monthly_fee_cents::NUMERIC * (100 - v_scholarship_pct)) / 100.0)::INTEGER;
      v_after_percent := ROUND((v_after_scholarship::NUMERIC * (100 - COALESCE(v_en.discount_percent, 0))) / 100.0)::INTEGER;
      IF v_sibling_rank >= 2 AND COALESCE(v_settings.sibling_discount_percent, 0) > 0 THEN
        v_after_sibling := ROUND((v_after_percent::NUMERIC * (100 - v_settings.sibling_discount_percent)) / 100.0)::INTEGER;
      ELSE
        v_after_sibling := v_after_percent;
      END IF;
      v_final_cents := GREATEST(v_after_sibling - COALESCE(v_en.discount_cents, 0), 0);
    END IF;

    v_discount_total := GREATEST(v_en.monthly_fee_cents - v_final_cents, 0);

    -- Data de vencimento respeitando o ultimo dia do mes
    v_due_date := LEAST(
      v_month_start + (GREATEST(LEAST(v_en.due_day, 28), 1) - 1),
      v_month_end
    );

    IF v_final_cents = 0 THEN
      v_zero_count := v_zero_count + 1;
      v_initial_status := 'paid';
    ELSIF v_due_date < v_today THEN
      v_initial_status := 'overdue';
    ELSIF v_due_date <= v_today + INTERVAL '5 days' THEN
      v_initial_status := 'pending';
    ELSE
      v_initial_status := 'upcoming';
    END IF;

    v_charge_number := 'COB-' || LEFT(p_competence_month, 4) || '-' || LPAD(NEXTVAL('public.charge_number_seq')::TEXT, 5, '0');

    INSERT INTO public.charges (
      school_id, charge_number, student_id, financial_guardian_id, enrollment_id,
      charge_type_id, generation_run_id, description, competence_month,
      original_amount_cents, discount_cents, fine_cents, interest_cents,
      final_amount_cents, paid_amount_cents, issued_at, due_date, paid_at, status, created_by
    )
    VALUES (
      v_school_id, v_charge_number, v_en.student_id, v_en.financial_guardian_id, v_en.id,
      v_tuition_type_id, v_run_id,
      'Mensalidade ' || p_competence_month || ' — ' || v_en.modality_name,
      p_competence_month,
      v_en.monthly_fee_cents, v_discount_total, 0, 0,
      v_final_cents,
      CASE WHEN v_final_cents = 0 THEN 0 ELSE 0 END,
      v_today, v_due_date,
      CASE WHEN v_final_cents = 0 THEN NOW() ELSE NULL END,
      v_initial_status,
      v_actor_id
    )
    RETURNING id INTO v_charge_id;

    INSERT INTO public.charge_items (
      school_id, charge_id, description, quantity, unit_amount_cents, total_amount_cents
    )
    VALUES (
      v_school_id, v_charge_id,
      'Mensalidade ' || v_en.modality_name || ' (' || p_competence_month || ')',
      1, v_en.monthly_fee_cents, v_en.monthly_fee_cents
    );

    v_created := v_created + 1;
  END LOOP;

  UPDATE public.billing_generation_runs
  SET
    total_active_enrollments = v_total_active,
    created_count = v_created,
    skipped_existing_count = v_skipped,
    zero_value_count = v_zero_count
  WHERE id = v_run_id;

  IF v_actor_id IS NOT NULL THEN
    INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
    VALUES (
      v_school_id, v_actor_id, 'MONTHLY_TUITION_GENERATED', 'billing_generation_runs', v_run_id,
      jsonb_build_object(
        'competence_month', p_competence_month,
        'total_active_enrollments', v_total_active,
        'created_count', v_created,
        'skipped_existing_count', v_skipped,
        'zero_value_count', v_zero_count
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'run_id', v_run_id,
    'competence_month', p_competence_month,
    'total_active_enrollments', v_total_active,
    'created_count', v_created,
    'skipped_existing_count', v_skipped,
    'zero_value_count', v_zero_count
  );
END;
$$;

-- 17. RPC: Registro atomico de pagamento manual (parcial ou multiplas cobrancas) + recibo imutavel
CREATE OR REPLACE FUNCTION public.register_manual_billing_payment(
  p_financial_guardian_id UUID,
  p_allocations JSONB,
  p_method public.billing_payment_method,
  p_paid_at TIMESTAMPTZ DEFAULT NOW(),
  p_notes TEXT DEFAULT NULL,
  p_external_provider TEXT DEFAULT NULL,
  p_external_reference TEXT DEFAULT NULL,
  p_school_id UUID DEFAULT NULL,
  p_operator_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school_id UUID;
  v_operator_id UUID;
  v_total_cents INTEGER := 0;
  v_payment_id UUID;
  v_receipt_id UUID;
  v_receipt_number TEXT;
  v_alloc RECORD;
  v_charge RECORD;
  v_remaining INTEGER;
  v_new_paid INTEGER;
  v_new_status public.charge_status;
  v_school RECORD;
  v_guardian RECORD;
  v_first_student_id UUID := NULL;
  v_charges_snapshot JSONB := '[]'::jsonb;
  v_paid_ts TIMESTAMPTZ := COALESCE(p_paid_at, NOW());
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NOT public.is_admin_or_finance() THEN
      RAISE EXCEPTION 'FORBIDDEN: Apenas administração ou financeiro podem registrar pagamentos.';
    END IF;
    v_operator_id := auth.uid();
    v_school_id := public.current_user_school_id();
  ELSIF public.is_trusted_server_context() THEN
    v_operator_id := p_operator_id;
    v_school_id := p_school_id;
  ELSE
    RAISE EXCEPTION 'UNAUTHORIZED: Autenticação obrigatória.';
  END IF;

  IF p_allocations IS NULL OR jsonb_typeof(p_allocations) <> 'array' OR jsonb_array_length(p_allocations) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Informe ao menos uma cobrança para baixa.';
  END IF;

  SELECT * INTO v_school FROM public.schools WHERE id = v_school_id;
  SELECT * INTO v_guardian FROM public.guardians WHERE id = p_financial_guardian_id AND school_id = v_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Responsável financeiro não encontrado.';
  END IF;

  -- Trava e valida todas as cobrancas em ordem deterministica
  FOR v_alloc IN
    SELECT
      (elem->>'charge_id')::UUID AS charge_id,
      (elem->>'amount_cents')::INTEGER AS amount_cents
    FROM jsonb_array_elements(p_allocations) AS elem
    ORDER BY (elem->>'charge_id')::UUID
  LOOP
    IF v_alloc.amount_cents IS NULL OR v_alloc.amount_cents <= 0 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Valor alocado deve ser maior que zero.';
    END IF;

    SELECT c.*, s.full_name AS student_name, ct.name AS type_name
    INTO v_charge
    FROM public.charges c
    JOIN public.students s ON s.id = c.student_id
    JOIN public.charge_types ct ON ct.id = c.charge_type_id
    WHERE c.id = v_alloc.charge_id AND c.school_id = v_school_id
    FOR UPDATE OF c;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Cobrança % não encontrada.', v_alloc.charge_id;
    END IF;

    IF v_charge.status IN ('cancelled', 'paid') THEN
      RAISE EXCEPTION 'CHARGE_NOT_PAYABLE: A cobrança % não aceita pagamento (status: %).', v_charge.charge_number, v_charge.status;
    END IF;

    v_remaining := v_charge.final_amount_cents - v_charge.paid_amount_cents;
    IF v_alloc.amount_cents > v_remaining THEN
      RAISE EXCEPTION 'OVERPAYMENT: O valor informado excede o saldo em aberto da cobrança %.', v_charge.charge_number;
    END IF;

    v_total_cents := v_total_cents + v_alloc.amount_cents;
    IF v_first_student_id IS NULL THEN
      v_first_student_id := v_charge.student_id;
    END IF;
  END LOOP;

  -- Cria pagamento
  INSERT INTO public.billing_payments (
    school_id, financial_guardian_id, method, amount_cents, status, paid_at,
    operator_id, external_provider, external_reference, notes
  )
  VALUES (
    v_school_id, p_financial_guardian_id, p_method, v_total_cents, 'confirmed', v_paid_ts,
    v_operator_id, p_external_provider, p_external_reference, NULLIF(TRIM(COALESCE(p_notes, '')), '')
  )
  RETURNING id INTO v_payment_id;

  -- Aplica alocacoes e atualiza cada cobranca
  FOR v_alloc IN
    SELECT
      (elem->>'charge_id')::UUID AS charge_id,
      (elem->>'amount_cents')::INTEGER AS amount_cents
    FROM jsonb_array_elements(p_allocations) AS elem
    ORDER BY (elem->>'charge_id')::UUID
  LOOP
    SELECT c.*, s.full_name AS student_name, ct.name AS type_name
    INTO v_charge
    FROM public.charges c
    JOIN public.students s ON s.id = c.student_id
    JOIN public.charge_types ct ON ct.id = c.charge_type_id
    WHERE c.id = v_alloc.charge_id;

    INSERT INTO public.payment_allocations (school_id, billing_payment_id, charge_id, allocated_cents)
    VALUES (v_school_id, v_payment_id, v_charge.id, v_alloc.amount_cents);

    v_new_paid := v_charge.paid_amount_cents + v_alloc.amount_cents;
    IF v_new_paid >= v_charge.final_amount_cents THEN
      v_new_status := 'paid';
    ELSE
      v_new_status := 'partially_paid';
    END IF;

    UPDATE public.charges
    SET
      paid_amount_cents = v_new_paid,
      status = v_new_status,
      paid_at = CASE WHEN v_new_status = 'paid' THEN v_paid_ts ELSE paid_at END
    WHERE id = v_charge.id;

    v_charges_snapshot := v_charges_snapshot || jsonb_build_object(
      'charge_id', v_charge.id,
      'charge_number', v_charge.charge_number,
      'student_name', v_charge.student_name,
      'type_name', v_charge.type_name,
      'description', v_charge.description,
      'competence_month', v_charge.competence_month,
      'allocated_cents', v_alloc.amount_cents,
      'charge_final_cents', v_charge.final_amount_cents,
      'charge_status_after', v_new_status
    );
  END LOOP;

  -- Emite recibo imutavel
  v_receipt_number := 'REC-' || TO_CHAR(v_paid_ts AT TIME ZONE 'America/Sao_Paulo', 'YYYY') || '-' || LPAD(NEXTVAL('public.billing_receipt_seq')::TEXT, 5, '0');

  INSERT INTO public.billing_receipts (
    school_id, receipt_number, kind, billing_payment_id, student_id, financial_guardian_id,
    amount_cents, payment_method, snapshot, issued_at
  )
  VALUES (
    v_school_id, v_receipt_number, 'payment', v_payment_id, v_first_student_id, p_financial_guardian_id,
    v_total_cents, p_method,
    jsonb_build_object(
      'school_name', v_school.name,
      'school_document', v_school.document,
      'school_phone', v_school.phone,
      'school_email', v_school.email,
      'guardian_name', v_guardian.full_name,
      'guardian_cpf', v_guardian.cpf,
      'guardian_email', v_guardian.email,
      'method', p_method,
      'paid_at', v_paid_ts,
      'notes', p_notes,
      'items', v_charges_snapshot
    ),
    v_paid_ts
  )
  RETURNING id INTO v_receipt_id;

  IF v_operator_id IS NOT NULL THEN
    INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
    VALUES (
      v_school_id, v_operator_id, 'BILLING_PAYMENT_REGISTERED', 'billing_payments', v_payment_id,
      jsonb_build_object(
        'receipt_number', v_receipt_number,
        'amount_cents', v_total_cents,
        'method', p_method,
        'charges_count', jsonb_array_length(p_allocations)
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'receipt_id', v_receipt_id,
    'receipt_number', v_receipt_number,
    'amount_cents', v_total_cents
  );
END;
$$;

-- 18. RPC: Estorno auditavel (preserva recibo original e emite recibo de estorno vinculado)
CREATE OR REPLACE FUNCTION public.refund_billing_payment(
  p_billing_payment_id UUID,
  p_reason TEXT,
  p_amount_cents INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_school_id UUID;
  v_payment RECORD;
  v_original_receipt RECORD;
  v_refundable INTEGER;
  v_refund_amount INTEGER;
  v_remaining_to_revert INTEGER;
  v_alloc RECORD;
  v_charge RECORD;
  v_revert_now INTEGER;
  v_new_paid INTEGER;
  v_new_charge_status public.charge_status;
  v_refund_id UUID;
  v_refund_receipt_id UUID;
  v_refund_receipt_number TEXT;
  v_today DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::DATE;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_admin_or_finance() THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administração ou financeiro podem estornar pagamentos.';
  END IF;
  v_school_id := public.current_user_school_id();

  IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 3 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Informe o motivo do estorno.';
  END IF;

  SELECT * INTO v_payment
  FROM public.billing_payments
  WHERE id = p_billing_payment_id AND school_id = v_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Pagamento não encontrado.';
  END IF;

  v_refundable := v_payment.amount_cents - v_payment.refunded_amount_cents;
  IF v_refundable <= 0 THEN
    RAISE EXCEPTION 'ALREADY_REFUNDED: Este pagamento já foi totalmente estornado.';
  END IF;

  v_refund_amount := COALESCE(p_amount_cents, v_refundable);
  IF v_refund_amount <= 0 OR v_refund_amount > v_refundable THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valor de estorno inválido (máximo disponível: % centavos).', v_refundable;
  END IF;

  INSERT INTO public.billing_refunds (
    school_id, billing_payment_id, amount_cents, reason, operator_id
  )
  VALUES (
    v_school_id, v_payment.id, v_refund_amount, TRIM(p_reason), v_actor_id
  )
  RETURNING id INTO v_refund_id;

  UPDATE public.billing_payments
  SET
    refunded_amount_cents = refunded_amount_cents + v_refund_amount,
    status = CASE
      WHEN refunded_amount_cents + v_refund_amount >= amount_cents THEN 'refunded'::public.billing_payment_status
      ELSE 'partially_refunded'::public.billing_payment_status
    END
  WHERE id = v_payment.id;

  -- Reverte o saldo pago nas cobrancas alocadas (ordem reversa deterministica)
  v_remaining_to_revert := v_refund_amount;
  FOR v_alloc IN
    SELECT * FROM public.payment_allocations
    WHERE billing_payment_id = v_payment.id
    ORDER BY charge_id DESC
  LOOP
    EXIT WHEN v_remaining_to_revert <= 0;

    SELECT * INTO v_charge
    FROM public.charges
    WHERE id = v_alloc.charge_id
    FOR UPDATE;

    v_revert_now := LEAST(v_remaining_to_revert, LEAST(v_alloc.allocated_cents, v_charge.paid_amount_cents));
    IF v_revert_now > 0 THEN
      v_new_paid := GREATEST(v_charge.paid_amount_cents - v_revert_now, 0);
      IF v_new_paid >= v_charge.final_amount_cents THEN
        v_new_charge_status := 'paid';
      ELSIF v_charge.due_date < v_today THEN
        v_new_charge_status := 'overdue';
      ELSIF v_new_paid > 0 THEN
        v_new_charge_status := 'partially_paid';
      ELSIF v_charge.due_date <= v_today + INTERVAL '5 days' THEN
        v_new_charge_status := 'pending';
      ELSE
        v_new_charge_status := 'upcoming';
      END IF;

      UPDATE public.charges
      SET
        paid_amount_cents = v_new_paid,
        status = v_new_charge_status,
        paid_at = CASE WHEN v_new_charge_status = 'paid' THEN paid_at ELSE NULL END
      WHERE id = v_charge.id;

      v_remaining_to_revert := v_remaining_to_revert - v_revert_now;
    END IF;
  END LOOP;

  -- Localiza recibo original (sem apaga-lo) e emite documento de estorno vinculado
  SELECT * INTO v_original_receipt
  FROM public.billing_receipts
  WHERE billing_payment_id = v_payment.id AND kind = 'payment'
  ORDER BY issued_at ASC
  LIMIT 1;

  v_refund_receipt_number := 'EST-' || TO_CHAR(NOW() AT TIME ZONE 'America/Sao_Paulo', 'YYYY') || '-' || LPAD(NEXTVAL('public.billing_receipt_seq')::TEXT, 5, '0');

  INSERT INTO public.billing_receipts (
    school_id, receipt_number, kind, billing_payment_id, billing_refund_id,
    original_receipt_id, student_id, financial_guardian_id, amount_cents,
    payment_method, snapshot, issued_at
  )
  VALUES (
    v_school_id, v_refund_receipt_number, 'refund', v_payment.id, v_refund_id,
    v_original_receipt.id, v_original_receipt.student_id, v_payment.financial_guardian_id,
    v_refund_amount, v_payment.method,
    COALESCE(v_original_receipt.snapshot, '{}'::jsonb) || jsonb_build_object(
      'refund_reason', TRIM(p_reason),
      'original_receipt_number', v_original_receipt.receipt_number,
      'refunded_at', NOW()
    ),
    NOW()
  )
  RETURNING id INTO v_refund_receipt_id;

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    v_school_id, v_actor_id, 'BILLING_PAYMENT_REFUNDED', 'billing_payments', v_payment.id,
    jsonb_build_object(
      'refund_id', v_refund_id,
      'refund_receipt_number', v_refund_receipt_number,
      'amount_cents', v_refund_amount,
      'reason', TRIM(p_reason)
    )
  );

  RETURN jsonb_build_object(
    'refund_id', v_refund_id,
    'refund_receipt_id', v_refund_receipt_id,
    'refund_receipt_number', v_refund_receipt_number,
    'amount_cents', v_refund_amount
  );
END;
$$;

-- 19. Bucket privado de recibos PDF no Supabase Storage
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'billing-receipts',
  'billing-receipts',
  FALSE,
  5242880,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- 20. Revogacao explicita de PUBLIC e anon nas novas RPCs
REVOKE ALL ON FUNCTION public.refresh_overdue_charges(UUID, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_overdue_charges(UUID, DATE) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.generate_monthly_tuition_charges(TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_monthly_tuition_charges(TEXT, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.register_manual_billing_payment(
  UUID, JSONB, public.billing_payment_method, TIMESTAMPTZ, TEXT, TEXT, TEXT, UUID, UUID
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_manual_billing_payment(
  UUID, JSONB, public.billing_payment_method, TIMESTAMPTZ, TEXT, TEXT, TEXT, UUID, UUID
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.refund_billing_payment(UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_billing_payment(UUID, TEXT, INTEGER) TO authenticated, service_role;
