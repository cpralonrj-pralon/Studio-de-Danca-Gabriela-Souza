-- ============================================================================
-- BalletTicket — Fase 6: Ingressos Digitais, QR Code Seguro e Portaria
-- Migration não-destrutiva: 0019_digital_tickets_and_validation.sql
--
-- Regras críticas:
--   1. Reutiliza integralmente public.sale_items (ticket_code UUID UNIQUE,
--      checked_in_at, checked_in_by, holder_name).
--   2. Cria public.ticket_validation_logs para auditoria completa da portaria.
--   3. RPC transacional validate_ticket_checkin usa FOR UPDATE para impedir
--      dupla entrada concorrente e só permite revalidação via admin_override
--      explicitamente justificado e auditado.
-- ============================================================================

-- 1. Logs de validação / controle de acesso na portaria
CREATE TABLE IF NOT EXISTS public.ticket_validation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  event_id UUID REFERENCES public.events(id) ON DELETE SET NULL,
  sale_id UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  sale_item_id UUID REFERENCES public.sale_items(id) ON DELETE SET NULL,
  ticket_code_input TEXT NOT NULL,
  validator_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  result TEXT NOT NULL CHECK (
    result IN (
      'valid',
      'already_used',
      'cancelled',
      'invalid_signature',
      'not_found',
      'wrong_event',
      'admin_override'
    )
  ),
  notes TEXT,
  validated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_validation_logs_school_date
  ON public.ticket_validation_logs (school_id, validated_at DESC);

CREATE INDEX IF NOT EXISTS idx_ticket_validation_logs_item
  ON public.ticket_validation_logs (sale_item_id, validated_at DESC)
  WHERE sale_item_id IS NOT NULL;

ALTER TABLE public.ticket_validation_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ticket_validation_logs_select_staff" ON public.ticket_validation_logs;
CREATE POLICY "ticket_validation_logs_select_staff" ON public.ticket_validation_logs
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary')
  );

