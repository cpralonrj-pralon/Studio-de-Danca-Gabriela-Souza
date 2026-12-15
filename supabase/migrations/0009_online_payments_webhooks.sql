-- ============================================================================
-- BalletTicket V2.0 — Fase 4: Pagamentos Online, Provedores e Webhooks
-- Migration não-destrutiva: 0009_online_payments_webhooks.sql
--
-- Regras críticas:
--   1. Arquitetura independente de provedor (Asaas, Pagar.me, Mercado Pago, Stripe).
--   2. NENHUMA credencial ou segredo de API é armazenado no banco de dados
--      (somente variáveis de ambiente no servidor).
--   3. Somente o servidor (service_role via RPCs dedicadas) pode confirmar
--      ou estornar transações online.
--   4. Idempotência rigorosa em criação de transação e recebimento de webhooks.
--   5. Preserva integralmente o domínio da Bilheteria e do Financeiro Escolar.
-- ============================================================================

-- 1. Enums do domínio de pagamentos online
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'online_payment_provider') THEN
    CREATE TYPE public.online_payment_provider AS ENUM (
      'asaas',
      'pagarme',
      'mercado_pago',
      'stripe'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'online_payment_environment') THEN
    CREATE TYPE public.online_payment_environment AS ENUM (
      'sandbox',
      'production'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'online_transaction_status') THEN
    CREATE TYPE public.online_transaction_status AS ENUM (
      'created',
      'pending',
      'authorized',
      'paid',
      'failed',
      'expired',
      'cancelled',
      'refunded',
      'partially_refunded'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'webhook_processing_status') THEN
    CREATE TYPE public.webhook_processing_status AS ENUM (
      'received',
      'processed',
      'ignored_duplicate',
      'failed'
    );
  END IF;
END
$$;

-- 2. Configuração não-sensível de provedores por escola
-- Credenciais (API keys / webhook secrets) ficam EXCLUSIVAMENTE em env vars do servidor.
CREATE TABLE IF NOT EXISTS public.payment_provider_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  provider public.online_payment_provider NOT NULL,
  environment public.online_payment_environment NOT NULL DEFAULT 'sandbox',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  pix_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  credit_card_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  debit_card_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  pix_expiration_minutes INTEGER NOT NULL DEFAULT 1440 CHECK (pix_expiration_minutes BETWEEN 15 AND 43200),
  max_installments INTEGER NOT NULL DEFAULT 3 CHECK (max_installments BETWEEN 1 AND 12),
  notes TEXT,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_payment_provider_configs_school
  ON public.payment_provider_configs (school_id, is_active);

