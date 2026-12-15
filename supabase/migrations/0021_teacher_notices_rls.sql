-- ============================================================================
-- BalletTicket — Quadro de Avisos do Professor (RLS defesa em profundidade)
-- Migration não-destrutiva: 0021_teacher_notices_rls.sql
--
-- Permite que professores consultem via RLS os avisos que eles próprios
-- criaram em `public.notifications`, preservando o isolamento estrito dos
-- responsáveis (cada responsável continua vendo SOMENTE avisos vinculados
-- aos seus alunos ou comunicados gerais da própria escola).
-- ============================================================================

DROP POLICY IF EXISTS "notifications_select_authorized" ON public.notifications;
CREATE POLICY "notifications_select_authorized" ON public.notifications
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary', 'communication')
      OR (
        public.current_user_role()::TEXT = 'teacher'
        AND created_by = auth.uid()
      )
      OR (
        guardian_id IS NULL
        AND trigger_kind = 'school_announcement'
      )
      OR EXISTS (
        SELECT 1 FROM public.guardians g
        WHERE g.id = notifications.guardian_id
          AND g.user_id = auth.uid()
      )
    )
  );
