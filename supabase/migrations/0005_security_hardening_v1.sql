-- ============================================================================
-- BalletTicket V2.0 — Migration 0005: Hardening de Seguranca V1 e Agregacoes SQL
-- Nao-destrutiva: preserva integralmente todas as 15 tabelas e dados existentes.
-- ============================================================================

-- 1. Helper para identificar contexto confiavel de servidor (service_role ou conexao direta postgres)
CREATE OR REPLACE FUNCTION public.is_trusted_server_context()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT
    COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR (
      NULLIF(current_setting('request.jwt.claim.role', true), '') IS NULL
      AND session_user IN ('postgres', 'supabase_admin')
    );
$$;

-- 2. Endurecimento da politica de insercao em audit_logs (impede falsificacao de actor_id)
DROP POLICY IF EXISTS "audit_logs_insert_authenticated" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_authenticated" ON public.audit_logs
  FOR INSERT WITH CHECK (
    school_id = public.current_user_school_id()
    AND actor_id = auth.uid()
  );

-- 3. Hardening da RPC sync_event_seats (bloqueia chamadas anon)
CREATE OR REPLACE FUNCTION public.sync_event_seats(p_event_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event RECORD;
  v_actor_school UUID;
  v_inserted INTEGER := 0;
BEGIN
  IF NOT public.is_trusted_server_context() THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Autenticação obrigatória.';
    END IF;
    IF NOT public.is_admin() THEN
      RAISE EXCEPTION 'FORBIDDEN: Apenas administradores podem sincronizar assentos do espetáculo.';
    END IF;
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Espetáculo não encontrado.';
  END IF;

  IF NOT public.is_trusted_server_context() THEN
    v_actor_school := public.current_user_school_id();
    IF v_actor_school IS NULL OR v_event.school_id <> v_actor_school THEN
      RAISE EXCEPTION 'FORBIDDEN: Espetáculo pertence a outra escola.';
    END IF;
  END IF;

  INSERT INTO public.event_seats (event_id, seat_id, sector_id, price_cents, status, blocked_reason)
  SELECT
    v_event.id,
    s.id,
    s.sector_id,
    sec.default_price_cents,
    CASE WHEN s.is_blocked_default THEN 'blocked'::public.seat_status ELSE 'available'::public.seat_status END,
    CASE WHEN s.is_blocked_default THEN 'Bloqueio padrão da planta' ELSE NULL END
  FROM public.seats s
  JOIN public.seating_rows sr ON sr.id = s.seating_row_id
  JOIN public.venue_floors vf ON vf.id = sr.venue_floor_id
  JOIN public.sectors sec ON sec.id = s.sector_id
  WHERE vf.venue_id = v_event.venue_id
    AND s.is_active = TRUE
  ON CONFLICT (event_id, seat_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  UPDATE public.events
  SET capacity = (SELECT COUNT(*) FROM public.event_seats WHERE event_id = v_event.id)
  WHERE id = v_event.id;

  RETURN v_inserted;
END;
$$;

-- 4. Hardening da RPC create_box_office_sale (bloqueia impersonificacao via anon e limita desconto)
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

  -- LOCK PESSIMISTA ORDENADO POR ID (previne race condition e deadlock)
  FOR v_seat IN
    SELECT es.id, es.seat_id, es.status, es.price_cents, s.seat_number, sr.label AS row_label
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
      RAISE EXCEPTION 'SEAT_UNAVAILABLE: Assento %-% não está disponível (status: %).',
        v_seat.row_label, v_seat.seat_number, v_seat.status;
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
    SET status = 'sold', reserved_until = NULL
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

-- 5. Hardening da RPC cancel_sale (bloqueia impersonificacao via anon)
CREATE OR REPLACE FUNCTION public.cancel_sale(
  p_sale_id UUID,
  p_reason TEXT,
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_actor RECORD;
  v_sale RECORD;
  v_released_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_actor_id := auth.uid();
  ELSIF public.is_trusted_server_context() THEN
    v_actor_id := p_actor_id;
  ELSE
    RAISE EXCEPTION 'UNAUTHORIZED: Autenticação obrigatória.';
  END IF;

  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Usuário não identificado.';
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND is_active = TRUE;

  IF NOT FOUND OR v_actor.role::TEXT <> 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administradores podem cancelar vendas.';
  END IF;

  IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 3 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Informe o motivo do cancelamento.';
  END IF;

  SELECT * INTO v_sale
  FROM public.sales
  WHERE id = p_sale_id AND school_id = v_actor.school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Venda não encontrada.';
  END IF;

  IF v_sale.status = 'cancelled' THEN
    RAISE EXCEPTION 'ALREADY_CANCELLED: Esta venda já foi cancelada anteriormente.';
  END IF;

  PERFORM es.id
  FROM public.event_seats es
  JOIN public.sale_items si ON si.event_seat_id = es.id
  WHERE si.sale_id = p_sale_id AND si.status = 'active'
  ORDER BY es.id
  FOR UPDATE OF es;

  UPDATE public.event_seats es
  SET status = 'available'
  FROM public.sale_items si
  WHERE si.event_seat_id = es.id
    AND si.sale_id = p_sale_id
    AND si.status = 'active';

  GET DIAGNOSTICS v_released_count = ROW_COUNT;

  UPDATE public.sale_items
  SET status = 'cancelled'
  WHERE sale_id = p_sale_id AND status = 'active';

  UPDATE public.sales
  SET
    status = 'cancelled',
    cancelled_at = NOW(),
    cancelled_by = v_actor_id,
    cancellation_reason = TRIM(p_reason)
  WHERE id = p_sale_id;

  UPDATE public.payments
  SET
    status = CASE WHEN amount_cents > 0 THEN 'refunded'::public.payment_status ELSE 'cancelled'::public.payment_status END,
    refunded_at = NOW()
  WHERE sale_id = p_sale_id AND status IN ('paid', 'pending');

  INSERT INTO public.audit_logs (
    school_id, actor_id, action, entity_type, entity_id, old_data, new_data
  )
  VALUES (
    v_actor.school_id, v_actor_id, 'SALE_CANCELLED', 'sales', p_sale_id,
    jsonb_build_object('status', 'confirmed', 'total_cents', v_sale.total_cents),
    jsonb_build_object(
      'status', 'cancelled',
      'reason', TRIM(p_reason),
      'released_seats', v_released_count
    )
  );

  RETURN jsonb_build_object(
    'sale_id', p_sale_id,
    'order_number', v_sale.order_number,
    'released_seats', v_released_count
  );
END;
$$;

-- 6. Hardening das funcoes auxiliares de onboarding/teatro (migration 0004)
CREATE OR REPLACE FUNCTION public.create_default_teatro_bangu_venue(p_school_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_venue_id UUID;
  v_floor1_id UUID;
  v_floor2_id UUID;
BEGIN
  IF NOT public.is_trusted_server_context() THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Autenticação obrigatória.';
    END IF;
    IF NOT public.is_admin() OR p_school_id <> public.current_user_school_id() THEN
      RAISE EXCEPTION 'FORBIDDEN: Apenas administradores da própria escola podem criar o teatro padrão.';
    END IF;
  END IF;

  SELECT id INTO v_venue_id
  FROM public.venues
  WHERE school_id = p_school_id AND name = 'Teatro Bangu Shopping'
  LIMIT 1;

  IF v_venue_id IS NOT NULL THEN
    RETURN v_venue_id;
  END IF;

  INSERT INTO public.venues (school_id, name, address, city, state, description, capacity)
  VALUES (
    p_school_id,
    'Teatro Bangu Shopping',
    'Rua Fonseca, 240 — Bangu Shopping',
    'Rio de Janeiro',
    'RJ',
    'Planta base com 1º Piso (Plateia e Camarotes) e 2º Piso (Balcão). Fileiras e assentos configuráveis pelo administrador.',
    0
  )
  RETURNING id INTO v_venue_id;

  INSERT INTO public.venue_floors (
    venue_id, name, floor_number, description, capacity, display_order, layout_metadata
  )
  VALUES (
    v_venue_id,
    '1º Piso — Plateia',
    1,
    'Plateia principal com corredor central, saídas de emergência laterais e camarotes laterais opcionais.',
    0,
    1,
    jsonb_build_object(
      'row_label_position', 'center',
      'top_barrier_label', 'PALCO',
      'bottom_access_label', 'Acesso Plateia',
      'side_exit_label', 'Saída de Emergência'
    )
  )
  RETURNING id INTO v_floor1_id;

  INSERT INTO public.sectors (
    venue_floor_id, name, code, placement, color, default_price_cents, display_order, description
  )
  VALUES
    (v_floor1_id, 'Plateia', 'PLAT', 'main', '#6D2842', 8000, 1, 'Setor principal do 1º Piso'),
    (v_floor1_id, 'Camarote Esquerdo', 'CAM-E', 'left_wing', '#8B5E3C', 10000, 2, 'Camarote lateral esquerdo (opcional)'),
    (v_floor1_id, 'Camarote Direito', 'CAM-D', 'right_wing', '#8B5E3C', 10000, 3, 'Camarote lateral direito (opcional)');

  INSERT INTO public.venue_floors (
    venue_id, name, floor_number, description, capacity, display_order, layout_metadata
  )
  VALUES (
    v_venue_id,
    '2º Piso — Balcão',
    2,
    'Balcão superior com guarda-corpo espelhado, aviso de visão parcial nas primeiras fileiras e cabines de som e luz no fundo.',
    0,
    2,
    jsonb_build_object(
      'row_label_position', 'sides',
      'top_barrier_label', 'Guarda-Corpo Espelhado',
      'bottom_access_label', 'Acesso ao setor balcão por escada',
      'partial_view_notice', 'Assentos das fileiras A e B possuem visão parcial'
    )
  )
  RETURNING id INTO v_floor2_id;

  INSERT INTO public.sectors (
    venue_floor_id, name, code, placement, color, default_price_cents, display_order, description
  )
  VALUES
    (v_floor2_id, 'Balcão', 'BALC', 'main', '#3B5978', 6000, 1, 'Setor principal do 2º Piso');

  RETURN v_venue_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.bootstrap_school_admin(
  p_auth_user_id UUID,
  p_email TEXT,
  p_full_name TEXT,
  p_school_name TEXT DEFAULT 'Escola de Balé',
  p_system_name TEXT DEFAULT 'BalletTicket'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school_id UUID;
BEGIN
  IF NOT public.is_trusted_server_context() THEN
    RAISE EXCEPTION 'FORBIDDEN: bootstrap_school_admin só pode ser executado via SQL administrativo ou service_role.';
  END IF;

  INSERT INTO public.schools (name, system_name)
  VALUES (p_school_name, p_system_name)
  RETURNING id INTO v_school_id;

  INSERT INTO public.users (id, school_id, full_name, email, role, is_active)
  VALUES (p_auth_user_id, v_school_id, p_full_name, p_email, 'admin', TRUE);

  PERFORM public.create_default_teatro_bangu_venue(v_school_id);

  RETURN v_school_id;
END;
$$;

-- 7. RPCs de agregacao SQL (elimina truncamento silencioso de 1.000 linhas do PostgREST)
CREATE OR REPLACE FUNCTION public.get_event_seat_stats(
  p_school_id UUID,
  p_event_id UUID DEFAULT NULL
)
RETURNS TABLE (
  event_id UUID,
  total_seats BIGINT,
  sold_seats BIGINT,
  available_seats BIGINT,
  blocked_seats BIGINT,
  reserved_seats BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_trusted_server_context() THEN
    IF auth.uid() IS NULL OR p_school_id <> public.current_user_school_id() THEN
      RAISE EXCEPTION 'FORBIDDEN: Acesso negado aos indicadores desta escola.';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    e.id AS event_id,
    COUNT(es.id)::BIGINT AS total_seats,
    COUNT(es.id) FILTER (WHERE es.status = 'sold')::BIGINT AS sold_seats,
    COUNT(es.id) FILTER (WHERE es.status = 'available')::BIGINT AS available_seats,
    COUNT(es.id) FILTER (WHERE es.status = 'blocked')::BIGINT AS blocked_seats,
    COUNT(es.id) FILTER (WHERE es.status = 'reserved')::BIGINT AS reserved_seats
  FROM public.events e
  LEFT JOIN public.event_seats es ON es.event_id = e.id
  WHERE e.school_id = p_school_id
    AND (p_event_id IS NULL OR e.id = p_event_id)
  GROUP BY e.id;
END;
$$;

-- 8. Revogacao explicita de PUBLIC e anon; concessao minima necessaria
REVOKE ALL ON FUNCTION public.is_trusted_server_context() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_trusted_server_context() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.sync_event_seats(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_event_seats(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_box_office_sale(
  UUID, UUID[], public.sale_type, public.payment_method, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ, TEXT, TEXT, UUID
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_box_office_sale(
  UUID, UUID[], public.sale_type, public.payment_method, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ, TEXT, TEXT, UUID
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.cancel_sale(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_sale(UUID, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.toggle_event_seat_block(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_event_seat_block(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_default_teatro_bangu_venue(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_default_teatro_bangu_venue(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bootstrap_school_admin(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_school_admin(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.get_event_seat_stats(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_event_seat_stats(UUID, UUID) TO authenticated, service_role;
