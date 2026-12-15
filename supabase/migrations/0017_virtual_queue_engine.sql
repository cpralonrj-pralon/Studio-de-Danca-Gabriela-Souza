-- ============================================================================
-- BalletTicket — Fase 4: Fila Virtual e Sala de Espera
-- Migration não-destrutiva: 0017_virtual_queue_engine.sql
--
-- Regras críticas:
--   1. Fila virtual independente do motor de reservas (controla admissão ao
--      ambiente de compra; o motor de reservas controla os assentos).
--   2. Presentes antes da abertura (waiting_room) recebem posições por sorteio
--      criptográfico auditável (sha256(seed || entry_id)) — independe de F5.
--   3. Entradas após a abertura entram estritamente no final da fila (FIFO),
--      sem alterar nenhuma posição já atribuída.
--   4. Uma única entrada ativa por (queue_id, identity_key) — previne
--      multiplicação artificial de chances e preserva posição na reconexão.
--   5. Toda ação relevante (sorteio, lotes, pausas, expirações) é auditada em
--      public.virtual_queue_events.
-- ============================================================================

-- 1. Configuração da Fila Virtual por apresentação (1:1 com events)
CREATE TABLE IF NOT EXISTS public.virtual_queues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  event_id UUID NOT NULL UNIQUE REFERENCES public.events(id) ON DELETE CASCADE,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  waiting_room_minutes_before INTEGER NOT NULL DEFAULT 30 CHECK (waiting_room_minutes_before BETWEEN 5 AND 180),
  sales_open_at TIMESTAMPTZ,
  sales_close_at TIMESTAMPTZ,
  batch_size INTEGER NOT NULL DEFAULT 25 CHECK (batch_size BETWEEN 1 AND 500),
  max_concurrent_buyers INTEGER NOT NULL DEFAULT 50 CHECK (max_concurrent_buyers BETWEEN 1 AND 1000),
  admission_ttl_minutes INTEGER NOT NULL DEFAULT 25 CHECK (admission_ttl_minutes BETWEEN 5 AND 90),
  max_tickets_per_purchase INTEGER NOT NULL DEFAULT 6 CHECK (max_tickets_per_purchase BETWEEN 1 AND 20),
  require_auth BOOLEAN NOT NULL DEFAULT TRUE,
  is_paused BOOLEAN NOT NULL DEFAULT FALSE,
  lottery_executed_at TIMESTAMPTZ,
  lottery_seed_hash TEXT,
  last_batch_number INTEGER NOT NULL DEFAULT 0,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_virtual_queues_school_enabled
  ON public.virtual_queues (school_id, is_enabled);

-- 2. Entradas individuais na sala de espera / fila (anti-duplicidade via identity_key)
CREATE TABLE IF NOT EXISTS public.virtual_queue_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id UUID NOT NULL REFERENCES public.virtual_queues(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  identity_key TEXT NOT NULL,
  session_token_hash TEXT NOT NULL,
  entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  entered_before_open BOOLEAN NOT NULL DEFAULT FALSE,
  assigned_position INTEGER,
  status TEXT NOT NULL DEFAULT 'waiting_room' CHECK (
    status IN ('waiting_room', 'queued', 'admitted', 'completed', 'expired', 'left')
  ),
  token_jti UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_virtual_queue_entries_identity UNIQUE (queue_id, identity_key)
);

CREATE INDEX IF NOT EXISTS idx_virtual_queue_entries_queue_pos
  ON public.virtual_queue_entries (queue_id, status, assigned_position ASC);

CREATE INDEX IF NOT EXISTS idx_virtual_queue_entries_user
  ON public.virtual_queue_entries (user_id, event_id)
  WHERE user_id IS NOT NULL;

