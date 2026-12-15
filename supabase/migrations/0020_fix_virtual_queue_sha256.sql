-- ============================================================================
-- BalletTicket — Hotfix: Contexto service_role moderno + Sorteio SHA-256 nativo
-- Migration não-destrutiva: 0020_fix_virtual_queue_sha256.sql
--
-- Corrige dois pontos de compatibilidade no Supabase atual:
--   1. `is_trusted_server_context()`: no PostgREST v12+ e nas chaves novas
--      `sb_secret_*`, o papel `service_role` vem em `request.jwt.claims->>'role'`
--      e/ou `current_setting('role', true) = 'service_role'` (não apenas em
--      `request.jwt.claim.role`). Sem isso, RPCs chamadas via service_role
--      retornavam UNAUTHORIZED.
--   2. `assign_queue_positions()`: troca `gen_random_bytes`/`digest` (pgcrypto
--      no schema `extensions`) pelas funções nativas do PostgreSQL (`pg_catalog`):
--      `gen_random_uuid()` e `sha256(bytea)`.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_trusted_server_context()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT
    COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR COALESCE((NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), '') = 'service_role'
    OR COALESCE(current_setting('role', true), '') = 'service_role'
    OR (
      NULLIF(current_setting('request.jwt.claim.role', true), '') IS NULL
      AND NULLIF(current_setting('request.jwt.claims', true), '') IS NULL
      AND COALESCE(current_setting('role', true), 'none') IN ('none', 'postgres', 'supabase_admin')
      AND session_user IN ('postgres', 'supabase_admin')
    );
$$;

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
