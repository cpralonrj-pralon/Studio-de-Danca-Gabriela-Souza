-- ============================================================================
-- BalletTicket V2.0 — Fase 5: Comunicação Automatizada e Portal dos Responsáveis
-- Migration não-destrutiva: 0010_communications_and_portal.sql
--
-- Regras críticas:
--   1. Régua padrão configurável (D-5, D0, D+3, D+7, D+15 e pós-pagamento).
--   2. Controle rigoroso contra duplicidade via dedup_key único por escola.
--   3. Interrupção automática de cobranças quando a cobrança é paga/cancelada.
--   4. Preferências de comunicação LGPD gerenciáveis pelo próprio responsável.
--   5. WhatsApp exclusivamente via API oficial (Meta Cloud API / provedor autorizado).
--   6. Isolamento estrito RLS no Portal (/portal/*).
-- ============================================================================

-- 1. Enums do domínio de comunicação
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_channel') THEN
    CREATE TYPE public.notification_channel AS ENUM (
      'email',
      'whatsapp',
      'portal'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_trigger_kind') THEN
    CREATE TYPE public.notification_trigger_kind AS ENUM (
      'enrollment_confirmed',
      'charge_issued',
      'due_reminder_before',
      'due_today',
      'overdue_notice',
      'payment_confirmed',
      'receipt_sent',
      'school_announcement'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_delivery_status') THEN
    CREATE TYPE public.notification_delivery_status AS ENUM (
      'queued',
      'sent',
      'failed',
      'skipped',
      'cancelled'
    );
  END IF;
END
$$;

-- 2. Templates e regras da régua de comunicação
CREATE TABLE IF NOT EXISTS public.notification_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  trigger_kind public.notification_trigger_kind NOT NULL,
  channel public.notification_channel NOT NULL,
  day_offset INTEGER, -- ex.: -5 (antes), 0 (no vencimento), 3/7/15 (após vencimento)
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  subject TEXT,
  body_template TEXT NOT NULL,
  whatsapp_template_name TEXT,
  whatsapp_language_code TEXT NOT NULL DEFAULT 'pt_BR',
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, code)
);

CREATE INDEX IF NOT EXISTS idx_notification_templates_school_trigger
  ON public.notification_templates (school_id, trigger_kind, is_active);

-- 3. Preferências de comunicação por responsável (LGPD)
CREATE TABLE IF NOT EXISTS public.communication_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  guardian_id UUID NOT NULL REFERENCES public.guardians(id) ON DELETE CASCADE,
  allow_email_billing BOOLEAN NOT NULL DEFAULT TRUE,
  allow_whatsapp_billing BOOLEAN NOT NULL DEFAULT TRUE,
  allow_email_announcements BOOLEAN NOT NULL DEFAULT TRUE,
  allow_whatsapp_announcements BOOLEAN NOT NULL DEFAULT TRUE,
  quiet_hours_start TIME NOT NULL DEFAULT '21:00',
  quiet_hours_end TIME NOT NULL DEFAULT '08:00',
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, guardian_id)
);

-- 4. Notificações e comunicados da escola (com controle anti-duplicidade)
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  template_id UUID REFERENCES public.notification_templates(id) ON DELETE SET NULL,
  guardian_id UUID REFERENCES public.guardians(id) ON DELETE CASCADE,
  student_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
  charge_id UUID REFERENCES public.charges(id) ON DELETE SET NULL,
  trigger_kind public.notification_trigger_kind NOT NULL,
  channel public.notification_channel NOT NULL,
  dedup_key TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status public.notification_delivery_status NOT NULL DEFAULT 'queued',
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_school_dedup
  ON public.notifications (school_id, dedup_key)
  WHERE dedup_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_school_created
  ON public.notifications (school_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_guardian_portal
  ON public.notifications (school_id, guardian_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_charge
  ON public.notifications (charge_id, status);

-- 5. Histórico técnico de tentativas de envio (E-mail / WhatsApp Oficial / Portal)
CREATE TABLE IF NOT EXISTS public.notification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  notification_id UUID NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  channel public.notification_channel NOT NULL,
  recipient TEXT NOT NULL,
  provider TEXT,
  provider_message_id TEXT,
  status public.notification_delivery_status NOT NULL,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_logs_school_created
  ON public.notification_logs (school_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_logs_notification
  ON public.notification_logs (notification_id, created_at DESC);

-- 6. Triggers de updated_at
DROP TRIGGER IF EXISTS trg_notification_templates_updated_at ON public.notification_templates;
CREATE TRIGGER trg_notification_templates_updated_at
  BEFORE UPDATE ON public.notification_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_communication_preferences_updated_at ON public.communication_preferences;
CREATE TRIGGER trg_communication_preferences_updated_at
  BEFORE UPDATE ON public.communication_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_notifications_updated_at ON public.notifications;
CREATE TRIGGER trg_notifications_updated_at
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. Seed idempotente da régua padrão de comunicação para todas as escolas existentes
INSERT INTO public.notification_templates (
  school_id, code, name, trigger_kind, channel, day_offset, is_active, subject, body_template, whatsapp_template_name
)
SELECT
  s.id,
  tpl.code,
  tpl.name,
  tpl.trigger_kind::public.notification_trigger_kind,
  tpl.channel::public.notification_channel,
  tpl.day_offset,
  TRUE,
  tpl.subject,
  tpl.body_template,
  tpl.whatsapp_template_name
FROM public.schools s
CROSS JOIN (
  VALUES
    (
      'BILLING_D_MINUS_5_EMAIL',
      'Lembrete 5 dias antes do vencimento (E-mail)',
      'due_reminder_before',
      'email',
      -5,
      'Lembrete de mensalidade — {{charge_number}} ({{school_name}})',
      'Olá {{guardian_name}}, lembramos que a cobrança {{charge_number}} referente a {{student_name}} no valor de {{amount}} vence em {{due_date}}. Você pode consultar e pagar diretamente no Portal dos Responsáveis.',
      NULL
    ),
    (
      'BILLING_D_MINUS_5_WHATSAPP',
      'Lembrete 5 dias antes do vencimento (WhatsApp)',
      'due_reminder_before',
      'whatsapp',
      -5,
      NULL,
      'Olá {{guardian_name}}! A cobrança {{charge_number}} de {{student_name}} ({{amount}}) vence em {{due_date}}. Acesse o Portal dos Responsáveis da {{school_name}} para efetuar o pagamento.',
      'cobranca_lembrete_5_dias'
    ),
    (
      'BILLING_D_ZERO_EMAIL',
      'Aviso no dia do vencimento (E-mail)',
      'due_today',
      'email',
      0,
      'Sua cobrança vence hoje — {{charge_number}} ({{school_name}})',
      'Olá {{guardian_name}}, informamos que a cobrança {{charge_number}} de {{student_name}} no valor de {{amount}} vence hoje ({{due_date}}). Caso já tenha efetuado o pagamento, desconsidere esta mensagem.',
      NULL
    ),
    (
      'BILLING_D_ZERO_WHATSAPP',
      'Aviso no dia do vencimento (WhatsApp)',
      'due_today',
      'whatsapp',
      0,
      NULL,
      'Olá {{guardian_name}}! A cobrança {{charge_number}} de {{student_name}} ({{amount}}) vence hoje ({{due_date}}). Acesse o Portal dos Responsáveis da {{school_name}} para quitar.',
      'cobranca_vence_hoje'
    ),
    (
      'BILLING_D_PLUS_3_EMAIL',
      'Aviso de atraso 3 dias (E-mail)',
      'overdue_notice',
      'email',
      3,
      'Cobrança em atraso (3 dias) — {{charge_number}}',
      'Olá {{guardian_name}}, identificamos que a cobrança {{charge_number}} de {{student_name}} (vencimento {{due_date}}, saldo {{amount}}) encontra-se em aberto há 3 dias. Regularize pelo Portal dos Responsáveis ou entre em contato com a secretaria.',
      NULL
    ),
    (
      'BILLING_D_PLUS_3_WHATSAPP',
      'Aviso de atraso 3 dias (WhatsApp)',
      'overdue_notice',
      'whatsapp',
      3,
      NULL,
      'Olá {{guardian_name}}, a cobrança {{charge_number}} de {{student_name}} (venc. {{due_date}}, {{amount}}) está em aberto há 3 dias. Acesse o Portal dos Responsáveis da {{school_name}} para regularizar.',
      'cobranca_atraso_3_dias'
    ),
    (
      'BILLING_D_PLUS_7_EMAIL',
      'Aviso de atraso 7 dias (E-mail)',
      'overdue_notice',
      'email',
      7,
      'Cobrança em atraso (7 dias) — {{charge_number}}',
      'Olá {{guardian_name}}, a cobrança {{charge_number}} de {{student_name}} (vencimento {{due_date}}, saldo atualizado {{amount}}) está pendente há 7 dias. Entre em contato com o financeiro da {{school_name}} caso precise de apoio.',
      NULL
    ),
    (
      'BILLING_D_PLUS_7_WHATSAPP',
      'Aviso de atraso 7 dias (WhatsApp)',
      'overdue_notice',
      'whatsapp',
      7,
      NULL,
      'Olá {{guardian_name}}, a cobrança {{charge_number}} de {{student_name}} (saldo {{amount}}) está em atraso há 7 dias. Regularize pelo Portal da {{school_name}} ou fale com o financeiro.',
      'cobranca_atraso_7_dias'
    ),
    (
      'BILLING_D_PLUS_15_EMAIL',
      'Aviso de atraso 15 dias (E-mail)',
      'overdue_notice',
      'email',
      15,
      'Regularização pendente (15 dias) — {{charge_number}}',
      'Olá {{guardian_name}}, a cobrança {{charge_number}} de {{student_name}} (vencimento {{due_date}}, saldo {{amount}}) completou 15 dias em atraso. Por favor, procure a secretaria financeira da {{school_name}} para regularização.',
      NULL
    ),
    (
      'BILLING_D_PLUS_15_WHATSAPP',
      'Aviso de atraso 15 dias (WhatsApp)',
      'overdue_notice',
      'whatsapp',
      15,
      NULL,
      'Olá {{guardian_name}}, a cobrança {{charge_number}} de {{student_name}} ({{amount}}) completou 15 dias em atraso. Fale com a equipe financeira da {{school_name}} para regularizar.',
      'cobranca_atraso_15_dias'
    ),
    (
      'PAYMENT_CONFIRMED_EMAIL',
      'Confirmação de pagamento (E-mail)',
      'payment_confirmed',
      'email',
      NULL,
      'Pagamento confirmado — {{receipt_number}} ({{school_name}})',
      'Olá {{guardian_name}}, confirmamos o recebimento de {{amount}} referente a {{student_name}} ({{charge_number}}). O recibo {{receipt_number}} já está disponível no Portal dos Responsáveis.',
      NULL
    ),
    (
      'PAYMENT_CONFIRMED_WHATSAPP',
      'Confirmação de pagamento (WhatsApp)',
      'payment_confirmed',
      'whatsapp',
      NULL,
      NULL,
      'Olá {{guardian_name}}! Confirmamos o pagamento de {{amount}} para {{student_name}}. Recibo {{receipt_number}} disponível no Portal da {{school_name}}.',
      'pagamento_confirmado'
    ),
    (
      'ENROLLMENT_CONFIRMED_EMAIL',
      'Confirmação de matrícula (E-mail)',
      'enrollment_confirmed',
      'email',
      NULL,
      'Matrícula confirmada — {{student_name}} ({{school_name}})',
      'Olá {{guardian_name}}, seja bem-vindo(a) à {{school_name}}! A matrícula de {{student_name}} foi confirmada com sucesso. Acesse o Portal dos Responsáveis para acompanhar turmas, horários e cobranças.',
      NULL
    )
) AS tpl(code, name, trigger_kind, channel, day_offset, subject, body_template, whatsapp_template_name)
ON CONFLICT (school_id, code) DO NOTHING;

-- 8. RLS rigoroso para Comunicação e Portal
ALTER TABLE public.notification_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communication_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;

-- notification_templates
DROP POLICY IF EXISTS "notification_templates_select_staff" ON public.notification_templates;
CREATE POLICY "notification_templates_select_staff" ON public.notification_templates
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary', 'communication')
  );

DROP POLICY IF EXISTS "notification_templates_manage_authorized" ON public.notification_templates;
CREATE POLICY "notification_templates_manage_authorized" ON public.notification_templates
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'finance', 'communication')
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'finance', 'communication')
  );

-- communication_preferences
DROP POLICY IF EXISTS "comm_prefs_select_authorized" ON public.communication_preferences;
CREATE POLICY "comm_prefs_select_authorized" ON public.communication_preferences
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary', 'communication')
      OR EXISTS (
        SELECT 1 FROM public.guardians g
        WHERE g.id = communication_preferences.guardian_id
          AND g.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "comm_prefs_manage_authorized" ON public.communication_preferences;
CREATE POLICY "comm_prefs_manage_authorized" ON public.communication_preferences
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary')
      OR EXISTS (
        SELECT 1 FROM public.guardians g
        WHERE g.id = communication_preferences.guardian_id
          AND g.user_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary')
      OR EXISTS (
        SELECT 1 FROM public.guardians g
        WHERE g.id = communication_preferences.guardian_id
          AND g.user_id = auth.uid()
      )
    )
  );

-- notifications (responsável vê SOMENTE suas notificações ou comunicados gerais da própria escola)
DROP POLICY IF EXISTS "notifications_select_authorized" ON public.notifications;
CREATE POLICY "notifications_select_authorized" ON public.notifications
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary', 'communication')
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

DROP POLICY IF EXISTS "notifications_manage_staff" ON public.notifications;
CREATE POLICY "notifications_manage_staff" ON public.notifications
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary', 'communication')
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary', 'communication')
  );

-- notification_logs (somente equipe autorizada)
DROP POLICY IF EXISTS "notification_logs_select_staff" ON public.notification_logs;
CREATE POLICY "notification_logs_select_staff" ON public.notification_logs
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary', 'communication')
  );

DROP POLICY IF EXISTS "notification_logs_insert_staff" ON public.notification_logs;
CREATE POLICY "notification_logs_insert_staff" ON public.notification_logs
  FOR INSERT WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'finance', 'secretary', 'communication')
  );

-- 9. RPC do Portal: Atualização restrita de dados permitidos do próprio responsável
CREATE OR REPLACE FUNCTION public.update_guardian_self_profile(
  p_phone TEXT DEFAULT NULL,
  p_whatsapp TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_school_id UUID;
  v_guardian RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Autenticação obrigatória.';
  END IF;

  v_school_id := public.current_user_school_id();

  SELECT * INTO v_guardian
  FROM public.guardians
  WHERE user_id = v_uid AND school_id = v_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Cadastro de responsável não vinculado à sua conta.';
  END IF;

  UPDATE public.guardians
  SET
    phone = NULLIF(TRIM(COALESCE(p_phone, '')), ''),
    whatsapp = NULLIF(TRIM(COALESCE(p_whatsapp, '')), ''),
    email = NULLIF(LOWER(TRIM(COALESCE(p_email, ''))), ''),
    address = NULLIF(TRIM(COALESCE(p_address, '')), '')
  WHERE id = v_guardian.id;

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    v_school_id,
    v_uid,
    'GUARDIAN_SELF_PROFILE_UPDATED',
    'guardians',
    v_guardian.id,
    jsonb_build_object(
      'phone', NULLIF(TRIM(COALESCE(p_phone, '')), ''),
      'whatsapp', NULLIF(TRIM(COALESCE(p_whatsapp, '')), ''),
      'email', NULLIF(LOWER(TRIM(COALESCE(p_email, ''))), '')
    )
  );

  RETURN jsonb_build_object('guardian_id', v_guardian.id, 'updated', TRUE);
END;
$$;

-- 10. RPC do Portal: Marcar notificação pessoal como lida
CREATE OR REPLACE FUNCTION public.mark_portal_notification_read(
  p_notification_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_school_id UUID;
  v_updated INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Autenticação obrigatória.';
  END IF;

  v_school_id := public.current_user_school_id();

  UPDATE public.notifications n
  SET read_at = COALESCE(read_at, NOW())
  WHERE n.id = p_notification_id
    AND n.school_id = v_school_id
    AND EXISTS (
      SELECT 1 FROM public.guardians g
      WHERE g.id = n.guardian_id AND g.user_id = v_uid
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- 11. Trigger de interrupção automática: quando uma cobrança for paga ou cancelada,
-- cancela imediatamente quaisquer notificações de cobrança ainda na fila ('queued').
CREATE OR REPLACE FUNCTION public.cancel_queued_billing_notifications_on_settle()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('paid', 'cancelled') AND OLD.status IS DISTINCT FROM NEW.status THEN
    UPDATE public.notifications
    SET status = 'cancelled'
    WHERE charge_id = NEW.id
      AND status = 'queued'
      AND trigger_kind IN ('charge_issued', 'due_reminder_before', 'due_today', 'overdue_notice');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cancel_queued_notifications_on_charge_settle ON public.charges;
CREATE TRIGGER trg_cancel_queued_notifications_on_charge_settle
  AFTER UPDATE OF status ON public.charges
  FOR EACH ROW EXECUTE FUNCTION public.cancel_queued_billing_notifications_on_settle();

-- 12. Revogação explícita de PUBLIC/anon nas RPCs do Portal
REVOKE ALL ON FUNCTION public.update_guardian_self_profile(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_guardian_self_profile(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.mark_portal_notification_read(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_portal_notification_read(UUID) TO authenticated, service_role;