-- 3. Admissões liberadas para entrada na bilheteria
CREATE TABLE IF NOT EXISTS public.virtual_queue_admissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id UUID NOT NULL REFERENCES public.virtual_queues(id) ON DELETE CASCADE,
  entry_id UUID NOT NULL REFERENCES public.virtual_queue_entries(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  batch_number INTEGER NOT NULL DEFAULT 1,
  admitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'completed', 'expired', 'released')
  ),
  released_at TIMESTAMPTZ,
  release_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_virtual_queue_admissions_queue_status
  ON public.virtual_queue_admissions (queue_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_virtual_queue_admissions_entry
  ON public.virtual_queue_admissions (entry_id, status);

-- 4. Trilha imutável de auditoria da fila virtual
CREATE TABLE IF NOT EXISTS public.virtual_queue_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id UUID NOT NULL REFERENCES public.virtual_queues(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_virtual_queue_events_queue_created
  ON public.virtual_queue_events (queue_id, created_at DESC);

-- Triggers updated_at
DROP TRIGGER IF EXISTS trg_virtual_queues_updated_at ON public.virtual_queues;
CREATE TRIGGER trg_virtual_queues_updated_at
  BEFORE UPDATE ON public.virtual_queues
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_virtual_queue_entries_updated_at ON public.virtual_queue_entries;
CREATE TRIGGER trg_virtual_queue_entries_updated_at
  BEFORE UPDATE ON public.virtual_queue_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_virtual_queue_admissions_updated_at ON public.virtual_queue_admissions;
CREATE TRIGGER trg_virtual_queue_admissions_updated_at
  BEFORE UPDATE ON public.virtual_queue_admissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. RLS estrito nas 4 tabelas da fila (mutações exclusivas via RPCs)
ALTER TABLE public.virtual_queues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.virtual_queue_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.virtual_queue_admissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.virtual_queue_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "virtual_queues_select_public" ON public.virtual_queues;
CREATE POLICY "virtual_queues_select_public" ON public.virtual_queues
  FOR SELECT USING (
    is_enabled = TRUE
    OR (
      school_id = public.current_user_school_id()
      AND public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary')
    )
  );

DROP POLICY IF EXISTS "virtual_queues_manage_admin" ON public.virtual_queues;
CREATE POLICY "virtual_queues_manage_admin" ON public.virtual_queues
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin());

DROP POLICY IF EXISTS "virtual_queue_entries_select_authorized" ON public.virtual_queue_entries;
CREATE POLICY "virtual_queue_entries_select_authorized" ON public.virtual_queue_entries
  FOR SELECT USING (
    (user_id IS NOT NULL AND user_id = auth.uid())
    OR (
      school_id = public.current_user_school_id()
      AND public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary')
    )
  );

DROP POLICY IF EXISTS "virtual_queue_admissions_select_authorized" ON public.virtual_queue_admissions;
CREATE POLICY "virtual_queue_admissions_select_authorized" ON public.virtual_queue_admissions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.virtual_queue_entries e
      WHERE e.id = virtual_queue_admissions.entry_id
        AND (
          (e.user_id IS NOT NULL AND e.user_id = auth.uid())
          OR (
            e.school_id = public.current_user_school_id()
            AND public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary')
          )
        )
    )
  );

DROP POLICY IF EXISTS "virtual_queue_events_select_staff" ON public.virtual_queue_events;
CREATE POLICY "virtual_queue_events_select_staff" ON public.virtual_queue_events
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary')
  );

