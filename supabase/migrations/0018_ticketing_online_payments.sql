-- ============================================================================
-- BalletTicket — Fase 5: Pagamentos Online & Checkout da Bilheteria
-- Migration não-destrutiva: 0018_ticketing_online_payments.sql
--
-- Regras críticas:
--   1. Separação estrita de receitas: bilheteria online grava em
--      ticket_payment_transactions -> sales/sale_items/payments (NUNCA mistura
--      com charges/billing_payments de mensalidades escolares).
--   2. Cálculos 100% server-side em centavos inteiros.
--   3. Extensão técnica curta e limitada durante processamento (in_payment).
--   4. Confirmação EXCLUSIVA pelo servidor (is_trusted_server_context()) via
--      webhook assinado ou reconciliação — navegador nunca confirma venda.
--   5. Compensação pós-expiração: se o pagamento chegar após um assento ter
--      sido liberado e vendido a outro comprador, NUNCA sobrescreve o assento
--      nem emite segundo ingresso — marca conflict_refund_required.
-- ============================================================================

-- 1. Colunas aditivas em sale_items (portador do ingresso + operador do check-in)
ALTER TABLE public.sale_items
  ADD COLUMN IF NOT EXISTS holder_name TEXT,
  ADD COLUMN IF NOT EXISTS checked_in_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