-- 2. RPC transacional de controle de acesso na portaria (com lock FOR UPDATE anti-reuso)
CREATE OR REPLACE FUNCTION public.validate_ticket_checkin(
  p_ticket_code UUID,
  p_event_id UUID DEFAULT NULL,
  p_admin_override BOOLEAN DEFAULT FALSE,
  p_override_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_school_id UUID;
  v_item RECORD;
  v_seat_info RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Autenticação obrigatória para validar ingressos.';
  END IF;

  v_role := public.current_user_role()::TEXT;
  IF v_role NOT IN ('admin', 'operator', 'secretary') THEN
    RAISE EXCEPTION 'FORBIDDEN: Seu perfil não tem permissão para controle de acesso na portaria.';
  END IF;

  v_school_id := public.current_user_school_id();

  -- Lock pessimista no item do ingresso para impedir dupla leitura simultânea
  SELECT
    si.id,
    si.sale_id,
    si.event_id,
    si.seat_id,
    si.status AS item_status,
    si.ticket_code,
    si.holder_name,
    si.checked_in_at,
    s.school_id,
    s.order_number,
    s.status AS sale_status,
    ev.name AS event_name,
    ev.event_date,
    ev.event_time,
    ev.venue_name_snapshot
  INTO v_item
  FROM public.sale_items si
  JOIN public.sales s ON s.id = si.sale_id
  JOIN public.events ev ON ev.id = si.event_id
  WHERE si.ticket_code = p_ticket_code
    AND s.school_id = v_school_id
  FOR UPDATE OF si;

  IF NOT FOUND THEN
    INSERT INTO public.ticket_validation_logs (
      school_id, event_id, ticket_code_input, validator_id, result, notes
    )
    VALUES (
      v_school_id, p_event_id, p_ticket_code::TEXT, v_uid, 'not_found',
      'Código não localizado nesta escola.'
    );

    RETURN jsonb_build_object(
      'valid', FALSE,
      'result', 'not_found',
      'message', 'Ingresso não encontrado para esta escola.'
    );
  END IF;

  SELECT
    st.seat_number,
    sr.label AS row_label,
    sec.name AS sector_name,
    vf.name AS floor_name
  INTO v_seat_info
  FROM public.seats st
  JOIN public.seating_rows sr ON sr.id = st.seating_row_id
  JOIN public.sectors sec ON sec.id = st.sector_id
  JOIN public.venue_floors vf ON vf.id = sr.venue_floor_id
  WHERE st.id = v_item.seat_id;

  -- Verifica se o ingresso pertence ao espetáculo selecionado na portaria
  IF p_event_id IS NOT NULL AND v_item.event_id <> p_event_id THEN
    INSERT INTO public.ticket_validation_logs (
      school_id, event_id, sale_id, sale_item_id, ticket_code_input, validator_id, result, notes
    )
    VALUES (
      v_school_id, v_item.event_id, v_item.sale_id, v_item.id, p_ticket_code::TEXT, v_uid,
      'wrong_event', 'Ingresso pertence a outro espetáculo/apresentação.'
    );

    RETURN jsonb_build_object(
      'valid', FALSE,
      'result', 'wrong_event',
      'message', 'Este ingresso pertence a outra apresentação: ' || v_item.event_name,
      'event_name', v_item.event_name,
      'order_number', v_item.order_number
    );
  END IF;

  -- Verifica se o pedido ou item foi cancelado (nunca valida ingresso cancelado)
  IF v_item.sale_status <> 'confirmed' OR v_item.item_status <> 'active' THEN
    INSERT INTO public.ticket_validation_logs (
      school_id, event_id, sale_id, sale_item_id, ticket_code_input, validator_id, result, notes
    )
    VALUES (
      v_school_id, v_item.event_id, v_item.sale_id, v_item.id, p_ticket_code::TEXT, v_uid,
      'cancelled', 'Pedido ou ingresso cancelado.'
    );

    RETURN jsonb_build_object(
      'valid', FALSE,
      'result', 'cancelled',
      'message', 'Ingresso CANCELADO — entrada não autorizada.',
      'order_number', v_item.order_number
    );
  END IF;

  -- Verifica se o ingresso já foi utilizado
  IF v_item.checked_in_at IS NOT NULL THEN
    IF p_admin_override = TRUE THEN
      IF v_role <> 'admin' THEN
        RAISE EXCEPTION 'FORBIDDEN: Apenas administradores podem realizar revalidação excepcional auditada.';
      END IF;
      IF p_override_reason IS NULL OR LENGTH(TRIM(p_override_reason)) < 5 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Informe o motivo da revalidação administrativa (mín. 5 caracteres).';
      END IF;

      INSERT INTO public.ticket_validation_logs (
        school_id, event_id, sale_id, sale_item_id, ticket_code_input, validator_id, result, notes
      )
      VALUES (
        v_school_id, v_item.event_id, v_item.sale_id, v_item.id, p_ticket_code::TEXT, v_uid,
        'admin_override', TRIM(p_override_reason)
      );

      INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
      VALUES (
        v_school_id, v_uid, 'TICKET_CHECKIN_ADMIN_OVERRIDE', 'sale_items', v_item.id,
        jsonb_build_object(
          'ticket_code', v_item.ticket_code,
          'previous_checked_in_at', v_item.checked_in_at,
          'reason', TRIM(p_override_reason)
        )
      );

      RETURN jsonb_build_object(
        'valid', TRUE,
        'result', 'admin_override',
        'message', 'Revalidação administrativa auditada autorizada.',
        'order_number', v_item.order_number,
        'event_name', v_item.event_name,
        'holder_name', v_item.holder_name,
        'floor_name', v_seat_info.floor_name,
        'sector_name', v_seat_info.sector_name,
        'row_label', v_seat_info.row_label,
        'seat_number', v_seat_info.seat_number,
        'checked_in_at', v_item.checked_in_at
      );
    END IF;

    INSERT INTO public.ticket_validation_logs (
      school_id, event_id, sale_id, sale_item_id, ticket_code_input, validator_id, result, notes
    )
    VALUES (
      v_school_id, v_item.event_id, v_item.sale_id, v_item.id, p_ticket_code::TEXT, v_uid,
      'already_used', 'Tentativa de reutilização de ingresso já validado.'
    );

    RETURN jsonb_build_object(
      'valid', FALSE,
      'result', 'already_used',
      'message', 'Ingresso JÁ UTILIZADO anteriormente — bloqueado.',
      'order_number', v_item.order_number,
      'event_name', v_item.event_name,
      'holder_name', v_item.holder_name,
      'floor_name', v_seat_info.floor_name,
      'sector_name', v_seat_info.sector_name,
      'row_label', v_seat_info.row_label,
      'seat_number', v_seat_info.seat_number,
      'checked_in_at', v_item.checked_in_at
    );
  END IF;

  -- Check-in válido e inédito!
  UPDATE public.sale_items
  SET
    checked_in_at = NOW(),
    checked_in_by = v_uid
  WHERE id = v_item.id;

  INSERT INTO public.ticket_validation_logs (
    school_id, event_id, sale_id, sale_item_id, ticket_code_input, validator_id, result, notes
  )
  VALUES (
    v_school_id, v_item.event_id, v_item.sale_id, v_item.id, p_ticket_code::TEXT, v_uid,
    'valid', 'Entrada validada com sucesso na portaria.'
  );

  RETURN jsonb_build_object(
    'valid', TRUE,
    'result', 'valid',
    'message', 'ENTRADA LIBERADA — ingresso válido!',
    'order_number', v_item.order_number,
    'event_name', v_item.event_name,
    'holder_name', v_item.holder_name,
    'floor_name', v_seat_info.floor_name,
    'sector_name', v_seat_info.sector_name,
    'row_label', v_seat_info.row_label,
    'seat_number', v_seat_info.seat_number,
    'checked_in_at', NOW()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_ticket_checkin(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_ticket_checkin(UUID, UUID, BOOLEAN, TEXT) TO authenticated, service_role;