-- ============================================================================
-- 6. RPC: expire_queue_admissions — encerra acessos vencidos e libera vagas
-- ============================================================================
CREATE OR REPLACE FUNCTION public.expire_queue_admissions(
  p_event_id UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_adm RECORD;
  v_count INTEGER := 0;
BEGIN
  FOR v_adm IN
    SELECT id, queue_id, entry_id, school_id, event_id
    FROM public.virtual_queue_admissions
    WHERE (p_event_id IS NULL OR event_id = p_event_id)
      AND status = 'active'
      AND expires_at <= NOW()
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.virtual_queue_admissions
    SET status = 'expired', released_at = NOW(), release_reason = 'admission_ttl_expired'
    WHERE id = v_adm.id;

    UPDATE public.virtual_queue_entries
    SET status = 'expired'
    WHERE id = v_adm.entry_id AND status = 'admitted';

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- ============================================================================
-- 7. RPC: assign_queue_positions — sorteio criptográfico auditável na abertura
-- ============================================================================
CREATE OR REPLACE FUNCTION public.assign_queue_positions(
  p_queue_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_queue RECORD;
  v_seed TEXT;
  v_seed_hash TEXT;
  v_assigned_count INTEGER := 0;
BEGIN
  SELECT * INTO v_queue
  FROM public.virtual_queues
  WHERE id = p_queue_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Fila virtual não encontrada.';
  END IF;

  -- Idempotência: sorteio inicial ocorre uma única vez na abertura
  IF v_queue.lottery_executed_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'queue_id', v_queue.id,
      'already_executed', TRUE,
      'lottery_executed_at', v_queue.lottery_executed_at,
      'lottery_seed_hash', v_queue.lottery_seed_hash
    );
  END IF;

  IF v_queue.sales_open_at IS NOT NULL AND NOW() < v_queue.sales_open_at THEN
    RETURN jsonb_build_object(
      'queue_id', v_queue.id,
      'already_executed', FALSE,
      'waiting_for_open', TRUE
    );
  END IF;

  -- Semente criptográfica auditável usando funções nativas do PostgreSQL (pg_catalog)
  v_seed := replace(gen_random_uuid()::TEXT || gen_random_uuid()::TEXT, '-', '');
  v_seed_hash := encode(sha256(convert_to(v_seed, 'UTF8')), 'hex');

  -- Sorteio justo para TODOS os presentes na sala de espera antes da abertura
  WITH ranked AS (
    SELECT
      id,
      ROW_NUMBER() OVER (
        ORDER BY encode(sha256(convert_to(v_seed || ':' || id::TEXT, 'UTF8')), 'hex') ASC
      ) AS new_pos
    FROM public.virtual_queue_entries
    WHERE queue_id = v_queue.id
      AND status = 'waiting_room'
      AND entered_before_open = TRUE
  )
  UPDATE public.virtual_queue_entries e
  SET
    assigned_position = r.new_pos,
    status = 'queued'
  FROM ranked r
  WHERE e.id = r.id;

  GET DIAGNOSTICS v_assigned_count = ROW_COUNT;

  UPDATE public.virtual_queues
  SET
    lottery_executed_at = NOW(),
    lottery_seed_hash = v_seed_hash
  WHERE id = v_queue.id;

  INSERT INTO public.virtual_queue_events (
    queue_id, school_id, event_id, actor_id, event_type, metadata
  )
  VALUES (
    v_queue.id,
    v_queue.school_id,
    v_queue.event_id,
    auth.uid(),
    'lottery_executed',
    jsonb_build_object(
      'seed_hash', v_seed_hash,
      'assigned_waiting_room_count', v_assigned_count,
      'executed_at', NOW()
    )
  );

  RETURN jsonb_build_object(
    'queue_id', v_queue.id,
    'already_executed', FALSE,
    'assigned_count', v_assigned_count,
    'lottery_seed_hash', v_seed_hash
  );
END;
$$;

-- ============================================================================
-- 8. RPC: create_queue_entry — entrada sem duplicidade e reconexão preservada
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_queue_entry(
  p_event_id UUID,
  p_identity_key TEXT,
  p_session_token_hash TEXT,
  p_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_queue RECORD;
  v_entry RECORD;
  v_effective_user_id UUID;
  v_before_open BOOLEAN := FALSE;
  v_next_pos INTEGER;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_effective_user_id := auth.uid();
  ELSIF public.is_trusted_server_context() THEN
    v_effective_user_id := p_user_id;
  ELSE
    RAISE EXCEPTION 'UNAUTHORIZED: Sessão inválida para entrar na fila.';
  END IF;

  SELECT * INTO v_queue
  FROM public.virtual_queues
  WHERE event_id = p_event_id
  FOR UPDATE;

  IF NOT FOUND OR v_queue.is_enabled = FALSE THEN
    RETURN jsonb_build_object(
      'queue_enabled', FALSE,
      'status', 'bypass',
      'server_now', NOW()
    );
  END IF;

  IF v_queue.sales_close_at IS NOT NULL AND NOW() >= v_queue.sales_close_at THEN
    RETURN jsonb_build_object(
      'queue_enabled', TRUE,
      'queue_id', v_queue.id,
      'status', 'sales_closed',
      'server_now', NOW()
    );
  END IF;

  -- Expira admissões vencidas antes de consultar
  PERFORM public.expire_queue_admissions(p_event_id);

  -- Verifica se já existe entrada para esta identidade (RECONEXÃO SEM DUPLICAR!)
  SELECT * INTO v_entry
  FROM public.virtual_queue_entries
  WHERE queue_id = v_queue.id
    AND identity_key = p_identity_key
  FOR UPDATE;

  IF FOUND THEN
    -- Se expirou ou saiu e as vendas continuam abertas, permite reentrada no final da fila
    IF v_entry.status IN ('expired', 'left') THEN
      v_before_open := v_queue.sales_open_at IS NOT NULL AND NOW() < v_queue.sales_open_at;
      IF NOT v_before_open THEN
        IF v_queue.lottery_executed_at IS NULL THEN
          PERFORM public.assign_queue_positions(v_queue.id);
        END IF;
        SELECT COALESCE(MAX(assigned_position), 0) + 1 INTO v_next_pos
        FROM public.virtual_queue_entries
        WHERE queue_id = v_queue.id;

        UPDATE public.virtual_queue_entries
        SET
          status = 'queued',
          assigned_position = v_next_pos,
          entered_before_open = FALSE,
          session_token_hash = p_session_token_hash,
          token_jti = gen_random_uuid(),
          last_heartbeat_at = NOW()
        WHERE id = v_entry.id
        RETURNING * INTO v_entry;
      ELSE
        UPDATE public.virtual_queue_entries
        SET
          status = 'waiting_room',
          assigned_position = NULL,
          entered_before_open = TRUE,
          session_token_hash = p_session_token_hash,
          last_heartbeat_at = NOW()
        WHERE id = v_entry.id
        RETURNING * INTO v_entry;
      END IF;
    ELSE
      -- Preserva posição e admissão na reconexão!
      UPDATE public.virtual_queue_entries
      SET last_heartbeat_at = NOW()
      WHERE id = v_entry.id;
    END IF;
  ELSE
    v_before_open := v_queue.sales_open_at IS NOT NULL AND NOW() < v_queue.sales_open_at;

    IF v_before_open THEN
      INSERT INTO public.virtual_queue_entries (
        queue_id, school_id, event_id, user_id, identity_key, session_token_hash,
        entered_before_open, assigned_position, status
      )
      VALUES (
        v_queue.id, v_queue.school_id, p_event_id, v_effective_user_id, p_identity_key,
        p_session_token_hash, TRUE, NULL, 'waiting_room'
      )
      RETURNING * INTO v_entry;
    ELSE
      IF v_queue.lottery_executed_at IS NULL THEN
        PERFORM public.assign_queue_positions(v_queue.id);
      END IF;

      SELECT COALESCE(MAX(assigned_position), 0) + 1 INTO v_next_pos
      FROM public.virtual_queue_entries
      WHERE queue_id = v_queue.id;

      INSERT INTO public.virtual_queue_entries (
        queue_id, school_id, event_id, user_id, identity_key, session_token_hash,
        entered_before_open, assigned_position, status
      )
      VALUES (
        v_queue.id, v_queue.school_id, p_event_id, v_effective_user_id, p_identity_key,
        p_session_token_hash, FALSE, v_next_pos, 'queued'
      )
      RETURNING * INTO v_entry;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'queue_enabled', TRUE,
    'queue_id', v_queue.id,
    'entry_id', v_entry.id,
    'token_jti', v_entry.token_jti,
    'status', v_entry.status,
    'assigned_position', v_entry.assigned_position,
    'entered_before_open', v_entry.entered_before_open,
    'sales_open_at', v_queue.sales_open_at,
    'is_paused', v_queue.is_paused,
    'server_now', NOW()
  );
END;
$$;

-- ============================================================================
-- 9. RPC: admit_queue_batch — liberação gradual respeitando capacidade simultânea
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admit_queue_batch(
  p_queue_id UUID,
  p_max_to_admit INTEGER DEFAULT NULL,
  p_actor_id UUID DEFAULT NULL,
  p_force_when_paused BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_queue RECORD;
  v_active_count INTEGER := 0;
  v_available_slots INTEGER := 0;
  v_batch_limit INTEGER := 0;
  v_next_batch INTEGER := 1;
  v_entry RECORD;
  v_admitted_count INTEGER := 0;
  v_expires_at TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_queue
  FROM public.virtual_queues
  WHERE id = p_queue_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Fila virtual não encontrada.';
  END IF;

  IF v_queue.is_enabled = FALSE THEN
    RETURN jsonb_build_object('queue_id', v_queue.id, 'admitted_count', 0, 'reason', 'disabled');
  END IF;

  PERFORM public.expire_queue_admissions(v_queue.event_id);

  IF v_queue.sales_open_at IS NOT NULL AND NOW() < v_queue.sales_open_at THEN
    RETURN jsonb_build_object('queue_id', v_queue.id, 'admitted_count', 0, 'reason', 'before_open');
  END IF;

  IF v_queue.sales_close_at IS NOT NULL AND NOW() >= v_queue.sales_close_at THEN
    RETURN jsonb_build_object('queue_id', v_queue.id, 'admitted_count', 0, 'reason', 'sales_closed');
  END IF;

  -- Executa sorteio inicial automaticamente caso ainda não tenha ocorrido
  IF v_queue.lottery_executed_at IS NULL THEN
    PERFORM public.assign_queue_positions(v_queue.id);
  END IF;

  IF v_queue.is_paused = TRUE AND p_force_when_paused = FALSE THEN
    RETURN jsonb_build_object('queue_id', v_queue.id, 'admitted_count', 0, 'reason', 'paused');
  END IF;

  SELECT COUNT(*) INTO v_active_count
  FROM public.virtual_queue_admissions
  WHERE queue_id = v_queue.id
    AND status = 'active'
    AND expires_at > NOW();

  v_available_slots := GREATEST(v_queue.max_concurrent_buyers - v_active_count, 0);
  v_batch_limit := LEAST(COALESCE(p_max_to_admit, v_queue.batch_size), v_available_slots);

  IF v_batch_limit <= 0 THEN
    RETURN jsonb_build_object(
      'queue_id', v_queue.id,
      'admitted_count', 0,
      'active_buyers', v_active_count,
      'max_concurrent_buyers', v_queue.max_concurrent_buyers
    );
  END IF;

  v_next_batch := v_queue.last_batch_number + 1;
  v_expires_at := NOW() + make_interval(mins => v_queue.admission_ttl_minutes);

  FOR v_entry IN
    SELECT id
    FROM public.virtual_queue_entries
    WHERE queue_id = v_queue.id
      AND status = 'queued'
      AND assigned_position IS NOT NULL
    ORDER BY assigned_position ASC
    LIMIT v_batch_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.virtual_queue_entries
    SET status = 'admitted'
    WHERE id = v_entry.id;

    INSERT INTO public.virtual_queue_admissions (
      queue_id, entry_id, school_id, event_id, batch_number, admitted_at, expires_at, status
    )
    VALUES (
      v_queue.id, v_entry.id, v_queue.school_id, v_queue.event_id,
      v_next_batch, NOW(), v_expires_at, 'active'
    );

    v_admitted_count := v_admitted_count + 1;
  END LOOP;

  IF v_admitted_count > 0 THEN
    UPDATE public.virtual_queues
    SET last_batch_number = v_next_batch
    WHERE id = v_queue.id;

    INSERT INTO public.virtual_queue_events (
      queue_id, school_id, event_id, actor_id, event_type, metadata
    )
    VALUES (
      v_queue.id,
      v_queue.school_id,
      v_queue.event_id,
      COALESCE(auth.uid(), p_actor_id),
      'batch_admitted',
      jsonb_build_object(
        'batch_number', v_next_batch,
        'admitted_count', v_admitted_count,
        'active_after', v_active_count + v_admitted_count,
        'max_concurrent_buyers', v_queue.max_concurrent_buyers
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'queue_id', v_queue.id,
    'batch_number', v_next_batch,
    'admitted_count', v_admitted_count,
    'active_buyers', v_active_count + v_admitted_count,
    'max_concurrent_buyers', v_queue.max_concurrent_buyers
  );
END;
$$;

-- ============================================================================
-- 10. RPC: release_queue_admission — libera vaga ao concluir ou abandonar compra
-- ============================================================================
CREATE OR REPLACE FUNCTION public.release_queue_admission(
  p_admission_id UUID,
  p_reason TEXT DEFAULT 'completed',
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_adm RECORD;
  v_new_status TEXT;
BEGIN
  SELECT * INTO v_adm
  FROM public.virtual_queue_admissions
  WHERE id = p_admission_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Admissão não encontrada.';
  END IF;

  IF v_adm.status <> 'active' THEN
    RETURN jsonb_build_object('admission_id', v_adm.id, 'status', v_adm.status);
  END IF;

  v_new_status := CASE WHEN p_reason = 'completed' THEN 'completed' ELSE 'released' END;

  UPDATE public.virtual_queue_admissions
  SET status = v_new_status, released_at = NOW(), release_reason = p_reason
  WHERE id = v_adm.id;

  UPDATE public.virtual_queue_entries
  SET status = CASE WHEN p_reason = 'completed' THEN 'completed' ELSE 'left' END
  WHERE id = v_adm.entry_id;

  INSERT INTO public.virtual_queue_events (
    queue_id, school_id, event_id, actor_id, event_type, metadata
  )
  VALUES (
    v_adm.queue_id,
    v_adm.school_id,
    v_adm.event_id,
    COALESCE(auth.uid(), p_actor_id),
    'admission_released',
    jsonb_build_object('admission_id', v_adm.id, 'reason', p_reason)
  );

  RETURN jsonb_build_object('admission_id', v_adm.id, 'status', v_new_status);
END;
$$;

-- 11. Permissões explícitas (revoga PUBLIC e anon)
REVOKE ALL ON FUNCTION public.expire_queue_admissions(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_queue_admissions(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.assign_queue_positions(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_queue_positions(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_queue_entry(UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_queue_entry(UUID, TEXT, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admit_queue_batch(UUID, INTEGER, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admit_queue_batch(UUID, INTEGER, UUID, BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.release_queue_admission(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_queue_admission(UUID, TEXT, UUID) TO authenticated, service_role;
