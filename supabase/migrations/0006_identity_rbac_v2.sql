-- ============================================================================
-- BalletTicket V2.0 — Migration 0006: Identidade, Configuracoes Visuais,
-- RBAC de 6 Perfis e Base LGPD (Nao-destrutiva)
-- ============================================================================

-- 1. Expansao nao-destrutiva do enum user_role (preserva 'operator' legado)
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'secretary';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'teacher';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'communication';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'guardian';

-- 2. Atualizacao dos helpers RLS usando comparacao textual (seguro no mesmo script)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role()::TEXT = 'admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_operator()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role()::TEXT IN ('admin', 'operator', 'secretary'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_finance()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role()::TEXT IN ('admin', 'finance'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    public.current_user_role()::TEXT IN ('admin', 'secretary', 'operator', 'finance', 'teacher', 'communication'),
    FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_guardian()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role()::TEXT = 'guardian', FALSE);
$$;

-- 3. Tabela school_settings (identidade visual configuravel, timezone e flags de modulos)
CREATE TABLE IF NOT EXISTS public.school_settings (
  school_id UUID PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  logo_url TEXT,
  primary_color TEXT NOT NULL DEFAULT '#6D2842',
  secondary_color TEXT NOT NULL DEFAULT '#F3EFEA',
  accent_color TEXT NOT NULL DEFAULT '#B8956A',
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  website_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  portal_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ticketing_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  lgpd_dpo_email TEXT,
  lgpd_policy_version TEXT NOT NULL DEFAULT '1.0',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_school_settings_updated_at ON public.school_settings;
CREATE TRIGGER trg_school_settings_updated_at
  BEFORE UPDATE ON public.school_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.school_settings (school_id)
SELECT id FROM public.schools
ON CONFLICT (school_id) DO NOTHING;

-- 4. Catalogo estruturado de Roles e Permissoes (RBAC auditavel)
CREATE TABLE IF NOT EXISTS public.roles (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.permissions (
  code TEXT PRIMARY KEY,
  module TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_code TEXT NOT NULL REFERENCES public.roles(code) ON DELETE CASCADE,
  permission_code TEXT NOT NULL REFERENCES public.permissions(code) ON DELETE CASCADE,
  PRIMARY KEY (role_code, permission_code)
);

CREATE TABLE IF NOT EXISTS public.user_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  permission_code TEXT NOT NULL REFERENCES public.permissions(code) ON DELETE CASCADE,
  granted BOOLEAN NOT NULL DEFAULT TRUE,
  granted_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_permissions_user_code UNIQUE (user_id, permission_code)
);

DROP TRIGGER IF EXISTS trg_user_permissions_updated_at ON public.user_permissions;
CREATE TRIGGER trg_user_permissions_updated_at
  BEFORE UPDATE ON public.user_permissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Seed idempotente dos perfis V2 (+ operator legado)
INSERT INTO public.roles (code, name, description) VALUES
  ('admin', 'Administrador', 'Acesso completo à plataforma, finanças, equipe, configurações e auditoria.'),
  ('secretary', 'Secretaria', 'Gestão de alunos, responsáveis, matrículas, turmas e operação de bilheteria.'),
  ('operator', 'Operador de Bilheteria', 'Perfil operacional de bilheteria presencial e consulta de vendas (compatibilidade V1).'),
  ('finance', 'Financeiro', 'Gestão de cobranças, pagamentos, inadimplência, recibos e relatórios financeiros.'),
  ('teacher', 'Professor', 'Acesso restrito às turmas vinculadas, alunos autorizados e registro de frequência.'),
  ('communication', 'Comunicação', 'Gestão do website institucional, notícias, galeria, divulgação e leads.'),
  ('guardian', 'Responsável', 'Acesso exclusivo ao Portal dos Responsáveis para alunos vinculados.')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description;

-- Seed idempotente de permissoes por modulo
INSERT INTO public.permissions (code, module, description) VALUES
  ('dashboard:view', 'core', 'Visualizar dashboard administrativo'),
  ('students:view', 'school', 'Consultar alunos'),
  ('students:manage', 'school', 'Cadastrar e editar alunos'),
  ('guardians:view', 'school', 'Consultar responsáveis'),
  ('guardians:manage', 'school', 'Cadastrar e editar responsáveis'),
  ('enrollments:view', 'school', 'Consultar matrículas'),
  ('enrollments:manage', 'school', 'Criar e gerenciar matrículas'),
  ('classes:view', 'school', 'Consultar turmas e modalidades'),
  ('classes:manage', 'school', 'Gerenciar turmas, modalidades e professores'),
  ('attendance:view', 'school', 'Consultar frequência'),
  ('attendance:manage', 'school', 'Registrar frequência'),
  ('billing:view', 'financial', 'Consultar financeiro escolar, cobranças e inadimplência'),
  ('billing:manage', 'financial', 'Gerar mensalidades, registrar baixas, estornos e recibos'),
  ('events:view', 'ticketing', 'Visualizar espetáculos'),
  ('events:manage', 'ticketing', 'Criar/editar espetáculos e preços'),
  ('venue:view', 'ticketing', 'Visualizar mapa de assentos'),
  ('venue:manage', 'ticketing', 'Configurar planta do teatro e bloqueios'),
  ('box_office:sell', 'ticketing', 'Operar bilheteria presencial'),
  ('sales:view', 'ticketing', 'Visualizar vendas e comprovantes'),
  ('sales:cancel', 'ticketing', 'Cancelar vendas e estornar bilheteria'),
  ('customers:view', 'ticketing', 'Visualizar compradores da bilheteria'),
  ('customers:manage', 'ticketing', 'Gerenciar compradores da bilheteria'),
  ('finance:view', 'ticketing', 'Visualizar financeiro da bilheteria'),
  ('reports:view', 'reports', 'Visualizar e exportar relatórios'),
  ('website:view', 'website', 'Visualizar gestão do website e leads'),
  ('website:manage', 'website', 'Editar páginas, notícias, galeria e leads do website'),
  ('portal:view', 'portal', 'Acessar Portal dos Responsáveis'),
  ('settings:manage', 'system', 'Gerenciar escola, usuários, permissões e auditoria')
ON CONFLICT (code) DO UPDATE SET module = EXCLUDED.module, description = EXCLUDED.description;

-- Mapeamento padrao role -> permissions
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'admin', code FROM public.permissions
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_code, permission_code) VALUES
  -- Secretaria
  ('secretary', 'dashboard:view'),
  ('secretary', 'students:view'), ('secretary', 'students:manage'),
  ('secretary', 'guardians:view'), ('secretary', 'guardians:manage'),
  ('secretary', 'enrollments:view'), ('secretary', 'enrollments:manage'),
  ('secretary', 'classes:view'), ('secretary', 'classes:manage'),
  ('secretary', 'attendance:view'), ('secretary', 'attendance:manage'),
  ('secretary', 'events:view'), ('secretary', 'venue:view'),
  ('secretary', 'box_office:sell'), ('secretary', 'sales:view'),
  ('secretary', 'customers:view'), ('secretary', 'customers:manage'),
  -- Operador (legado V1)
  ('operator', 'dashboard:view'),
  ('operator', 'events:view'), ('operator', 'venue:view'),
  ('operator', 'box_office:sell'), ('operator', 'sales:view'),
  ('operator', 'customers:view'), ('operator', 'customers:manage'),
  -- Financeiro
  ('finance', 'dashboard:view'),
  ('finance', 'students:view'), ('finance', 'guardians:view'), ('finance', 'enrollments:view'),
  ('finance', 'billing:view'), ('finance', 'billing:manage'),
  ('finance', 'events:view'), ('finance', 'venue:view'),
  ('finance', 'sales:view'), ('finance', 'customers:view'),
  ('finance', 'finance:view'), ('finance', 'reports:view'),
  -- Professor
  ('teacher', 'dashboard:view'),
  ('teacher', 'students:view'), ('teacher', 'classes:view'),
  ('teacher', 'attendance:view'), ('teacher', 'attendance:manage'),
  -- Comunicacao
  ('communication', 'dashboard:view'),
  ('communication', 'events:view'),
  ('communication', 'website:view'), ('communication', 'website:manage'),
  -- Responsavel
  ('guardian', 'portal:view')
