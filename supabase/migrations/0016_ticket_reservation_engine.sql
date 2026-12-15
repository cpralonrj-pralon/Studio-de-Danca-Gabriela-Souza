-- ============================================================================
-- BalletTicket — Fase 3: Motor de Reservas de 20 Minutos & Inventário Único
-- Migration não-destrutiva: 0016_ticket_reservation_engine.sql
--
-- Regras críticas:
--   1. Reserva individualizada por comprador/sessão com expires_at oficial do
--      PostgreSQL (NOW() + reservation_duration_minutes, padrão 20 minutos).
--   2. Adicionar novos assentos à mesma reserva NÃO reinicia os 20 minutos.
--   3. Controle transacional atômico (tudo ou nada) com SELECT ... ORDER BY es.id
--      FOR UPDATE OF es — elimina race conditions e deadlocks.
--   4. Inventário único: create_box_office_sale (venda presencial) expira
--      reservas vencidas e bloqueia venda de assentos com reserva online ativa.
--   5. ZERO índices parciais baseados em NOW().
-- ============================================================================

-- 1. Tabela principal de reservas temporárias (20 minutos)
CREATE TABLE IF NOT EXISTS public.ticket_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  guardian_id UUID REFERENCES public.guardians(id) ON DELETE SET NULL,
  session_token_hash TEXT NOT NULL,
  idempotency_key TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'in_payment', 'confirmed', 'expired', 'cancelled', 'conflict_refunded')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  payment_started_at TIMESTAMPTZ,
  payment_grace_until TIMESTAMPTZ,
  confirmed_sale_id UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  released_at TIMESTAMPTZ,
  release_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_reservations_event_status
  ON public.ticket_reservations (event_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_ticket_reservations_user_event
  ON public.ticket_reservations (user_id, event_id, status)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ticket_reservations_session_event
  ON public.ticket_reservations (session_token_hash, event_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ticket_reservations_school_idempotency
  ON public.ticket_reservations (school_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2. Assentos vinculados a cada reserva
CREATE TABLE IF NOT EXISTS public.ticket_reservation_seats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES public.ticket_reservations(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  event_seat_id UUID NOT NULL REFERENCES public.event_seats(id) ON DELETE RESTRICT,
  unit_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (unit_price_cents >= 0),
  holder_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ticket_reservation_seats_pair UNIQUE (reservation_id, event_seat_id)
);

CREATE INDEX IF NOT EXISTS idx_ticket_reservation_seats_res
  ON public.ticket_reservation_seats (reservation_id);

CREATE INDEX IF NOT EXISTS idx_ticket_reservation_seats_event_seat
  ON public.ticket_reservation_seats (event_seat_id);

-- 3. Histórico imutável de transições da reserva
CREATE TABLE IF NOT EXISTS public.ticket_reservation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES public.ticket_reservations(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_reservation_history_res
  ON public.ticket_reservation_history (reservation_id, created_at DESC);

-- 4. Referência aditiva da reserva ativa diretamente no inventário event_seats
ALTER TABLE public.event_seats
  ADD COLUMN IF NOT EXISTS active_reservation_id UUID REFERENCES public.ticket_reservations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_event_seats_active_reservation
  ON public.event_seats (active_reservation_id)
  WHERE active_reservation_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_ticket_reservations_updated_at ON public.ticket_reservations;
CREATE TRIGGER trg_ticket_reservations_updated_at
  BEFORE UPDATE ON public.ticket_reservations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. RLS estrito nas tabelas de reserva (mutação exclusiva via RPCs transacionais)
ALTER TABLE public.ticket_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_reservation_seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_reservation_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ticket_reservations_select_authorized" ON public.ticket_reservations;
CREATE POLICY "ticket_reservations_select_authorized" ON public.ticket_reservations
  FOR SELECT USING (
    (user_id IS NOT NULL AND user_id = auth.uid())
    OR (
      school_id = public.current_user_school_id()
      AND public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary', 'finance')
    )
  );

DROP POLICY IF EXISTS "ticket_reservation_seats_select_authorized" ON public.ticket_reservation_seats;
CREATE POLICY "ticket_reservation_seats_select_authorized" ON public.ticket_reservation_seats
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.ticket_reservations tr
      WHERE tr.id = ticket_reservation_seats.reservation_id
        AND (
          (tr.user_id IS NOT NULL AND tr.user_id = auth.uid())
          OR (
            tr.school_id = public.current_user_school_id()
            AND public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary', 'finance')
          )
        )
    )
  );

DROP POLICY IF EXISTS "ticket_reservation_history_select_authorized" ON public.ticket_reservation_history;
CREATE POLICY "ticket_reservation_history_select_authorized" ON public.ticket_reservation_history
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.ticket_reservations tr
      WHERE tr.id = ticket_reservation_history.reservation_id
        AND (
          (tr.user_id IS NOT NULL AND tr.user_id = auth.uid())
          OR (
            tr.school_id = public.current_user_school_id()
            AND public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary', 'finance')
          )
        )
    )
  );

