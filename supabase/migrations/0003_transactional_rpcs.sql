-- ============================================================================
-- BalletTicket — Migration 0003: RPCs Transacionais e Protecao de Concorrencia
-- ============================================================================

-- 1. Sincroniza o inventario event_seats a partir da planta do teatro do espetaculo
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
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administradores podem sincronizar assentos do espetáculo.';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Espetáculo não encontrado.';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_actor_school := public.current_user_school_id();
    IF v_event.school_id <> v_actor_school THEN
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

  -- Atualiza capacidade do evento com a contagem real de assentos vinculados
  UPDATE public.events
  SET capacity = (SELECT COUNT(*) FROM public.event_seats WHERE event_id = v_event.id)
  WHERE id = v_event.id;

  RETURN v_inserted;
END;
$$;

-- 2. Venda atomica de bilheteria / historica / cortesia com protecao contra concorrencia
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
  v_total_cents INTEGER := 0;
  v_customer_id UUID := NULL;
  v_sale_id UUID;
  v_sale_item_id UUID;
  v_order_number TEXT;
  v_sold_at TIMESTAMPTZ := COALESCE(p_sold_at, NOW());
  v_effective_method public.payment_method;
  v_ticket_code UUID;
BEGIN
  -- Identifica operador autenticado (ou parametro explicito em execucoes de teste service-role)
  v_operator_id := COALESCE(auth.uid(), p_operator_id);
  IF v_operator_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Operador não identificado.';
  END IF;

  SELECT * INTO v_operator
  FROM public.users
  WHERE id = v_operator_id AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Perfil de operador inválido ou inativo.';
  END IF;

  IF v_operator.role NOT IN ('admin', 'operator') THEN
    RAISE EXCEPTION 'FORBIDDEN: Seu perfil não tem permissão para registrar vendas.';
  END IF;

  -- Remove duplicatas no array de entrada e ordena para evitar deadlock
  SELECT ARRAY_AGG(DISTINCT x ORDER BY x) INTO v_unique_ids
  FROM UNNEST(p_event_seat_ids) AS x;

  IF v_unique_ids IS NULL OR ARRAY_LENGTH(v_unique_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selecione ao menos um assento.';
  END IF;

  IF p_discount_cents < 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Desconto não pode ser negativo.';
  END IF;

  -- Valida espetaculo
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

  -- Regras de valores para cortesia vs venda paga
  IF p_sale_type = 'complimentary' THEN
    v_effective_method := 'complimentary';
    v_total_cents := 0;
  ELSE
    v_effective_method := p_payment_method;
    v_total_cents := GREATEST(v_subtotal_cents - COALESCE(p_discount_cents, 0), 0);
  END IF;

  -- Vincula ou cria comprador quando informado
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

  -- Gera numero de pedido unico
  v_order_number := 'BT-' || TO_CHAR(v_sold_at, 'YYYY') || '-' || LPAD(NEXTVAL('public.sales_order_seq')::TEXT, 5, '0');

  -- Cria venda
  INSERT INTO public.sales (
    school_id,
    event_id,
    customer_id,
    operator_id,
    order_number,
    sale_type,
    status,
    subtotal_cents,
    discount_cents,
    convenience_fee_cents,
    total_cents,
    sold_at,
    notes
  )
  VALUES (
    v_operator.school_id,
    p_event_id,
    v_customer_id,
    v_operator_id,
    v_order_number,
    p_sale_type,
    'confirmed',
    v_subtotal_cents,
    CASE WHEN p_sale_type = 'complimentary' THEN v_subtotal_cents ELSE COALESCE(p_discount_cents, 0) END,
    0,
    v_total_cents,
    v_sold_at,
    NULLIF(TRIM(COALESCE(p_notes, '')), '')
  )
  RETURNING id INTO v_sale_id;

  -- Insere itens e marca assentos como vendidos
  FOR v_seat IN
    SELECT es.id, es.seat_id, es.price_cents
    FROM public.event_seats es
    WHERE es.id = ANY(v_unique_ids)
    ORDER BY es.id
  LOOP
    v_ticket_code := gen_random_uuid();

    INSERT INTO public.sale_items (
      sale_id,
      event_id,
      event_seat_id,
      seat_id,
      unit_price_cents,
      status,
      ticket_code,
      qr_payload
    )
    VALUES (
      v_sale_id,
      p_event_id,
      v_seat.id,
      v_seat.seat_id,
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
        school_id,
        sale_id,
        sale_item_id,
        event_id,
        beneficiary_name,
        reason,
        authorized_by,
        reference_value_cents
      )
      VALUES (
        v_operator.school_id,
        v_sale_id,
        v_sale_item_id,
        p_event_id,
        NULLIF(TRIM(COALESCE(p_buyer_name, '')), ''),
        NULLIF(TRIM(COALESCE(p_complimentary_reason, p_notes, '')), ''),
        v_operator_id,
        v_seat.price_cents
      );
    END IF;
  END LOOP;

  -- Registra pagamento
  INSERT INTO public.payments (
    sale_id,
    school_id,
    method,
    amount_cents,
    status,
    paid_at,
    notes
  )
  VALUES (
    v_sale_id,
    v_operator.school_id,
    v_effective_method,
    v_total_cents,
    'paid',
    v_sold_at,
    NULLIF(TRIM(COALESCE(p_notes, '')), '')
  );

  -- Registra auditoria
  INSERT INTO public.audit_logs (
    school_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    new_data
  )
  VALUES (
    v_operator.school_id,
    v_operator_id,
    'SALE_CREATED',
    'sales',
    v_sale_id,
    jsonb_build_object(
      'order_number', v_order_number,
      'sale_type', p_sale_type,
      'payment_method', v_effective_method,
      'seat_count', ARRAY_LENGTH(v_unique_ids, 1),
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

-- 3. Cancelamento atomico de venda (nunca exclui registro; libera assentos com seguranca)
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
  v_actor_id := COALESCE(auth.uid(), p_actor_id);
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Usuário não identificado.';
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND is_active = TRUE;

  IF NOT FOUND OR v_actor.role <> 'admin' THEN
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

  -- Trava os event_seats relacionados antes de liberar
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
    school_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    old_data,
    new_data
  )
  VALUES (
    v_actor.school_id,
    v_actor_id,
    'SALE_CANCELLED',
    'sales',
    p_sale_id,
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

-- 4. Bloqueio/desbloqueio individual de assento em um espetaculo (apenas admin)
CREATE OR REPLACE FUNCTION public.toggle_event_seat_block(
  p_event_seat_id UUID,
  p_block BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS public.seat_status
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seat RECORD;
  v_school_id UUID;
  v_new_status public.seat_status;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administradores podem bloquear ou desbloquear assentos.';
  END IF;

  v_school_id := public.current_user_school_id();

  SELECT es.*, e.school_id
  INTO v_seat
  FROM public.event_seats es
  JOIN public.events e ON e.id = es.event_id
  WHERE es.id = p_event_seat_id
  FOR UPDATE OF es;

  IF NOT FOUND OR v_seat.school_id <> v_school_id THEN
    RAISE EXCEPTION 'NOT_FOUND: Assento do espetáculo não encontrado.';
  END IF;

  IF v_seat.status = 'sold' THEN
    RAISE EXCEPTION 'SEAT_SOLD: Não é possível alterar o bloqueio de um assento já vendido.';
  END IF;

  v_new_status := CASE WHEN p_block THEN 'blocked'::public.seat_status ELSE 'available'::public.seat_status END;

  UPDATE public.event_seats
  SET
    status = v_new_status,
    blocked_reason = CASE WHEN p_block THEN NULLIF(TRIM(COALESCE(p_reason, 'Bloqueado pela administração')), '') ELSE NULL END
  WHERE id = p_event_seat_id;

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, old_data, new_data)
  VALUES (
    v_school_id,
    auth.uid(),
    CASE WHEN p_block THEN 'SEAT_BLOCKED' ELSE 'SEAT_UNBLOCKED' END,
    'event_seats',
    p_event_seat_id,
    jsonb_build_object('status', v_seat.status),
    jsonb_build_object('status', v_new_status, 'reason', p_reason)
  );

  RETURN v_new_status;
END;
$$;