-- 2. Transações de pagamento online da bilheteria (independente de mensalidades)
CREATE TABLE IF NOT EXISTS public.ticket_payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  reservation_id UUID NOT NULL REFERENCES public.ticket_reservations(id) ON DELETE RESTRICT,
  sale_id UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  guardian_id UUID REFERENCES public.guardians(id) ON DELETE SET NULL,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT,
  buyer_phone TEXT,
  buyer_cpf TEXT,
  provider public.online_payment_provider NOT NULL,
  environment public.online_payment_environment NOT NULL DEFAULT 'sandbox',
  method TEXT NOT NULL CHECK (method IN ('pix', 'credit_card', 'debit_card')),
  installments INTEGER NOT NULL DEFAULT 1 CHECK (installments BETWEEN 1 AND 12),
  idempotency_key TEXT NOT NULL,
  external_id TEXT,
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  convenience_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (convenience_fee_cents >= 0),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL DEFAULT 'created' CHECK (
    status IN (
      'created',
      'pending',
      'authorized',
      'paid',
      'failed',
      'expired',
      'cancelled',
      'conflict_refund_required',
      'refunded'
    )
  ),
  pix_qr_code_base64 TEXT,
  pix_copy_paste TEXT,
  pix_expires_at TIMESTAMPTZ,
  checkout_url TEXT,
  card_brand TEXT,
  card_last4 TEXT,
  provider_status TEXT,
  provider_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  failure_reason TEXT,
  confirmed_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  refund_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ticket_payment_tx_idempotency UNIQUE (school_id, idempotency_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ticket_payment_tx_provider_external
  ON public.ticket_payment_transactions (provider, external_id)
  WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ticket_payment_tx_school_status
  ON public.ticket_payment_transactions (school_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ticket_payment_tx_reservation
  ON public.ticket_payment_transactions (reservation_id, created_at DESC);

-- 3. Log idempotente de eventos de webhook da bilheteria
CREATE TABLE IF NOT EXISTS public.ticket_payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID REFERENCES public.schools(id) ON DELETE CASCADE,
  provider public.online_payment_provider NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  external_transaction_id TEXT,
  transaction_id UUID REFERENCES public.ticket_payment_transactions(id) ON DELETE SET NULL,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  processing_status public.webhook_processing_status NOT NULL DEFAULT 'received',
  error_message TEXT,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  CONSTRAINT uq_ticket_payment_events_provider_event UNIQUE (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_ticket_payment_events_school
  ON public.ticket_payment_events (school_id, received_at DESC);

DROP TRIGGER IF EXISTS trg_ticket_payment_tx_updated_at ON public.ticket_payment_transactions;
CREATE TRIGGER trg_ticket_payment_tx_updated_at
  BEFORE UPDATE ON public.ticket_payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. RLS estrito (escrita exclusiva pelo servidor/RPCs)
ALTER TABLE public.ticket_payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_payment_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ticket_payment_tx_select_authorized" ON public.ticket_payment_transactions;
CREATE POLICY "ticket_payment_tx_select_authorized" ON public.ticket_payment_transactions
  FOR SELECT USING (
    (user_id IS NOT NULL AND user_id = auth.uid())
    OR (
      school_id = public.current_user_school_id()
      AND public.current_user_role()::TEXT IN ('admin', 'finance', 'operator', 'secretary')
    )
  );

DROP POLICY IF EXISTS "ticket_payment_events_select_staff" ON public.ticket_payment_events;
CREATE POLICY "ticket_payment_events_select_staff" ON public.ticket_payment_events
  FOR SELECT USING (
    (school_id IS NULL OR school_id = public.current_user_school_id())
    AND public.current_user_role()::TEXT IN ('admin', 'finance')
  );

-- ============================================================================
-- 5. RPC: start_payment_for_reservation — marca in_payment com extensão técnica
-- curta e devolve o valor oficial calculado 100% no banco
-- ============================================================================
CREATE OR REPLACE FUNCTION public.start_payment_for_reservation(
  p_reservation_id UUID,
  p_session_token_hash TEXT,
  p_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_effective_user_id UUID;
  v_res RECORD;
  v_event RECORD;
  v_grace_minutes INTEGER := 5;
  v_grace_until TIMESTAMPTZ;
  v_subtotal_cents INTEGER := 0;
  v_seat_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_effective_user_id := auth.uid();
  ELSIF public.is_trusted_server_context() THEN
    v_effective_user_id := p_user_id;
  ELSE
    RAISE EXCEPTION 'UNAUTHORIZED: Sessão inválida para iniciar pagamento.';
  END IF;

  SELECT * INTO v_res
  FROM public.ticket_reservations
  WHERE id = p_reservation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Reserva não encontrada.';
  END IF;

  IF v_res.session_token_hash <> p_session_token_hash
    AND (v_effective_user_id IS NULL OR v_res.user_id IS DISTINCT FROM v_effective_user_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Esta reserva pertence a outro comprador.';
  END IF;

  IF v_res.status = 'confirmed' THEN
    RAISE EXCEPTION 'CONFLICT: Esta reserva já foi paga e confirmada.';
  END IF;

  IF v_res.status IN ('expired', 'cancelled', 'conflict_refunded') THEN
    RAISE EXCEPTION 'RESERVATION_EXPIRED: Sua reserva não está mais ativa (status: %).', v_res.status;
  END IF;

  -- Verifica validade oficial no banco
  IF v_res.status = 'active' AND v_res.expires_at <= NOW() THEN
    PERFORM public.expire_ticket_reservations(v_res.event_id);
    RAISE EXCEPTION 'RESERVATION_EXPIRED: O prazo de 20 minutos da sua reserva expirou.';
  END IF;

  IF v_res.status = 'in_payment' AND COALESCE(v_res.payment_grace_until, v_res.expires_at) <= NOW() THEN
    PERFORM public.expire_ticket_reservations(v_res.event_id);
    RAISE EXCEPTION 'RESERVATION_EXPIRED: O tempo de processamento do pagamento expirou.';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = v_res.event_id;
  v_grace_minutes := LEAST(GREATEST(COALESCE(v_event.payment_grace_minutes, 5), 1), 10);

  -- Aplica extensão técnica curta APENAS UMA VEZ (nunca permite extensão ilimitada!)
  IF v_res.payment_grace_until IS NOT NULL THEN
    v_grace_until := v_res.payment_grace_until;
  ELSE
    v_grace_until := GREATEST(v_res.expires_at, NOW() + make_interval(mins => v_grace_minutes));
  END IF;

  -- Recalcula total 100% no servidor a partir dos assentos reservados
  SELECT COUNT(*), COALESCE(SUM(unit_price_cents), 0)
  INTO v_seat_count, v_subtotal_cents
  FROM public.ticket_reservation_seats
  WHERE reservation_id = v_res.id;

  IF v_seat_count <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Nenhum assento vinculado a esta reserva.';
  END IF;

  UPDATE public.ticket_reservations
  SET
    status = 'in_payment',
    payment_started_at = COALESCE(payment_started_at, NOW()),
    payment_grace_until = v_grace_until
  WHERE id = v_res.id;

  -- Atualiza hold_kind no mapa para 'in_payment' (Realtime avisa todos os outros compradores)
  UPDATE public.event_seats
  SET
    hold_kind = 'in_payment',
    reserved_until = v_grace_until
  WHERE event_id = v_res.event_id
    AND status = 'reserved'
    AND active_reservation_id = v_res.id;

  INSERT INTO public.ticket_reservation_history (
    reservation_id, school_id, event_id, actor_id, action, metadata
  )
  VALUES (
    v_res.id, v_res.school_id, v_res.event_id, v_effective_user_id, 'payment_started',
    jsonb_build_object(
      'seat_count', v_seat_count,
      'subtotal_cents', v_subtotal_cents,
      'payment_grace_until', v_grace_until
    )
  );

  RETURN jsonb_build_object(
    'reservation_id', v_res.id,
    'school_id', v_res.school_id,
    'event_id', v_res.event_id,
    'event_name', v_event.name,
    'seat_count', v_seat_count,
    'subtotal_cents', v_subtotal_cents,
    'total_cents', v_subtotal_cents,
    'payment_grace_until', v_grace_until,
    'server_now', NOW()
  );
END;
$$;

-- ============================================================================
-- 6. RPC SERVER-ONLY: confirm_online_ticket_order — confirmação idempotente
-- via webhook/reconciliação com detecção de conflito pós-expiração
-- ============================================================================
CREATE OR REPLACE FUNCTION public.confirm_online_ticket_order(
  p_transaction_id UUID,
  p_paid_amount_cents INTEGER DEFAULT NULL,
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
  v_res RECORD;
  v_seat RECORD;
  v_seat_ids UUID[];
  v_conflict_seats TEXT[] := '{}';
  v_customer_id UUID := NULL;
  v_operator_id UUID := NULL;
  v_sale_id UUID;
  v_order_number TEXT;
  v_paid_ts TIMESTAMPTZ := COALESCE(p_paid_at, NOW());
  v_ticket_code UUID;
  v_payment_method public.payment_method;
BEGIN
  IF NOT public.is_trusted_server_context() THEN
    RAISE EXCEPTION 'FORBIDDEN: Somente o servidor pode confirmar pedidos de bilheteria online.';
  END IF;

  SELECT * INTO v_tx
  FROM public.ticket_payment_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Transação de bilheteria não encontrada.';
  END IF;

  -- Idempotência absoluta: já confirmada anteriormente
  IF v_tx.status = 'paid' AND v_tx.sale_id IS NOT NULL THEN
    SELECT order_number INTO v_order_number FROM public.sales WHERE id = v_tx.sale_id;
    RETURN jsonb_build_object(
      'outcome', 'already_confirmed',
      'sale_id', v_tx.sale_id,
      'order_number', v_order_number,
      'refund_required', FALSE
    );
  END IF;

  IF v_tx.status IN ('conflict_refund_required', 'refunded') THEN
    RETURN jsonb_build_object(
      'outcome', v_tx.status,
      'sale_id', NULL,
      'refund_required', v_tx.status = 'conflict_refund_required'
    );
  END IF;

  -- Valida integridade do valor pago
  IF p_paid_amount_cents IS NOT NULL AND p_paid_amount_cents < v_tx.amount_cents THEN
    UPDATE public.ticket_payment_transactions
    SET
      status = 'failed',
      failure_reason = FORMAT('Valor pago (%s) inferior ao valor do pedido (%s).', p_paid_amount_cents, v_tx.amount_cents),
      provider_status = COALESCE(p_provider_status, provider_status),
      provider_payload = COALESCE(p_provider_payload, provider_payload)
    WHERE id = v_tx.id;

    RETURN jsonb_build_object(
      'outcome', 'amount_mismatch',
      'sale_id', NULL,
      'refund_required', TRUE
    );
  END IF;

  SELECT * INTO v_res
  FROM public.ticket_reservations
  WHERE id = v_tx.reservation_id
  FOR UPDATE;

  SELECT ARRAY_AGG(event_seat_id ORDER BY event_seat_id)
  INTO v_seat_ids
  FROM public.ticket_reservation_seats
  WHERE reservation_id = v_res.id;

  IF v_seat_ids IS NULL OR ARRAY_LENGTH(v_seat_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'CONFLICT: Reserva sem assentos associados.';
  END IF;

  -- LOCK PESSIMISTA ORDENADO em todos os assentos da reserva
  FOR v_seat IN
    SELECT
      es.id, es.seat_id, es.status, es.active_reservation_id, es.price_cents,
      s.seat_number, sr.label AS row_label
    FROM public.event_seats es
    JOIN public.seats s ON s.id = es.seat_id
    JOIN public.seating_rows sr ON sr.id = s.seating_row_id
    WHERE es.event_id = v_tx.event_id
      AND es.id = ANY(v_seat_ids)
    ORDER BY es.id
    FOR UPDATE OF es
  LOOP
    -- Assento só pode ser confirmado se ainda pertence a ESTA reserva ou está disponível
    IF NOT (
      v_seat.status = 'available'
      OR (v_seat.status = 'reserved' AND v_seat.active_reservation_id = v_res.id)
    ) THEN
      v_conflict_seats := ARRAY_APPEND(v_conflict_seats, v_seat.row_label || v_seat.seat_number);
    END IF;
  END LOOP;

  -- PROTEÇÃO CRÍTICA (PARTE 8.4): conflito pós-expiração -> NUNCA emite 2º ingresso!
  IF ARRAY_LENGTH(v_conflict_seats, 1) IS NOT NULL AND ARRAY_LENGTH(v_conflict_seats, 1) > 0 THEN
    UPDATE public.ticket_payment_transactions
    SET
      status = 'conflict_refund_required',
      failure_reason = 'Pagamento confirmado após expiração da reserva com assento(s) já ocupado(s): ' || ARRAY_TO_STRING(v_conflict_seats, ', '),
      provider_status = COALESCE(p_provider_status, provider_status),
      provider_payload = COALESCE(p_provider_payload, provider_payload),
      card_brand = COALESCE(p_card_brand, card_brand),
      card_last4 = COALESCE(p_card_last4, card_last4)
    WHERE id = v_tx.id;

    UPDATE public.ticket_reservations
    SET
      status = 'conflict_refunded',
      released_at = COALESCE(released_at, NOW()),
      release_reason = 'late_payment_seat_conflict'
    WHERE id = v_res.id;

    INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
    VALUES (
      v_tx.school_id,
      v_tx.user_id,
      'ONLINE_TICKET_PAYMENT_CONFLICT_REFUND_REQUIRED',
      'ticket_payment_transactions',
      v_tx.id,
      jsonb_build_object(
        'reservation_id', v_res.id,
        'conflict_seats', v_conflict_seats,
        'amount_cents', v_tx.amount_cents,
        'external_id', v_tx.external_id
      )
    );

    RETURN jsonb_build_object(
      'outcome', 'conflict_refund_required',
      'sale_id', NULL,
      'conflict_seats', v_conflict_seats,
      'refund_required', TRUE
    );
  END IF;

  -- Resolve operator_id (usuário comprador ou admin ativo da escola para satisfazer FK sales.operator_id)
  v_operator_id := v_tx.user_id;
  IF v_operator_id IS NULL THEN
    SELECT id INTO v_operator_id
    FROM public.users
    WHERE school_id = v_tx.school_id AND role = 'admin' AND is_active = TRUE
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;

  -- Vincula ou cria customer preservando vínculo opcional com guardian_id
  IF v_tx.guardian_id IS NOT NULL THEN
    SELECT id INTO v_customer_id
    FROM public.customers
    WHERE school_id = v_tx.school_id AND guardian_id = v_tx.guardian_id
    LIMIT 1;
  END IF;

  IF v_customer_id IS NULL THEN
    INSERT INTO public.customers (school_id, full_name, phone, email, guardian_id)
    VALUES (
      v_tx.school_id,
      v_tx.buyer_name,
      v_tx.buyer_phone,
      v_tx.buyer_email,
      v_tx.guardian_id
    )
    RETURNING id INTO v_customer_id;
  END IF;

  v_order_number := 'BT-' || TO_CHAR(v_paid_ts AT TIME ZONE 'America/Sao_Paulo', 'YYYY') || '-' || LPAD(NEXTVAL('public.sales_order_seq')::TEXT, 5, '0');

  INSERT INTO public.sales (
    school_id, event_id, customer_id, operator_id, guardian_id, order_number,
    sale_type, status, subtotal_cents, discount_cents, convenience_fee_cents,
    total_cents, sold_at, notes
  )
  VALUES (
    v_tx.school_id, v_tx.event_id, v_customer_id, v_operator_id, v_tx.guardian_id, v_order_number,
    'online', 'confirmed', v_tx.subtotal_cents, v_tx.discount_cents, v_tx.convenience_fee_cents,
    v_tx.amount_cents, v_paid_ts, 'Venda online via ' || v_tx.provider::TEXT
  )
  RETURNING id INTO v_sale_id;

  -- Gera 1 sale_item (ingresso individual) por assento e marca event_seats como sold
  FOR v_seat IN
    SELECT trs.event_seat_id, trs.unit_price_cents, trs.holder_name, es.seat_id
    FROM public.ticket_reservation_seats trs
    JOIN public.event_seats es ON es.id = trs.event_seat_id
    WHERE trs.reservation_id = v_res.id
    ORDER BY trs.event_seat_id
  LOOP
    v_ticket_code := gen_random_uuid();

    INSERT INTO public.sale_items (
      sale_id, event_id, event_seat_id, seat_id, unit_price_cents, status,
      ticket_code, holder_name, qr_payload
    )
    VALUES (
      v_sale_id, v_tx.event_id, v_seat.event_seat_id, v_seat.seat_id, v_seat.unit_price_cents,
      'active', v_ticket_code, COALESCE(NULLIF(TRIM(v_seat.holder_name), ''), v_tx.buyer_name),
      'BT1.' || v_ticket_code::TEXT
    );

    UPDATE public.event_seats
    SET
      status = 'sold',
      hold_kind = NULL,
      reserved_until = NULL,
      reserved_by_user_id = NULL,
      reserved_session_hash = NULL,
      active_reservation_id = NULL
    WHERE id = v_seat.event_seat_id;
  END LOOP;

  v_payment_method := CASE v_tx.method
    WHEN 'pix' THEN 'pix'::public.payment_method
    WHEN 'credit_card' THEN 'credit_card'::public.payment_method
    WHEN 'debit_card' THEN 'debit_card'::public.payment_method
    ELSE 'other'::public.payment_method
  END;

  INSERT INTO public.payments (
    sale_id, school_id, method, amount_cents, status, paid_at, external_reference, notes
  )
  VALUES (
    v_sale_id, v_tx.school_id, v_payment_method, v_tx.amount_cents, 'paid', v_paid_ts,
    v_tx.external_id, 'Confirmado via provedor ' || v_tx.provider::TEXT
  );

  UPDATE public.ticket_reservations
  SET
    status = 'confirmed',
    confirmed_sale_id = v_sale_id,
    released_at = v_paid_ts,
    release_reason = 'payment_confirmed'
  WHERE id = v_res.id;

  UPDATE public.ticket_payment_transactions
  SET
    status = 'paid',
    sale_id = v_sale_id,
    confirmed_at = v_paid_ts,
    provider_status = COALESCE(p_provider_status, provider_status),
    provider_payload = COALESCE(p_provider_payload, provider_payload),
    card_brand = COALESCE(p_card_brand, card_brand),
    card_last4 = COALESCE(p_card_last4, card_last4)
  WHERE id = v_tx.id;

  -- Conclui admissão da Fila Virtual (se houver) para liberar vaga ao próximo comprador
  IF v_tx.user_id IS NOT NULL THEN
    UPDATE public.virtual_queue_admissions vqa
    SET status = 'completed', released_at = v_paid_ts, release_reason = 'order_confirmed'
    FROM public.virtual_queue_entries vqe
    WHERE vqa.entry_id = vqe.id
      AND vqe.event_id = v_tx.event_id
      AND vqe.user_id = v_tx.user_id
      AND vqa.status = 'active';

    UPDATE public.virtual_queue_entries
    SET status = 'completed'
    WHERE event_id = v_tx.event_id
      AND user_id = v_tx.user_id
      AND status = 'admitted';
  END IF;

  INSERT INTO public.ticket_reservation_history (
    reservation_id, school_id, event_id, actor_id, action, metadata
  )
  VALUES (
    v_res.id, v_tx.school_id, v_tx.event_id, v_tx.user_id, 'confirmed',
    jsonb_build_object('sale_id', v_sale_id, 'order_number', v_order_number, 'transaction_id', v_tx.id)
  );

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    v_tx.school_id,
    v_tx.user_id,
    'ONLINE_TICKET_SALE_CONFIRMED',
    'sales',
    v_sale_id,
    jsonb_build_object(
      'order_number', v_order_number,
      'transaction_id', v_tx.id,
      'provider', v_tx.provider,
      'method', v_tx.method,
      'amount_cents', v_tx.amount_cents,
      'seat_count', ARRAY_LENGTH(v_seat_ids, 1)
    )
  );

  RETURN jsonb_build_object(
    'outcome', 'confirmed',
    'sale_id', v_sale_id,
    'order_number', v_order_number,
    'seat_count', ARRAY_LENGTH(v_seat_ids, 1),
    'refund_required', FALSE
  );
END;
$$;

-- 7. Permissões explícitas
REVOKE ALL ON FUNCTION public.start_payment_for_reservation(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_payment_for_reservation(UUID, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.confirm_online_ticket_order(UUID, INTEGER, TIMESTAMPTZ, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_online_ticket_order(UUID, INTEGER, TIMESTAMPTZ, TEXT, JSONB, TEXT, TEXT) TO service_role;