-- 3. Transações de pagamento online (PIX / Cartão)
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  charge_id UUID NOT NULL REFERENCES public.charges(id) ON DELETE RESTRICT,
  financial_guardian_id UUID NOT NULL REFERENCES public.guardians(id) ON DELETE RESTRICT,
  billing_payment_id UUID REFERENCES public.billing_payments(id) ON DELETE SET NULL,
  provider public.online_payment_provider NOT NULL,
  environment public.online_payment_environment NOT NULL DEFAULT 'sandbox',
  method public.billing_payment_method NOT NULL CHECK (method IN ('pix', 'credit_card', 'debit_card')),
  idempotency_key TEXT NOT NULL,
  external_id TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  refunded_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (refunded_amount_cents >= 0 AND refunded_amount_cents <= amount_cents),
  status public.online_transaction_status NOT NULL DEFAULT 'created',
  pix_qr_code_base64 TEXT,
  pix_copy_paste TEXT,
  pix_expires_at TIMESTAMPTZ,
  checkout_url TEXT,
  card_brand TEXT,
  card_last4 TEXT,
  installments INTEGER NOT NULL DEFAULT 1 CHECK (installments BETWEEN 1 AND 12),
  provider_status TEXT,
  provider_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  failure_reason TEXT,
  confirmed_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  last_reconciled_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, idempotency_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_transactions_provider_external
  ON public.payment_transactions (provider, external_id)
  WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_transactions_school_status
  ON public.payment_transactions (school_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_charge
  ON public.payment_transactions (charge_id, created_at DESC);

-- 4. Log idempotente e auditável de eventos de webhook
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID REFERENCES public.schools(id) ON DELETE CASCADE,
  provider public.online_payment_provider NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  external_transaction_id TEXT,
  payment_transaction_id UUID REFERENCES public.payment_transactions(id) ON DELETE SET NULL,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  processing_status public.webhook_processing_status NOT NULL DEFAULT 'received',
  attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 1),
  error_message TEXT,
  request_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  UNIQUE (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_school
  ON public.payment_webhook_events (school_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_status
  ON public.payment_webhook_events (provider, processing_status, received_at DESC);

-- 5. Triggers de updated_at
DROP TRIGGER IF EXISTS trg_payment_provider_configs_updated_at ON public.payment_provider_configs;
CREATE TRIGGER trg_payment_provider_configs_updated_at
  BEFORE UPDATE ON public.payment_provider_configs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_payment_transactions_updated_at ON public.payment_transactions;
CREATE TRIGGER trg_payment_transactions_updated_at
  BEFORE UPDATE ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. RLS (Row Level Security)
ALTER TABLE public.payment_provider_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;

-- payment_provider_configs: leitura não-sensível pela escola; gestão apenas admin/finance
DROP POLICY IF EXISTS "payment_provider_configs_select_school" ON public.payment_provider_configs;
CREATE POLICY "payment_provider_configs_select_school" ON public.payment_provider_configs
  FOR SELECT USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "payment_provider_configs_manage_finance" ON public.payment_provider_configs;
CREATE POLICY "payment_provider_configs_manage_finance" ON public.payment_provider_configs
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin_or_finance())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

-- payment_transactions: leitura autorizada; NENHUMA atualização direta por cliente (somente servidor)
DROP POLICY IF EXISTS "payment_transactions_select_authorized" ON public.payment_transactions;
CREATE POLICY "payment_transactions_select_authorized" ON public.payment_transactions
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary')
      OR EXISTS (
        SELECT 1
        FROM public.charges c
        WHERE c.id = payment_transactions.charge_id
          AND (
            public.is_guardian_of_student(c.student_id)
            OR EXISTS (
              SELECT 1 FROM public.guardians g
              WHERE g.id = c.financial_guardian_id AND g.user_id = auth.uid()
            )
          )
      )
    )
  );

-- payment_webhook_events: somente leitura para admin/finance; escrita exclusiva de service_role
DROP POLICY IF EXISTS "payment_webhook_events_select_finance" ON public.payment_webhook_events;
CREATE POLICY "payment_webhook_events_select_finance" ON public.payment_webhook_events
  FOR SELECT USING (
    (school_id IS NULL OR school_id = public.current_user_school_id())
    AND public.is_admin_or_finance()
  );