ON CONFLICT DO NOTHING;

-- Funcao helper para checagem de permissao granular em RLS/RPCs
CREATE OR REPLACE FUNCTION public.user_has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_role TEXT;
  v_override BOOLEAN;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT role::TEXT INTO v_role
  FROM public.users
  WHERE id = v_user_id AND is_active = TRUE
  LIMIT 1;

  IF v_role IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT granted INTO v_override
  FROM public.user_permissions
  WHERE user_id = v_user_id AND permission_code = p_permission
  LIMIT 1;

  IF FOUND THEN
    RETURN v_override;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    WHERE rp.role_code = v_role AND rp.permission_code = p_permission
  );
END;
$$;

-- 5. Base LGPD: registro de consentimentos (incluindo dados de menores)
CREATE TABLE IF NOT EXISTS public.consent_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('guardian', 'student', 'customer', 'lead', 'staff')),
  subject_id UUID,
  consent_type TEXT NOT NULL CHECK (
    consent_type IN (
      'privacy_policy',
      'minor_data_processing',
      'image_use',
      'whatsapp_notifications',
      'email_notifications'
    )
  ),
  policy_version TEXT NOT NULL DEFAULT '1.0',
  granted BOOLEAN NOT NULL DEFAULT TRUE,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consent_records_school_subject
  ON public.consent_records (school_id, subject_type, subject_id);

