-- ============================================================================
-- BalletTicket V2.0 — Fase 7: Integração e Homologação da Bilheteria
-- Migration não-destrutiva: 0012_ticketing_v2_integration.sql
--
-- Regras críticas:
--   1. Preserva 100% das tabelas, RPCs e concorrência da Bilheteria V1.
--   2. Adiciona vínculo OPCIONAL (nullable) com alunos e responsáveis em
--      customers e sales — compradores externos continuam sem vínculo escolar.
--   3. Mantém separação estrita de receitas (bilheteria vs mensalidades).
--   4. Permite ao responsável consultar no Portal somente pedidos de espetáculos
--      explicitamente vinculados a ele ou a seus alunos (RLS).
-- ============================================================================

-- 1. Colunas opcionais (nullable) em customers e sales
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS student_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS guardian_id UUID REFERENCES public.guardians(id) ON DELETE SET NULL;

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS student_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS guardian_id UUID REFERENCES public.guardians(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_customers_school_student
  ON public.customers (school_id, student_id)
  WHERE student_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customers_school_guardian
  ON public.customers (school_id, guardian_id)
  WHERE guardian_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sales_school_student
  ON public.sales (school_id, student_id)
  WHERE student_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sales_school_guardian
  ON public.sales (school_id, guardian_id)
  WHERE guardian_id IS NOT NULL;

-- 2. RPC aditiva para vincular opcionalmente uma venda de bilheteria a aluno/responsável
-- Mantém create_box_office_sale intacta e 100% retrocompatível.
CREATE OR REPLACE FUNCTION public.link_sale_to_school_family(
  p_sale_id UUID,
  p_student_id UUID DEFAULT NULL,
  p_guardian_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_school_id UUID;
  v_sale RECORD;
BEGIN
  IF v_uid IS NULL OR public.current_user_role()::TEXT NOT IN ('admin', 'secretary', 'operator') THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administração, secretaria ou bilheteria podem vincular pedidos.';
  END IF;

  v_school_id := public.current_user_school_id();

  SELECT id, school_id, customer_id INTO v_sale
  FROM public.sales
  WHERE id = p_sale_id AND school_id = v_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Pedido de bilheteria não encontrado.';
  END IF;

  IF p_student_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.students WHERE id = p_student_id AND school_id = v_school_id
    ) THEN
      RAISE EXCEPTION 'NOT_FOUND: Aluno não encontrado nesta escola.';
    END IF;
  END IF;

  IF p_guardian_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.guardians WHERE id = p_guardian_id AND school_id = v_school_id
    ) THEN
      RAISE EXCEPTION 'NOT_FOUND: Responsável não encontrado nesta escola.';
    END IF;
  END IF;

  UPDATE public.sales
  SET
    student_id = p_student_id,
    guardian_id = p_guardian_id
  WHERE id = v_sale.id;

  IF v_sale.customer_id IS NOT NULL AND (p_student_id IS NOT NULL OR p_guardian_id IS NOT NULL) THEN
    UPDATE public.customers
    SET
      student_id = COALESCE(student_id, p_student_id),
      guardian_id = COALESCE(guardian_id, p_guardian_id)
    WHERE id = v_sale.customer_id AND school_id = v_school_id;
  END IF;

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    v_school_id,
    v_uid,
    'SALE_LINKED_TO_SCHOOL_FAMILY',
    'sales',
    v_sale.id,
    jsonb_build_object(
      'student_id', p_student_id,
      'guardian_id', p_guardian_id
    )
  );

  RETURN jsonb_build_object(
    'sale_id', v_sale.id,
    'student_id', p_student_id,
    'guardian_id', p_guardian_id
  );
END;
$$;

-- 3. Políticas RLS adicionais (aditivas) permitindo ao Responsável consultar
-- SOMENTE pedidos de espetáculos vinculados a ele ou a seus alunos no Portal
DROP POLICY IF EXISTS "sales_select_guardian_linked" ON public.sales;
CREATE POLICY "sales_select_guardian_linked" ON public.sales
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      (student_id IS NOT NULL AND public.is_guardian_of_student(student_id))
      OR (
        guardian_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.guardians g
          WHERE g.id = sales.guardian_id AND g.user_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS "sale_items_select_guardian_linked" ON public.sale_items;
CREATE POLICY "sale_items_select_guardian_linked" ON public.sale_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.sales s
      WHERE s.id = sale_items.sale_id
        AND s.school_id = public.current_user_school_id()
        AND (
          (s.student_id IS NOT NULL AND public.is_guardian_of_student(s.student_id))
          OR (
            s.guardian_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.guardians g
              WHERE g.id = s.guardian_id AND g.user_id = auth.uid()
            )
          )
        )
    )
  );

-- 4. Revogação explícita de PUBLIC/anon na nova RPC
REVOKE ALL ON FUNCTION public.link_sale_to_school_family(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_sale_to_school_family(UUID, UUID, UUID) TO authenticated, service_role;