-- ============================================================================
-- 6. RPC: expire_ticket_reservations — libera reservas vencidas com segurança
-- ============================================================================
CREATE OR REPLACE FUNCTION public.expire_ticket_reservations(
  p_event_id UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res RECORD;
  v_expired_count INTEGER := 0;
BEGIN
  FOR v_res IN
    SELECT id, school_id, event_id, status
    FROM public.ticket_reservations
    WHERE (p_event_id IS NULL OR event_id = p_event_id)
      AND (
        (status = 'active' AND expires_at <= NOW())
        OR (status = 'in_payment' AND COALESCE(payment_grace_until, expires_at) <= NOW())
      )
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.ticket_reservations
    SET
      status = 'expired',
      released_at = NOW(),
      release_reason = 'timeout_expired'
    WHERE id = v_res.id;

    UPDATE public.event_seats
    SET
      status = 'available',
      hold_kind = NULL,
      reserved_until = NULL,
      reserved_by_user_id = NULL,
      reserved_session_hash = NULL,
      active_reservation_id = NULL
    WHERE event_id = v_res.event_id
      AND status = 'reserved'
      AND active_reservation_id = v_res.id;

    INSERT INTO public.ticket_reservation_history (
      reservation_id, school_id, event_id, actor_id, action, metadata
    )
    VALUES (
      v_res.id,
      v_res.school_id,
      v_res.event_id,
      NULL,
      'expired',
      jsonb_build_object('previous_status', v_res.status, 'expired_at', NOW())
    );

    v_expired_count := v_expired_count + 1;
  END LOOP;

  -- Higieniza também event_seats órfãos cujo reserved_until já expirou (exceto reserva administrativa)
  UPDATE public.event_seats
  SET
    status = 'available',
    hold_kind = NULL,
    reserved_until = NULL,
    reserved_by_user_id = NULL,
    reserved_session_hash = NULL,
    active_reservation_id = NULL
  WHERE (p_event_id IS NULL OR event_id = p_event_id)
    AND status = 'reserved'
    AND COALESCE(hold_kind, 'online_reservation') <> 'admin_hold'
    AND reserved_until IS NOT NULL
    AND reserved_until <= NOW();

  RETURN v_expired_count;
END;
$$;

-- ============================================================================
-- 7. RPC: reserve_seats — reserva atômica de 20 minutos (tudo ou nada)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.reserve_seats(
  p_event_id UUID,
  p_event_seat_ids UUID[],
  p_session_token_hash TEXT,
  p_reservation_id UUID DEFAULT NULL,
  p_user_id UUID DEFAULT NULL,
  p_guardian_id UUID DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_effective_user_id UUID;
  v_event RECORD;
  v_res RECORD;
  v_unique_ids UUID[];
  v_locked_count INTEGER := 0;
  v_seat RECORD;
  v_reservation_id UUID;
  v_created_at TIMESTAMPTZ;
  v_expires_at TIMESTAMPTZ;
  v_existing_seat_count INTEGER := 0;
  v_new_seat_count INTEGER := 0;
  v_max_tickets INTEGER := 6;
  v_duration_minutes INTEGER := 20;
  v_is_new BOOLEAN := FALSE;
  v_seats_json JSONB;
  v_total_cents INTEGER := 0;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_effective_user_id := auth.uid();
  ELSIF public.is_trusted_server_context() THEN
    v_effective_user_id := p_user_id;
  ELSE
    RAISE EXCEPTION 'UNAUTHORIZED: Sessão inválida para reservar assentos.';
  END IF;

  IF p_session_token_hash IS NULL OR LENGTH(TRIM(p_session_token_hash)) < 16 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Identificador de sessão de compra inválido.';
  END IF;

  -- Ordena e deduplica IDs dos assentos para prevenir deadlocks
  SELECT ARRAY_AGG(DISTINCT x ORDER BY x) INTO v_unique_ids
  FROM UNNEST(p_event_seat_ids) AS x;

  IF v_unique_ids IS NULL OR ARRAY_LENGTH(v_unique_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selecione ao menos um assento para reservar.';
  END IF;

  -- Expira reservas vencidas desta apresentação antes de validar disponibilidade
  PERFORM public.expire_ticket_reservations(p_event_id);

  -- Valida apresentação
  SELECT * INTO v_event
  FROM public.events
  WHERE id = p_event_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Apresentação não encontrada.';
  END IF;

  IF v_event.status::TEXT <> 'open' OR COALESCE(v_event.online_sales_enabled, TRUE) = FALSE THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN: As vendas online não estão abertas para esta apresentação.';
  END IF;

  IF v_event.sales_open_at IS NOT NULL AND NOW() < v_event.sales_open_at THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN: As vendas ainda não foram abertas para esta apresentação.';
  END IF;

  IF v_event.sales_close_at IS NOT NULL AND NOW() >= v_event.sales_close_at THEN
    RAISE EXCEPTION 'EVENT_CLOSED: O período de vendas desta apresentação já foi encerrado.';
  END IF;

  v_max_tickets := COALESCE(v_event.max_tickets_per_order, 6);
  v_duration_minutes := COALESCE(v_event.reservation_duration_minutes, 20);

  -- Verifica se já existe reserva ativa válida para esta sessão ou usuário nesta apresentação
  SELECT * INTO v_res
  FROM public.ticket_reservations
  WHERE event_id = p_event_id
    AND status = 'active'
    AND expires_at > NOW()
    AND (
      (p_reservation_id IS NOT NULL AND id = p_reservation_id)
      OR session_token_hash = p_session_token_hash
      OR (v_effective_user_id IS NOT NULL AND user_id = v_effective_user_id)
    )
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    -- Valida propriedade estrita da reserva existente
    IF v_res.session_token_hash <> p_session_token_hash
      AND (v_effective_user_id IS NULL OR v_res.user_id IS DISTINCT FROM v_effective_user_id) THEN
      RAISE EXCEPTION 'FORBIDDEN: Esta reserva pertence a outra sessão de compra.';
    END IF;
    v_reservation_id := v_res.id;
    v_created_at := v_res.created_at;
    -- REGRA CRÍTICA: NUNCA reinicia os 20 minutos ao adicionar novos assentos!
    v_expires_at := v_res.expires_at;
    v_is_new := FALSE;
  ELSE
    v_is_new := TRUE;
    v_created_at := NOW();
    v_expires_at := v_created_at + make_interval(mins => v_duration_minutes);
  END IF;

  -- LOCK PESSIMISTA ORDENADO POR ID (previne race conditions e deadlocks entre 100+ usuários)
  FOR v_seat IN
    SELECT
      es.id,
      es.status,
      es.hold_kind,
      es.active_reservation_id,
      es.price_cents,
      s.seat_number,
      sr.label AS row_label
    FROM public.event_seats es
    JOIN public.seats s ON s.id = es.seat_id
    JOIN public.seating_rows sr ON sr.id = s.seating_row_id
    WHERE es.event_id = p_event_id
      AND es.id = ANY(v_unique_ids)
    ORDER BY es.id
    FOR UPDATE OF es
  LOOP
    v_locked_count := v_locked_count + 1;

    -- Permite apenas assentos disponíveis ou já pertencentes à mesma reserva ativa do comprador
    IF v_seat.status = 'available' THEN
      v_new_seat_count := v_new_seat_count + 1;
    ELSIF v_seat.status = 'reserved'
      AND NOT v_is_new
      AND v_seat.active_reservation_id = v_reservation_id THEN
      -- Já está reservado por este comprador (idempotente)
      NULL;
    ELSE
      RAISE EXCEPTION 'SEAT_UNAVAILABLE: Assento %-% já está indisponível (status: %).',
        v_seat.row_label, v_seat.seat_number, v_seat.status;
    END IF;
  END LOOP;

  IF v_locked_count <> ARRAY_LENGTH(v_unique_ids, 1) THEN
    RAISE EXCEPTION 'SEAT_NOT_FOUND: Um ou mais assentos não pertencem a esta apresentação.';
  END IF;

  -- Valida limite máximo de ingressos por compra
  IF NOT v_is_new THEN
    SELECT COUNT(*) INTO v_existing_seat_count
    FROM public.ticket_reservation_seats
    WHERE reservation_id = v_reservation_id;
  END IF;

  IF (v_existing_seat_count + v_new_seat_count) > v_max_tickets THEN
    RAISE EXCEPTION 'TICKET_LIMIT_EXCEEDED: Limite máximo de % ingresso(s) por compra nesta apresentação.', v_max_tickets;
  END IF;

  -- Cria a reserva caso seja o primeiro assento
  IF v_is_new THEN
    INSERT INTO public.ticket_reservations (
      school_id,
      event_id,
      user_id,
      guardian_id,
      session_token_hash,
      idempotency_key,
      status,
      created_at,
      expires_at
    )
    VALUES (
      v_event.school_id,
      p_event_id,
      v_effective_user_id,
      p_guardian_id,
      p_session_token_hash,
      NULLIF(TRIM(COALESCE(p_idempotency_key, '')), ''),
      'active',
      v_created_at,
      v_expires_at
    )
    RETURNING id INTO v_reservation_id;
  END IF;

  -- Reserva atomicamente todos os assentos solicitados
  FOR v_seat IN
    SELECT id, price_cents
    FROM public.event_seats
    WHERE event_id = p_event_id AND id = ANY(v_unique_ids)
    ORDER BY id
  LOOP
    UPDATE public.event_seats
    SET
      status = 'reserved',
      hold_kind = 'online_reservation',
      reserved_until = v_expires_at,
      reserved_by_user_id = v_effective_user_id,
      reserved_session_hash = p_session_token_hash,
      active_reservation_id = v_reservation_id
    WHERE id = v_seat.id;

    INSERT INTO public.ticket_reservation_seats (
      reservation_id, event_id, event_seat_id, unit_price_cents
    )
    VALUES (
      v_reservation_id, p_event_id, v_seat.id, v_seat.price_cents
    )
    ON CONFLICT (reservation_id, event_seat_id) DO NOTHING;
  END LOOP;

  INSERT INTO public.ticket_reservation_history (
    reservation_id, school_id, event_id, actor_id, action, metadata
  )
  VALUES (
    v_reservation_id,
    v_event.school_id,
    p_event_id,
    v_effective_user_id,
    CASE WHEN v_is_new THEN 'created' ELSE 'seats_added' END,
    jsonb_build_object(
      'requested_seat_ids', v_unique_ids,
      'expires_at', v_expires_at
    )
  );

  -- Monta snapshot completo retornado ao frontend com relógio oficial do banco
  SELECT
    COALESCE(
      JSONB_AGG(
        JSONB_BUILD_OBJECT(
          'event_seat_id', trs.event_seat_id,
          'unit_price_cents', trs.unit_price_cents,
          'seat_number', s.seat_number,
          'row_label', sr.label,
          'sector_name', sec.name,
          'floor_name', vf.name
        )
        ORDER BY vf.display_order, sr.display_order, s.sort_order
      ),
      '[]'::jsonb
    ),
    COALESCE(SUM(trs.unit_price_cents), 0)
  INTO v_seats_json, v_total_cents
  FROM public.ticket_reservation_seats trs
  JOIN public.event_seats es ON es.id = trs.event_seat_id
  JOIN public.seats s ON s.id = es.seat_id
  JOIN public.seating_rows sr ON sr.id = s.seating_row_id
  JOIN public.sectors sec ON sec.id = es.sector_id
  JOIN public.venue_floors vf ON vf.id = sr.venue_floor_id
  WHERE trs.reservation_id = v_reservation_id;

  RETURN jsonb_build_object(
    'reservation_id', v_reservation_id,
    'event_id', p_event_id,
    'status', 'active',
    'created_at', v_created_at,
    'expires_at', v_expires_at,
    'server_now', NOW(),
    'total_cents', v_total_cents,
    'seats', v_seats_json
  );
END;
$$;

-- ============================================================================
-- 8. RPC: remove_seat_from_reservation — remove 1 assento sem reiniciar timer
-- ============================================================================
CREATE OR REPLACE FUNCTION public.remove_seat_from_reservation(
  p_reservation_id UUID,
  p_event_seat_id UUID,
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
  v_remaining INTEGER := 0;
  v_seats_json JSONB;
  v_total_cents INTEGER := 0;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_effective_user_id := auth.uid();
  ELSIF public.is_trusted_server_context() THEN
    v_effective_user_id := p_user_id;
  ELSE
    RAISE EXCEPTION 'UNAUTHORIZED: Sessão inválida.';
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
    RAISE EXCEPTION 'FORBIDDEN: Você não tem permissão para alterar esta reserva.';
  END IF;

  IF v_res.status <> 'active' THEN
    RAISE EXCEPTION 'CONFLICT: Somente reservas ativas podem ter assentos removidos (status: %).', v_res.status;
  END IF;

  IF v_res.expires_at <= NOW() THEN
    PERFORM public.expire_ticket_reservations(v_res.event_id);
    RAISE EXCEPTION 'RESERVATION_EXPIRED: O tempo da reserva expirou.';
  END IF;

  DELETE FROM public.ticket_reservation_seats
  WHERE reservation_id = v_res.id AND event_seat_id = p_event_seat_id;

  UPDATE public.event_seats
  SET
    status = 'available',
    hold_kind = NULL,
    reserved_until = NULL,
    reserved_by_user_id = NULL,
    reserved_session_hash = NULL,
    active_reservation_id = NULL
  WHERE id = p_event_seat_id
    AND status = 'reserved'
    AND active_reservation_id = v_res.id;

  SELECT COUNT(*) INTO v_remaining
  FROM public.ticket_reservation_seats
  WHERE reservation_id = v_res.id;

  IF v_remaining = 0 THEN
    UPDATE public.ticket_reservations
    SET
      status = 'cancelled',
      released_at = NOW(),
      release_reason = 'all_seats_removed'
    WHERE id = v_res.id;

    INSERT INTO public.ticket_reservation_history (
      reservation_id, school_id, event_id, actor_id, action, metadata
    )
    VALUES (
      v_res.id, v_res.school_id, v_res.event_id, v_effective_user_id, 'cancelled',
      jsonb_build_object('removed_seat_id', p_event_seat_id, 'reason', 'all_seats_removed')
    );

    RETURN jsonb_build_object(
      'reservation_id', v_res.id,
      'status', 'cancelled',
      'server_now', NOW(),
      'total_cents', 0,
      'seats', '[]'::jsonb
    );
  END IF;

  INSERT INTO public.ticket_reservation_history (
    reservation_id, school_id, event_id, actor_id, action, metadata
  )
  VALUES (
    v_res.id, v_res.school_id, v_res.event_id, v_effective_user_id, 'seat_removed',
    jsonb_build_object('removed_seat_id', p_event_seat_id)
  );

  SELECT
    COALESCE(
      JSONB_AGG(
        JSONB_BUILD_OBJECT(
          'event_seat_id', trs.event_seat_id,
          'unit_price_cents', trs.unit_price_cents,
          'seat_number', s.seat_number,
          'row_label', sr.label,
          'sector_name', sec.name,
          'floor_name', vf.name
        )
        ORDER BY vf.display_order, sr.display_order, s.sort_order
      ),
      '[]'::jsonb
    ),
    COALESCE(SUM(trs.unit_price_cents), 0)
  INTO v_seats_json, v_total_cents
  FROM public.ticket_reservation_seats trs
  JOIN public.event_seats es ON es.id = trs.event_seat_id
  JOIN public.seats s ON s.id = es.seat_id
  JOIN public.seating_rows sr ON sr.id = s.seating_row_id
  JOIN public.sectors sec ON sec.id = es.sector_id
  JOIN public.venue_floors vf ON vf.id = sr.venue_floor_id
  WHERE trs.reservation_id = v_res.id;

  RETURN jsonb_build_object(
    'reservation_id', v_res.id,
    'event_id', v_res.event_id,
    'status', 'active',
    'created_at', v_res.created_at,
    'expires_at', v_res.expires_at,
    'server_now', NOW(),
    'total_cents', v_total_cents,
    'seats', v_seats_json
  );
END;
$$;

-- ============================================================================
-- 9. RPC: release_ticket_reservation — cancelamento voluntário ou administrativo
-- ============================================================================
CREATE OR REPLACE FUNCTION public.release_ticket_reservation(
  p_reservation_id UUID,
  p_session_token_hash TEXT DEFAULT NULL,
  p_user_id UUID DEFAULT NULL,
  p_reason TEXT DEFAULT 'user_cancelled'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_effective_user_id UUID;
  v_res RECORD;
  v_is_staff BOOLEAN := FALSE;
  v_released_seats INTEGER := 0;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_effective_user_id := auth.uid();
    v_is_staff := public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary');
  ELSIF public.is_trusted_server_context() THEN
    v_effective_user_id := p_user_id;
    v_is_staff := TRUE;
  ELSE
    RAISE EXCEPTION 'UNAUTHORIZED: Sessão inválida.';
  END IF;

  SELECT * INTO v_res
  FROM public.ticket_reservations
  WHERE id = p_reservation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Reserva não encontrada.';
  END IF;

  IF NOT v_is_staff
    AND COALESCE(v_res.session_token_hash, '') <> COALESCE(p_session_token_hash, '')
    AND (v_effective_user_id IS NULL OR v_res.user_id IS DISTINCT FROM v_effective_user_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Você não tem permissão para cancelar esta reserva.';
  END IF;

  IF v_res.status IN ('cancelled', 'expired') THEN
    RETURN jsonb_build_object(
      'reservation_id', v_res.id,
      'status', v_res.status,
      'released_seats', 0
    );
  END IF;

  IF v_res.status = 'confirmed' THEN
    RAISE EXCEPTION 'CONFLICT: Esta reserva já foi convertida em venda confirmada.';
  END IF;

  UPDATE public.event_seats
  SET
    status = 'available',
    hold_kind = NULL,
    reserved_until = NULL,
    reserved_by_user_id = NULL,
    reserved_session_hash = NULL,
    active_reservation_id = NULL
  WHERE event_id = v_res.event_id
    AND status = 'reserved'
    AND active_reservation_id = v_res.id;

  GET DIAGNOSTICS v_released_seats = ROW_COUNT;

  UPDATE public.ticket_reservations
  SET
    status = 'cancelled',
    released_at = NOW(),
    release_reason = COALESCE(NULLIF(TRIM(p_reason), ''), 'user_cancelled')
  WHERE id = v_res.id;

  INSERT INTO public.ticket_reservation_history (
    reservation_id, school_id, event_id, actor_id, action, metadata
  )
  VALUES (
    v_res.id,
    v_res.school_id,
    v_res.event_id,
    v_effective_user_id,
    'cancelled',
    jsonb_build_object('reason', p_reason, 'released_seats', v_released_seats)
  );

  RETURN jsonb_build_object(
    'reservation_id', v_res.id,
    'status', 'cancelled',
    'released_seats', v_released_seats,
    'server_now', NOW()
  );
END;
$$;

-- ============================================================================
-- 10. INVENTÁRIO ÚNICO: Evolução retrocompatível de create_box_office_sale
-- A bilheteria presencial expira reservas vencidas e NUNCA sobrescreve uma
-- reserva online ativa ou em pagamento.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_box_office_sale(
  p_event_id UUID,
  p_event_seat_ids UUID[],
  p_sale_type public.sale_type DEFAULT 'box_office',
  p_payment_method public.payment_method DEFAULT 'pix',
  p_buyer_name TEXT DEFAULT NULL,
  p_buyer_phone TEXT DEFAULT NULL,
  p_buyer_email TEXT DEFAULT NULL,
  p_discount_cents INTEGER DEFAULT 0,
  p_sold_at TIMESTAMPTZ DEFAULT NULL,
  p_complimentary_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_operator_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_operator_id UUID;
  v_operator RECORD;
  v_event RECORD;
  v_seat RECORD;
  v_unique_ids UUID[];
  v_locked_count INTEGER := 0;
  v_subtotal_cents INTEGER := 0;
  v_effective_discount INTEGER := 0;
  v_total_cents INTEGER := 0;
  v_customer_id UUID := NULL;
  v_sale_id UUID;
  v_sale_item_id UUID;
  v_order_number TEXT;
  v_sold_at TIMESTAMPTZ := COALESCE(p_sold_at, NOW());
  v_effective_method public.payment_method;
  v_ticket_code UUID;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_operator_id := auth.uid();
  ELSIF public.is_trusted_server_context() THEN
    v_operator_id := p_operator_id;
  ELSE
    RAISE EXCEPTION 'UNAUTHORIZED: Autenticação obrigatória.';
  END IF;

  IF v_operator_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Operador não identificado.';
  END IF;

  SELECT * INTO v_operator
  FROM public.users
  WHERE id = v_operator_id AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Perfil de operador inválido ou inativo.';
  END IF;

  IF v_operator.role::TEXT NOT IN ('admin', 'operator', 'secretary') THEN
    RAISE EXCEPTION 'FORBIDDEN: Seu perfil não tem permissão para registrar vendas.';
  END IF;

  SELECT ARRAY_AGG(DISTINCT x ORDER BY x) INTO v_unique_ids
  FROM UNNEST(p_event_seat_ids) AS x;

  IF v_unique_ids IS NULL OR ARRAY_LENGTH(v_unique_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selecione ao menos um assento.';
  END IF;

  IF p_discount_cents < 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Desconto não pode ser negativo.';
  END IF;

  SELECT * INTO v_event
  FROM public.events
  WHERE id = p_event_id AND school_id = v_operator.school_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Espetáculo não encontrado.';
  END IF;

  IF p_sale_type = 'box_office' AND v_event.status NOT IN ('open') THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN: Este espetáculo não está com vendas abertas (status atual: %).', v_event.status;
  END IF;

  IF v_event.status = 'cancelled' THEN
    RAISE EXCEPTION 'EVENT_CANCELLED: Não é possível vender ingressos para um espetáculo cancelado.';
  END IF;

  -- INVENTÁRIO ÚNICO: libera reservas online vencidas antes de tentar bloquear no balcão
  PERFORM public.expire_ticket_reservations(p_event_id);

  -- LOCK PESSIMISTA ORDENADO POR ID (compartilhado com reserve_seats online)
  FOR v_seat IN
    SELECT es.id, es.seat_id, es.status, es.hold_kind, es.price_cents, s.seat_number, sr.label AS row_label
    FROM public.event_seats es
    JOIN public.seats s ON s.id = es.seat_id
    JOIN public.seating_rows sr ON sr.id = s.seating_row_id
    WHERE es.event_id = p_event_id
      AND es.id = ANY(v_unique_ids)
    ORDER BY es.id
    FOR UPDATE OF es
  LOOP
    v_locked_count := v_locked_count + 1;
    IF v_seat.status <> 'available' THEN
      RAISE EXCEPTION 'SEAT_UNAVAILABLE: Assento %-% não está disponível (status: % / %).',
        v_seat.row_label, v_seat.seat_number, v_seat.status, COALESCE(v_seat.hold_kind, 'ocupado');
    END IF;
    v_subtotal_cents := v_subtotal_cents + v_seat.price_cents;
  END LOOP;

  IF v_locked_count <> ARRAY_LENGTH(v_unique_ids, 1) THEN
    RAISE EXCEPTION 'SEAT_NOT_FOUND: Um ou mais assentos selecionados não pertencem a este espetáculo.';
  END IF;

  IF p_sale_type = 'complimentary' THEN
    v_effective_method := 'complimentary';
    v_effective_discount := v_subtotal_cents;
    v_total_cents := 0;
  ELSE
    v_effective_method := p_payment_method;
    v_effective_discount := LEAST(COALESCE(p_discount_cents, 0), v_subtotal_cents);
    v_total_cents := GREATEST(v_subtotal_cents - v_effective_discount, 0);
  END IF;

  IF p_buyer_name IS NOT NULL AND LENGTH(TRIM(p_buyer_name)) > 0 THEN
    IF p_buyer_phone IS NOT NULL AND LENGTH(TRIM(p_buyer_phone)) > 0 THEN
      SELECT id INTO v_customer_id
      FROM public.customers
      WHERE school_id = v_operator.school_id
        AND LOWER(TRIM(full_name)) = LOWER(TRIM(p_buyer_name))
        AND TRIM(COALESCE(phone, '')) = TRIM(p_buyer_phone)
      LIMIT 1;
    END IF;

    IF v_customer_id IS NULL THEN
      INSERT INTO public.customers (school_id, full_name, phone, email)
      VALUES (
        v_operator.school_id,
        TRIM(p_buyer_name),
        NULLIF(TRIM(COALESCE(p_buyer_phone, '')), ''),
        NULLIF(TRIM(COALESCE(p_buyer_email, '')), '')
      )
      RETURNING id INTO v_customer_id;
    END IF;
  END IF;

  v_order_number := 'BT-' || TO_CHAR(v_sold_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY') || '-' || LPAD(NEXTVAL('public.sales_order_seq')::TEXT, 5, '0');

  INSERT INTO public.sales (
    school_id, event_id, customer_id, operator_id, order_number, sale_type, status,
    subtotal_cents, discount_cents, convenience_fee_cents, total_cents, sold_at, notes
  )
  VALUES (
    v_operator.school_id, p_event_id, v_customer_id, v_operator_id, v_order_number, p_sale_type, 'confirmed',
    v_subtotal_cents, v_effective_discount, 0, v_total_cents, v_sold_at, NULLIF(TRIM(COALESCE(p_notes, '')), '')
  )
  RETURNING id INTO v_sale_id;

  FOR v_seat IN
    SELECT es.id, es.seat_id, es.price_cents
    FROM public.event_seats es
    WHERE es.id = ANY(v_unique_ids)
    ORDER BY es.id
  LOOP
    v_ticket_code := gen_random_uuid();

    INSERT INTO public.sale_items (
      sale_id, event_id, event_seat_id, seat_id, unit_price_cents, status, ticket_code, qr_payload
    )
    VALUES (
      v_sale_id, p_event_id, v_seat.id, v_seat.seat_id,
      CASE WHEN p_sale_type = 'complimentary' THEN 0 ELSE v_seat.price_cents END,
      'active',
      v_ticket_code,
      jsonb_build_object(
        'v', 1,
        'order', v_order_number,
        'ticket', v_ticket_code,
        'event_id', p_event_id,
        'seat_id', v_seat.seat_id
      )::TEXT
    )
    RETURNING id INTO v_sale_item_id;

    UPDATE public.event_seats
    SET
      status = 'sold',
      hold_kind = CASE WHEN p_sale_type = 'complimentary' THEN 'complimentary' ELSE NULL END,
      reserved_until = NULL,
      reserved_by_user_id = NULL,
      reserved_session_hash = NULL,
      active_reservation_id = NULL
    WHERE id = v_seat.id;

    IF p_sale_type = 'complimentary' THEN
      INSERT INTO public.complimentary_tickets (
        school_id, sale_id, sale_item_id, event_id, beneficiary_name, reason, authorized_by, reference_value_cents
      )
      VALUES (
        v_operator.school_id, v_sale_id, v_sale_item_id, p_event_id,
        NULLIF(TRIM(COALESCE(p_buyer_name, '')), ''),
        NULLIF(TRIM(COALESCE(p_complimentary_reason, p_notes, '')), ''),
        v_operator_id, v_seat.price_cents
      );
    END IF;
  END LOOP;

  INSERT INTO public.payments (
    sale_id, school_id, method, amount_cents, status, paid_at, notes
  )
  VALUES (
    v_sale_id, v_operator.school_id, v_effective_method, v_total_cents, 'paid', v_sold_at,
    NULLIF(TRIM(COALESCE(p_notes, '')), '')
  );

  INSERT INTO public.audit_logs (
    school_id, actor_id, action, entity_type, entity_id, new_data
  )
  VALUES (
    v_operator.school_id, v_operator_id, 'SALE_CREATED', 'sales', v_sale_id,
    jsonb_build_object(
      'order_number', v_order_number,
      'sale_type', p_sale_type,
      'payment_method', v_effective_method,
      'seat_count', ARRAY_LENGTH(v_unique_ids, 1),
      'discount_cents', v_effective_discount,
      'total_cents', v_total_cents
    )
  );

  RETURN jsonb_build_object(
    'sale_id', v_sale_id,
    'order_number', v_order_number,
    'total_cents', v_total_cents,
    'seat_count', ARRAY_LENGTH(v_unique_ids, 1)
  );
END;
$$;

-- 11. Permissões explícitas nas novas RPCs (revoga PUBLIC e anon)
REVOKE ALL ON FUNCTION public.expire_ticket_reservations(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_ticket_reservations(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.reserve_seats(UUID, UUID[], TEXT, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_seats(UUID, UUID[], TEXT, UUID, UUID, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.remove_seat_from_reservation(UUID, UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_seat_from_reservation(UUID, UUID, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.release_ticket_reservation(UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_ticket_reservation(UUID, TEXT, UUID, TEXT) TO authenticated, service_role;