-- 7. RPC SERVER-ONLY: Confirmação idempotente de pagamento online (webhook ou reconciliação)
CREATE OR REPLACE FUNCTION public.confirm_online_payment_transaction(
  p_transaction_id UUID,
  p_paid_at TIMESTAMPTZ DEFAULT NOW(),
  p_provider_status TEXT DEFAULT NULL,
  p_provider_payload JSONB DEFAULT NULL,
  p_card_brand TEXT DEFAULT NULL,
  p_card_last4 TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx RECORD;
  v_charge RECORD;
  v_remaining INTEGER;
  v_payment_result JSONB;
  v_payment_id UUID;
  v_receipt_id UUID;
  v_receipt_number TEXT;
  v_paid_ts TIMESTAMPTZ := COALESCE(p_paid_at, NOW());
BEGIN
  IF NOT public.is_trusted_server_context() THEN
    RAISE EXCEPTION 'FORBIDDEN: Somente o servidor pode confirmar pagamentos online.';
  END IF;

  SELECT * INTO v_tx
  FROM public.payment_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Transação online não encontrada.';
  END IF;

  -- Idempotência: se já foi confirmada, retorna o resultado já persistido sem duplicar recibo/pagamento
  IF v_tx.status IN ('paid', 'refunded', 'partially_refunded') AND v_tx.billing_payment_id IS NOT NULL THEN
    SELECT id, receipt_number INTO v_receipt_id, v_receipt_number
    FROM public.billing_receipts
    WHERE billing_payment_id = v_tx.billing_payment_id AND kind = 'payment'
    ORDER BY issued_at ASC
    LIMIT 1;

    UPDATE public.payment_transactions
    SET last_reconciled_at = NOW()
    WHERE id = v_tx.id;

    RETURN jsonb_build_object(
      'already_confirmed', TRUE,
      'transaction_id', v_tx.id,
      'payment_id', v_tx.billing_payment_id,
      'receipt_id', v_receipt_id,
      'receipt_number', v_receipt_number,
      'amount_cents', v_tx.amount_cents
    );
  END IF;

  SELECT * INTO v_charge
  FROM public.charges
  WHERE id = v_tx.charge_id AND school_id = v_tx.school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Cobrança vinculada não encontrada.';
  END IF;

  IF v_charge.status = 'cancelled' THEN
    RAISE EXCEPTION 'CHARGE_CANCELLED: Cobrança % está cancelada; requer tratamento manual de estorno.', v_charge.charge_number;
  END IF;

  v_remaining := v_charge.final_amount_cents - v_charge.paid_amount_cents;
  IF v_remaining <= 0 THEN
    RAISE EXCEPTION 'CHARGE_ALREADY_PAID: Cobrança % já está totalmente quitada; requer análise de duplicidade.', v_charge.charge_number;
  END IF;

  IF v_tx.amount_cents > v_remaining THEN
    RAISE EXCEPTION 'OVERPAYMENT: Transação (% centavos) excede saldo em aberto (% centavos) da cobrança %.',
      v_tx.amount_cents, v_remaining, v_charge.charge_number;
  END IF;

  -- Reutiliza integralmente a RPC atômica do financeiro escolar (Fase 3)
  v_payment_result := public.register_manual_billing_payment(
    p_financial_guardian_id := v_tx.financial_guardian_id,
    p_allocations := jsonb_build_array(
      jsonb_build_object(
        'charge_id', v_tx.charge_id,
        'amount_cents', v_tx.amount_cents
      )
    ),
    p_method := v_tx.method,
    p_paid_at := v_paid_ts,
    p_notes := 'Pagamento online confirmado via ' || v_tx.provider::TEXT || COALESCE(' (' || v_tx.external_id || ')', ''),
    p_external_provider := v_tx.provider::TEXT,
    p_external_reference := COALESCE(v_tx.external_id, v_tx.id::TEXT),
    p_school_id := v_tx.school_id,
    p_operator_id := NULL
  );

  v_payment_id := (v_payment_result->>'payment_id')::UUID;
  v_receipt_id := (v_payment_result->>'receipt_id')::UUID;
  v_receipt_number := v_payment_result->>'receipt_number';

  UPDATE public.payment_transactions
  SET
    status = 'paid',
    billing_payment_id = v_payment_id,
    confirmed_at = v_paid_ts,
    provider_status = COALESCE(p_provider_status, provider_status),
    provider_payload = COALESCE(p_provider_payload, provider_payload),
    card_brand = COALESCE(p_card_brand, card_brand),
    card_last4 = COALESCE(p_card_last4, card_last4),
    failure_reason = NULL,
    last_reconciled_at = NOW()
  WHERE id = v_tx.id;

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    v_tx.school_id,
    NULL,
    'ONLINE_PAYMENT_CONFIRMED',
    'payment_transactions',
    v_tx.id,
    jsonb_build_object(
      'provider', v_tx.provider,
      'external_id', v_tx.external_id,
      'payment_id', v_payment_id,
      'receipt_number', v_receipt_number,
      'amount_cents', v_tx.amount_cents,
      'method', v_tx.method
    )
  );

  RETURN jsonb_build_object(
    'already_confirmed', FALSE,
    'transaction_id', v_tx.id,
    'payment_id', v_payment_id,
    'receipt_id', v_receipt_id,
    'receipt_number', v_receipt_number,
    'amount_cents', v_tx.amount_cents
  );
