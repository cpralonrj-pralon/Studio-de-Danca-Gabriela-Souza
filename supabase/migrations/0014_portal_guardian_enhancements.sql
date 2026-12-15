-- ============================================================================
-- BalletTicket — Fase 1: Portal do Responsável Completo
-- Migration não-destrutiva: 0014_portal_guardian_enhancements.sql
--
-- Regras críticas:
--   1. Reutiliza integralmente guardians, student_guardians, students,
--      attendance_records, enrollments, charges, sales e sale_items.
--   2. Adiciona fluxo auditado de solicitações de alterações sensíveis
--      (guardian_change_requests) sujeitas à aprovação da secretaria.
--   3. Garante índice rápido para histórico de frequência por aluno no Portal.
-- ============================================================================

-- 1. Enum de status para solicitações cadastrais do Portal
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'guardian_change_request_status') THEN
    CREATE TYPE public.guardian_change_request_status AS ENUM (
      'pending',
      'approved',
      'rejected'
    );
  END IF;
END
$$;

-- 2. Tabela de solicitações de alteração cadastral enviadas pelo responsável
CREATE TABLE IF NOT EXISTS public.guardian_change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  guardian_id UUID NOT NULL REFERENCES public.guardians(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('guardian', 'student')),
  student_id UUID REFERENCES public.students(id) ON DELETE CASCADE,
  requested_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT,
  status public.guardian_change_request_status NOT NULL DEFAULT 'pending',
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_guardian_change_request_target CHECK (
    (target_type = 'guardian' AND student_id IS NULL)
    OR (target_type = 'student' AND student_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_guardian_change_requests_school_status
  ON public.guardian_change_requests (school_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_guardian_change_requests_guardian
  ON public.guardian_change_requests (school_id, guardian_id, created_at DESC);

-- Índice para acelerar consultas de frequência do aluno no Portal
CREATE INDEX IF NOT EXISTS idx_attendance_records_school_student_date
  ON public.attendance_records (school_id, student_id, attendance_date DESC);

DROP TRIGGER IF EXISTS trg_guardian_change_requests_updated_at ON public.guardian_change_requests;
CREATE TRIGGER trg_guardian_change_requests_updated_at
  BEFORE UPDATE ON public.guardian_change_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. RLS estrito em guardian_change_requests
ALTER TABLE public.guardian_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "guardian_change_requests_select_authorized" ON public.guardian_change_requests;
CREATE POLICY "guardian_change_requests_select_authorized" ON public.guardian_change_requests
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.is_school_manager()
      OR EXISTS (
        SELECT 1 FROM public.guardians g
        WHERE g.id = guardian_change_requests.guardian_id
          AND g.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "guardian_change_requests_insert_own" ON public.guardian_change_requests;
CREATE POLICY "guardian_change_requests_insert_own" ON public.guardian_change_requests
  FOR INSERT WITH CHECK (
    school_id = public.current_user_school_id()
    AND EXISTS (
      SELECT 1 FROM public.guardians g
      WHERE g.id = guardian_change_requests.guardian_id
        AND g.user_id = auth.uid()
        AND g.school_id = public.current_user_school_id()
    )
    AND (
      student_id IS NULL
      OR public.is_guardian_of_student(student_id)
    )
  );

DROP POLICY IF EXISTS "guardian_change_requests_update_manager" ON public.guardian_change_requests;
CREATE POLICY "guardian_change_requests_update_manager" ON public.guardian_change_requests
  FOR UPDATE USING (
    school_id = public.current_user_school_id()
    AND public.is_school_manager()
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.is_school_manager()
  );

-- 4. RPC transacional para a secretaria aprovar ou rejeitar uma solicitação cadastral
CREATE OR REPLACE FUNCTION public.review_guardian_change_request(
  p_request_id UUID,
  p_decision TEXT,
  p_review_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_school_id UUID;
  v_req RECORD;
  v_fields JSONB;
BEGIN
  IF v_uid IS NULL OR NOT public.is_school_manager() THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administradores e secretaria podem revisar solicitações do portal.';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Decisão inválida (use approved ou rejected).';
  END IF;

  v_school_id := public.current_user_school_id();

  SELECT * INTO v_req
  FROM public.guardian_change_requests
  WHERE id = p_request_id AND school_id = v_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Solicitação não encontrada.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'CONFLICT: Esta solicitação já foi revisada anteriormente.';
  END IF;

  v_fields := COALESCE(v_req.requested_fields, '{}'::jsonb);

  IF p_decision = 'approved' THEN
    IF v_req.target_type = 'guardian' THEN
      UPDATE public.guardians
      SET
        full_name = COALESCE(NULLIF(TRIM(v_fields->>'full_name'), ''), full_name),
        cpf = CASE WHEN v_fields ? 'cpf' THEN NULLIF(TRIM(v_fields->>'cpf'), '') ELSE cpf END,
        email = CASE WHEN v_fields ? 'email' THEN NULLIF(TRIM(v_fields->>'email'), '') ELSE email END,
        phone = CASE WHEN v_fields ? 'phone' THEN NULLIF(TRIM(v_fields->>'phone'), '') ELSE phone END,
        whatsapp = CASE WHEN v_fields ? 'whatsapp' THEN NULLIF(TRIM(v_fields->>'whatsapp'), '') ELSE whatsapp END,
        address = CASE WHEN v_fields ? 'address' THEN NULLIF(TRIM(v_fields->>'address'), '') ELSE address END
      WHERE id = v_req.guardian_id AND school_id = v_school_id;
    ELSIF v_req.target_type = 'student' AND v_req.student_id IS NOT NULL THEN
      UPDATE public.students
      SET
        full_name = COALESCE(NULLIF(TRIM(v_fields->>'full_name'), ''), full_name),
        birth_date = CASE
          WHEN v_fields ? 'birth_date' AND NULLIF(TRIM(v_fields->>'birth_date'), '') IS NOT NULL
          THEN (v_fields->>'birth_date')::DATE
          ELSE birth_date
        END,
        phone = CASE WHEN v_fields ? 'phone' THEN NULLIF(TRIM(v_fields->>'phone'), '') ELSE phone END,
        email = CASE WHEN v_fields ? 'email' THEN NULLIF(TRIM(v_fields->>'email'), '') ELSE email END,
        address = CASE WHEN v_fields ? 'address' THEN NULLIF(TRIM(v_fields->>'address'), '') ELSE address END
      WHERE id = v_req.student_id AND school_id = v_school_id;
    END IF;
  END IF;

  UPDATE public.guardian_change_requests
  SET
    status = p_decision::public.guardian_change_request_status,
    reviewed_by = v_uid,
    reviewed_at = NOW(),
    review_notes = NULLIF(TRIM(COALESCE(p_review_notes, '')), '')
  WHERE id = v_req.id;

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    v_school_id,
    v_uid,
    CASE WHEN p_decision = 'approved' THEN 'GUARDIAN_CHANGE_REQUEST_APPROVED' ELSE 'GUARDIAN_CHANGE_REQUEST_REJECTED' END,
    'guardian_change_requests',
    v_req.id,
    jsonb_build_object(
      'target_type', v_req.target_type,
      'student_id', v_req.student_id,
      'guardian_id', v_req.guardian_id,
      'requested_fields', v_fields,
      'review_notes', p_review_notes
    )
  );

  RETURN jsonb_build_object('id', v_req.id, 'status', p_decision);
END;
$$;

REVOKE ALL ON FUNCTION public.review_guardian_change_request(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_guardian_change_request(UUID, TEXT, TEXT) TO authenticated, service_role;