CREATE INDEX IF NOT EXISTS idx_user_permissions_school_user
  ON public.user_permissions (school_id, user_id);

-- 6. RLS nas novas tabelas
ALTER TABLE public.school_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "school_settings_select_own" ON public.school_settings;
CREATE POLICY "school_settings_select_own" ON public.school_settings
  FOR SELECT USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "school_settings_manage_admin" ON public.school_settings;
CREATE POLICY "school_settings_manage_admin" ON public.school_settings
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin());

DROP POLICY IF EXISTS "roles_select_authenticated" ON public.roles;
CREATE POLICY "roles_select_authenticated" ON public.roles
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "permissions_select_authenticated" ON public.permissions;
CREATE POLICY "permissions_select_authenticated" ON public.permissions
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "role_permissions_select_authenticated" ON public.role_permissions;
CREATE POLICY "role_permissions_select_authenticated" ON public.role_permissions
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "user_permissions_select_own_or_admin" ON public.user_permissions;
CREATE POLICY "user_permissions_select_own_or_admin" ON public.user_permissions
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (user_id = auth.uid() OR public.is_admin())
  );

DROP POLICY IF EXISTS "user_permissions_manage_admin" ON public.user_permissions;
CREATE POLICY "user_permissions_manage_admin" ON public.user_permissions
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin());

DROP POLICY IF EXISTS "consent_records_select_school" ON public.consent_records;
CREATE POLICY "consent_records_select_school" ON public.consent_records
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (public.is_admin() OR user_id = auth.uid())
  );

DROP POLICY IF EXISTS "consent_records_insert_school" ON public.consent_records;
CREATE POLICY "consent_records_insert_school" ON public.consent_records
  FOR INSERT WITH CHECK (
    school_id = public.current_user_school_id()
    AND (public.is_admin_or_operator() OR user_id = auth.uid())
  );

-- 7. Restringir leitura de tabelas administrativas para guardians (isolamento do Portal)
-- Garantir que usuarios com perfil 'guardian' nao leiam tabelas administrativas da bilheteria/usuarios
DROP POLICY IF EXISTS "users_select_school" ON public.users;
CREATE POLICY "users_select_school" ON public.users
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (public.is_staff() OR id = auth.uid())
  );

DROP POLICY IF EXISTS "customers_select_school" ON public.customers;
CREATE POLICY "customers_select_school" ON public.customers
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_staff());

DROP POLICY IF EXISTS "sales_select_school" ON public.sales;
CREATE POLICY "sales_select_school" ON public.sales
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_staff());

DROP POLICY IF EXISTS "sale_items_select_school" ON public.sale_items;
CREATE POLICY "sale_items_select_school" ON public.sale_items
  FOR SELECT USING (
    public.is_staff() AND EXISTS (
      SELECT 1 FROM public.sales s
      WHERE s.id = sale_items.sale_id
        AND s.school_id = public.current_user_school_id()
    )
  );

DROP POLICY IF EXISTS "payments_select_school" ON public.payments;
CREATE POLICY "payments_select_school" ON public.payments
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_staff());

DROP POLICY IF EXISTS "complimentary_select_school" ON public.complimentary_tickets;
CREATE POLICY "complimentary_select_school" ON public.complimentary_tickets
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_staff());

REVOKE ALL ON FUNCTION public.user_has_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_has_permission(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_guardian() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_guardian() TO authenticated, service_role;