END;
$$;

-- 8. RPC SERVER-ONLY: Estorno idempotente de transação online (preserva recibo original + emite EST-)
CREATE OR REPLACE FUNCTION public.mark_online_payment_refunded(
  p_transaction_id UUID,
  p_reason TEXT,
  p_amount_cents INTEGER DEFAULT NULL,
  p_provider_status TEXT DEFAULT NULL,
  p_provider_payload JSONB DEFAULT NULL,
  p_operator_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx RECORD;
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
  v_reason TEXT := COALESCE(NULLIF(TRIM(p_reason), ''), 'Estorno confirmado pelo provedor online');
BEGIN
  IF NOT public.is_trusted_server_context() THEN
    RAISE EXCEPTION 'FORBIDDEN: Somente o servidor pode registrar estornos online.';
  END IF;

  SELECT * INTO v_tx
  FROM public.payment_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Transação online não encontrada.';
  END IF;

  IF v_tx.status = 'refunded' THEN
    UPDATE public.payment_transactions
    SET last_reconciled_at = NOW()
    WHERE id = v_tx.id;

    RETURN jsonb_build_object(
      'already_refunded', TRUE,
      'transaction_id', v_tx.id
    );
  END IF;

  IF v_tx.billing_payment_id IS NULL THEN
    -- Caso nunca tenha sido confirmada como paga, apenas marca cancelada/estornada
    UPDATE public.payment_transactions
    SET
      status = 'cancelled',
      provider_status = COALESCE(p_provider_status, provider_status),
      provider_payload = COALESCE(p_provider_payload, provider_payload),
      failure_reason = v_reason,
      last_reconciled_at = NOW()
    WHERE id = v_tx.id;

    RETURN jsonb_build_object(
      'already_refunded', FALSE,
      'transaction_id', v_tx.id,
      'cancelled_before_confirmation', TRUE
    );
  END IF;

  SELECT * INTO v_payment
  FROM public.billing_payments
  WHERE id = v_tx.billing_payment_id
  FOR UPDATE;

  v_refundable := v_payment.amount_cents - v_payment.refunded_amount_cents;
  IF v_refundable <= 0 THEN
    UPDATE public.payment_transactions
    SET status = 'refunded', refunded_at = COALESCE(refunded_at, NOW()), last_reconciled_at = NOW()
    WHERE id = v_tx.id;

    RETURN jsonb_build_object(
      'already_refunded', TRUE,
      'transaction_id', v_tx.id
    );
  END IF;

  v_refund_amount := COALESCE(p_amount_cents, v_refundable);
  IF v_refund_amount <= 0 OR v_refund_amount > v_refundable THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valor de estorno inválido (máximo disponível: % centavos).', v_refundable;
  END IF;

  INSERT INTO public.billing_refunds (
    school_id, billing_payment_id, amount_cents, reason, operator_id
  )
  VALUES (
    v_tx.school_id, v_payment.id, v_refund_amount, v_reason, p_operator_id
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
    v_tx.school_id, v_refund_receipt_number, 'refund', v_payment.id, v_refund_id,
    v_original_receipt.id, v_original_receipt.student_id, v_payment.financial_guardian_id,
    v_refund_amount, v_payment.method,
    COALESCE(v_original_receipt.snapshot, '{}'::jsonb) || jsonb_build_object(
      'refund_reason', v_reason,
      'original_receipt_number', v_original_receipt.receipt_number,
      'refunded_at', NOW(),
      'online_provider', v_tx.provider
    ),
    NOW()
  )
  RETURNING id INTO v_refund_receipt_id;

  UPDATE public.payment_transactions
  SET
    refunded_amount_cents = refunded_amount_cents + v_refund_amount,
    status = CASE
      WHEN refunded_amount_cents + v_refund_amount >= amount_cents THEN 'refunded'::public.online_transaction_status
      ELSE 'partially_refunded'::public.online_transaction_status
    END,
    refunded_at = NOW(),
    provider_status = COALESCE(p_provider_status, provider_status),
    provider_payload = COALESCE(p_provider_payload, provider_payload),
    last_reconciled_at = NOW()
  WHERE id = v_tx.id;

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    v_tx.school_id,
    p_operator_id,
    'ONLINE_PAYMENT_REFUNDED',
    'payment_transactions',
    v_tx.id,
    jsonb_build_object(
      'provider', v_tx.provider,
      'refund_id', v_refund_id,
      'refund_receipt_number', v_refund_receipt_number,
      'amount_cents', v_refund_amount,
      'reason', v_reason
    )
  );

  RETURN jsonb_build_object(
    'already_refunded', FALSE,
    'transaction_id', v_tx.id,
    'refund_id', v_refund_id,
    'refund_receipt_id', v_refund_receipt_id,
    'refund_receipt_number', v_refund_receipt_number,
    'amount_cents', v_refund_amount
  );
END;
$$;

-- 9. RPC SERVER-ONLY: Reconciliação de estados não-pagos (pending/authorized/failed/expired/cancelled)
CREATE OR REPLACE FUNCTION public.reconcile_online_payment_status(
  p_transaction_id UUID,
  p_new_status public.online_transaction_status,
  p_provider_status TEXT DEFAULT NULL,
  p_failure_reason TEXT DEFAULT NULL,
  p_provider_payload JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx RECORD;
BEGIN
  IF NOT public.is_trusted_server_context() THEN
    RAISE EXCEPTION 'FORBIDDEN: Somente o servidor pode reconciliar transações online.';
  END IF;

  IF p_new_status IN ('paid', 'refunded', 'partially_refunded') THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: Use as RPCs dedicadas para confirmação ou estorno.';
  END IF;

  SELECT * INTO v_tx
  FROM public.payment_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Transação online não encontrada.';
  END IF;

  -- Nunca rebaixa transação já paga ou estornada
  IF v_tx.status IN ('paid', 'refunded', 'partially_refunded') THEN
    UPDATE public.payment_transactions
    SET last_reconciled_at = NOW()
    WHERE id = v_tx.id;

    RETURN jsonb_build_object(
      'updated', FALSE,
      'reason', 'ALREADY_SETTLED',
      'status', v_tx.status
    );
  END IF;

  UPDATE public.payment_transactions
  SET
    status = p_new_status,
    provider_status = COALESCE(p_provider_status, provider_status),
    failure_reason = COALESCE(p_failure_reason, failure_reason),
    provider_payload = COALESCE(p_provider_payload, provider_payload),
    last_reconciled_at = NOW()
  WHERE id = v_tx.id;

  RETURN jsonb_build_object(
    'updated', TRUE,
    'transaction_id', v_tx.id,
    'status', p_new_status
  );
END;
$$;

-- 10. Revogação estrita: somente service_role pode executar as RPCs de confirmação/estorno/reconciliação online
REVOKE ALL ON FUNCTION public.confirm_online_payment_transaction(UUID, TIMESTAMPTZ, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_online_payment_transaction(UUID, TIMESTAMPTZ, TEXT, JSONB, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.mark_online_payment_refunded(UUID, TEXT, INTEGER, TEXT, JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_online_payment_refunded(UUID, TEXT, INTEGER, TEXT, JSONB, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.reconcile_online_payment_status(UUID, public.online_transaction_status, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_online_payment_status(UUID, public.online_transaction_status, TEXT, TEXT, JSONB) TO service_role;
