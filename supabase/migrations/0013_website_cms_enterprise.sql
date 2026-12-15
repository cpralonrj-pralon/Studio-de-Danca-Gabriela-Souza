-- ============================================================================
-- BalletTicket — CMS e Autonomia do Website (Fase 1 — Fundação)
-- Migration não-destrutiva: 0013_website_cms_enterprise.sql
--
-- Regras críticas:
--   1. Reutiliza integralmente website_pages, website_posts, website_galleries,
--      website_media, leads, lead_history, permissions, role_permissions e
--      user_permissions (ZERO duplicação, ZERO perda de dados).
--   2. Adiciona permissões granulares website.* validadas por RLS no banco.
--   3. Preserva 100% da bilheteria, financeiro escolar, alunos e portal.
-- ============================================================================

-- 1. Evolução aditiva de enums
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'website_post_status') THEN
    ALTER TYPE public.website_post_status ADD VALUE IF NOT EXISTS 'pending_approval';
    ALTER TYPE public.website_post_status ADD VALUE IF NOT EXISTS 'scheduled';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'website_page_status') THEN
    CREATE TYPE public.website_page_status AS ENUM (
      'draft',
      'pending_approval',
      'published',
      'archived'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'website_home_section_type') THEN
    CREATE TYPE public.website_home_section_type AS ENUM (
      'hero',
      'comparison',
      'modalities',
      'about_split',
      'courses',
      'teachers',
      'testimonials',
      'events',
      'gallery',
      'schedule',
      'contact',
      'cta_final'
    );
  END IF;
END
$$;

-- 2. Categorias e Tags do Blog
CREATE TABLE IF NOT EXISTS public.website_blog_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  color TEXT DEFAULT '#1D4ED8',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, slug)
);

CREATE TABLE IF NOT EXISTS public.website_blog_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, slug)
);

-- 3. Extensão aditiva de website_pages, website_posts e website_media
ALTER TABLE public.website_pages
  ADD COLUMN IF NOT EXISTS status public.website_page_status NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS template_key TEXT NOT NULL DEFAULT 'institutional_basic',
  ADD COLUMN IF NOT EXISTS draft_content_json JSONB,
  ADD COLUMN IF NOT EXISTS allow_indexing BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

ALTER TABLE public.website_posts
  ADD COLUMN IF NOT EXISTS subtitle TEXT,
  ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES public.website_blog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS author_name TEXT,
  ADD COLUMN IF NOT EXISTS featured_image_alt TEXT,
  ADD COLUMN IF NOT EXISTS draft_content TEXT,
  ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS allow_indexing BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

ALTER TABLE public.website_media
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'geral',
  ADD COLUMN IF NOT EXISTS mime_type TEXT,
  ADD COLUMN IF NOT EXISTS file_size_bytes INTEGER,
  ADD COLUMN IF NOT EXISTS width INTEGER,
  ADD COLUMN IF NOT EXISTS height INTEGER,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS public.website_blog_post_tags (
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.website_posts(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES public.website_blog_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_website_blog_post_tags_tag
  ON public.website_blog_post_tags (school_id, tag_id);

-- 4. Seções em blocos da Página Principal (rascunho vs publicado)
CREATE TABLE IF NOT EXISTS public.website_home_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  section_type public.website_home_section_type NOT NULL,
  internal_label TEXT NOT NULL,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  status public.website_page_status NOT NULL DEFAULT 'published',
  draft_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_website_home_sections_school_order
  ON public.website_home_sections (school_id, display_order);

-- 5. Menu e Navegação do Website (com suporte a submenus)
CREATE TABLE IF NOT EXISTS public.website_navigation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  location TEXT NOT NULL DEFAULT 'header' CHECK (location IN ('header', 'footer')),
  parent_id UUID REFERENCES public.website_navigation_items(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  href TEXT NOT NULL,
  is_external BOOLEAN NOT NULL DEFAULT FALSE,
  open_in_new_tab BOOLEAN NOT NULL DEFAULT FALSE,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_website_nav_school_loc_order
  ON public.website_navigation_items (school_id, location, display_order);

-- 6. Histórico imutável de versões de conteúdo (para consulta e restauração)
CREATE TABLE IF NOT EXISTS public.website_content_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('home_section', 'page', 'post', 'navigation', 'seo', 'course_showcase')),
  entity_id UUID,
  entity_title TEXT NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  change_type TEXT NOT NULL, -- 'draft_saved', 'published', 'unpublished', 'approved', 'restored', 'updated'
  previous_status TEXT,
  new_status TEXT,
  previous_data JSONB,
  new_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary TEXT,
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_website_versions_school_created
  ON public.website_content_versions (school_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_website_versions_entity
  ON public.website_content_versions (school_id, entity_type, entity_id, version_number DESC);

-- 7. Logs de publicação e aprovação
CREATE TABLE IF NOT EXISTS public.website_publication_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  entity_title TEXT NOT NULL,
  action TEXT NOT NULL, -- 'submitted_for_approval', 'approved', 'published', 'unpublished', 'scheduled', 'restored'
  previous_status TEXT,
  new_status TEXT,
  notes TEXT,
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_website_pub_logs_school_created
  ON public.website_publication_logs (school_id, created_at DESC);

-- 8. Configurações globais do CMS e fluxo de aprovação
CREATE TABLE IF NOT EXISTS public.website_cms_settings (
  school_id UUID PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  require_approval_to_publish BOOLEAN NOT NULL DEFAULT FALSE,
  default_seo_title TEXT,
  default_seo_description TEXT,
  default_og_image_url TEXT,
  robots_allow_indexing BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Triggers updated_at
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'website_blog_categories',
    'website_home_sections',
    'website_navigation_items',
    'website_cms_settings'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 10. Seed idempotente das 10 permissões granulares do CMS em public.permissions e role_permissions
INSERT INTO public.permissions (code, module, description)
VALUES
  ('website.view', 'website', 'Consultar conteúdos, métricas e prévias do website'),
  ('website.edit_home', 'website', 'Editar blocos, textos e imagens da página principal'),
  ('website.edit_pages', 'website', 'Criar e editar páginas institucionais'),
  ('website.manage_blog', 'website', 'Criar, editar e organizar artigos, categorias e tags do Blog'),
  ('website.manage_media', 'website', 'Enviar, organizar e substituir imagens na biblioteca de mídia'),
  ('website.manage_navigation', 'website', 'Editar menu principal, rodapé e submenus do website'),
  ('website.manage_seo', 'website', 'Configurar SEO, Open Graph, indexação e sitemap'),
  ('website.publish', 'website', 'Publicar, agendar e despublicar conteúdos no site público'),
  ('website.approve', 'website', 'Aprovar conteúdos enviados por editores antes da publicação'),
  ('website.restore_versions', 'website', 'Consultar histórico e restaurar versões anteriores')
ON CONFLICT (code) DO NOTHING;

-- Admin recebe todas as 10 permissões
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'admin', p.code
FROM public.permissions p
WHERE p.module = 'website' AND p.code LIKE 'website.%'
ON CONFLICT DO NOTHING;

-- Comunicação recebe gestão editorial + publicação por padrão (ajustável por usuário em user_permissions)
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'communication', code
FROM (VALUES
  ('website.view'),
  ('website.edit_home'),
  ('website.edit_pages'),
  ('website.manage_blog'),
  ('website.manage_media'),
  ('website.manage_navigation'),
  ('website.manage_seo'),
  ('website.publish'),
  ('website.restore_versions')
) AS perms(code)
ON CONFLICT DO NOTHING;

-- Secretaria recebe visualização do CMS (para acompanhar leads e prévias sem editar estrutura)
INSERT INTO public.role_permissions (role_code, permission_code)
VALUES ('secretary', 'website.view')
ON CONFLICT DO NOTHING;

-- 11. Função SQL central de verificação de permissão granular do CMS (role_permissions + override user_permissions)
CREATE OR REPLACE FUNCTION public.user_has_cms_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_school_id UUID;
  v_override BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT role::TEXT, school_id INTO v_role, v_school_id
  FROM public.users
  WHERE id = v_uid AND is_active = TRUE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF v_role = 'admin' THEN
    RETURN TRUE;
  END IF;

  -- Verifica override individual do colaborador em user_permissions
  SELECT granted INTO v_override
  FROM public.user_permissions
  WHERE user_id = v_uid
    AND school_id = v_school_id
    AND permission_code = p_permission
  LIMIT 1;

  IF v_override IS NOT NULL THEN
    RETURN v_override;
  END IF;

  -- Fallback para permissão padrão do perfil
  RETURN EXISTS (
    SELECT 1
    FROM public.role_permissions
    WHERE role_code = v_role
      AND permission_code = p_permission
  );
END;
$$;

-- 12. Seeds iniciais idempotentes para escolas existentes (CMS settings, categorias, blocos da Home e menu)
INSERT INTO public.website_cms_settings (school_id, require_approval_to_publish, robots_allow_indexing)
SELECT id, FALSE, TRUE FROM public.schools
ON CONFLICT (school_id) DO NOTHING;

INSERT INTO public.website_blog_categories (school_id, name, slug, description, color)
SELECT s.id, c.name, c.slug, c.description, c.color
FROM public.schools s
CROSS JOIN (VALUES
  ('Novidades', 'novidades', 'Avisos gerais e novidades da escola', '#1D4ED8'),
  ('Espetáculos', 'espetaculos', 'Bastidores, estreias e apresentações', '#0F2D6E'),
  ('Dicas de Dança', 'dicas-de-danca', 'Conteúdo educativo sobre técnica, postura e preparo', '#2563EB'),
  ('Comunicados', 'comunicados', 'Informações públicas para famílias e alunos', '#0284C7')
) AS c(name, slug, description, color)
ON CONFLICT (school_id, slug) DO NOTHING;

-- Seed inicial dos blocos da Página Principal (apenas para escolas que ainda não possuem blocos)
INSERT INTO public.website_home_sections (
  school_id, section_type, internal_label, is_visible, display_order, status, draft_config, published_config, published_at
)
SELECT
  s.id,
  blk.section_type::public.website_home_section_type,
  blk.internal_label,
  TRUE,
  blk.display_order,
  'published'::public.website_page_status,
  blk.cfg,
  blk.cfg,
  NOW()
FROM public.schools s
CROSS JOIN (VALUES
  (
    'hero', 'Destaque Principal (Hero)', 10,
    jsonb_build_object(
      'badge', 'Matrículas Abertas',
      'title_line_1', 'Arte, técnica e leveza',
      'title_line_2', 'para dançar em cada fase da vida.',
      'subtitle', 'Formação em dança para crianças, jovens e adultos com acolhimento, metodologia estruturada e espetáculos inesquecíveis em teatro.',
      'background_image', '/images/hero-dance-blue.jpg',
      'primary_cta_label', 'Agendar aula experimental',
      'primary_cta_href', '/site/aula-experimental',
      'secondary_cta_label', 'Grade de horários',
      'secondary_cta_href', '#encontre-sua-turma',
      'seal_line_1', 'Sem pressão.',
      'seal_line_2', 'Do zero ao palco.',
      'alignment', 'center'
    )
  ),
  (
    'comparison', 'Diferenciação da Escola', 20,
    jsonb_build_object(
      'badge', 'Nossa Proposta',
      'title', 'Por que não somos só mais uma escola de dança',
      'subtitle', 'Unimos sensibilidade artística, organização profissional e cuidado verdadeiro com cada aluno e família.',
      'rows', jsonb_build_array(
        jsonb_build_object('pain', 'Turmas misturadas sem critério de idade ou nível técnico', 'ours', 'Turmas organizadas por faixa etária e evolução pedagógica real'),
        jsonb_build_object('pain', 'Comunicação desorganizada sobre ensaios, figurinos e mensalidades', 'ours', 'Portal exclusivo dos responsáveis com horários, recibos e avisos centralizados'),
        jsonb_build_object('pain', 'Pressão excessiva ou aulas soltas sem propósito artístico', 'ours', 'Acolhimento, técnica consistente e prazer em dançar desde a primeira aula'),
        jsonb_build_object('pain', 'Falta de acompanhamento próximo no desenvolvimento do aluno', 'ours', 'Professores dedicados com controle de frequência e evolução contínua')
      )
    )
  ),
  (
    'modalities', 'Cursos e Modalidades', 30,
    jsonb_build_object(
      'kicker', 'Modalidades',
      'title', 'Qual é o seu momento na dança?',
      'cta_label', 'Explorar todas as modalidades',
      'cta_href', '/site/modalidades'
    )
  ),
  (
    'about_split', 'Sobre & Metodologia', 40,
    jsonb_build_object(
      'kicker', 'Formação Completa',
      'title', 'Técnica sólida em um ambiente acolhedor',
      'body', 'Seja para iniciar do zero, desenvolver coordenação e disciplina na infância ou retomar a paixão pela dança na fase adulta, nossas turmas oferecem acompanhamento atencioso e evolução consistente.',
      'cta_label', 'Agendar minha aula experimental',
      'cta_href', '/site/aula-experimental',
      'image_url', '',
      'image_alt', 'Aula de dança na escola'
    )
  ),
  (
    'events', 'Palco & Espetáculos', 50,
    jsonb_build_object(
      'kicker', 'Palco & Bilheteria',
      'title', 'Espetáculos anuais em teatro',
      'body', 'Nossos espetáculos celebram o trabalho de todo o ano em produções completas com figurinos, iluminação cênica e bilheteria digital organizada com assentos marcados.',
      'cta_label', 'Ver agenda de espetáculos',
      'cta_href', '/site/espetaculos',
      'image_url', '',
      'image_alt', 'Espetáculo de dança no teatro'
    )
  ),
  (
    'teachers', 'Corpo Docente (Professores)', 60,
    jsonb_build_object(
      'badge', 'Corpo Docente',
      'title', 'Nossos Professores',
      'subtitle', 'Educadores experientes que unem rigor técnico, escuta ativa e entusiasmo em sala de aula.'
    )
  ),
  (
    'testimonials', 'Depoimentos de Famílias e Alunos', 65,
    jsonb_build_object(
      'badge', 'Depoimentos',
      'title', 'Histórias de quem dança com a gente',
      'subtitle', 'Relatos autorizados de famílias e alunos da nossa escola.',
      'items', jsonb_build_array()
    )
  ),
  (
    'gallery', 'Comunidade & Galeria', 70,
    jsonb_build_object(
      'title', 'Aqui você não entra só para fazer aula.',
      'highlight', 'Você constrói disciplina, amizades e memórias inesquecíveis.',
      'cta_label', 'Ver galeria completa',
      'cta_href', '/site/galeria'
    )
  ),
  (
    'schedule', 'Grade de Horários Interativa', 80,
    jsonb_build_object(
      'kicker', 'Horários',
      'title', 'Encontre sua turma',
      'subtitle', 'Filtre pela modalidade desejada e confira os dias, horários, professores e vagas disponíveis em tempo real.'
    )
  ),
  (
    'contact', 'Localização & Atendimento', 90,
    jsonb_build_object(
      'kicker', 'Localização',
      'title', 'Venha nos visitar',
      'address', '',
      'opening_hours', 'Segunda a Sábado em horário comercial',
      'phone', '',
      'whatsapp', '',
      'email', '',
      'instagram_url', ''
    )
  ),
  (
    'cta_final', 'Chamada Final para Matrícula', 100,
    jsonb_build_object(
      'title_line_1', 'Você não precisa saber dançar',
      'title_line_2', 'para começar.',
      'subtitle', 'Agende uma aula experimental, conheça nossos professores e descubra qual turma combina com a sua rotina.',
      'primary_cta_label', 'Agendar aula experimental',
      'primary_cta_href', '/site/aula-experimental',
      'secondary_cta_label', 'Fazer Pré-matrícula',
      'secondary_cta_href', '/site/pre-matricula'
    )
  )
) AS blk(section_type, internal_label, display_order, cfg)
WHERE NOT EXISTS (
  SELECT 1 FROM public.website_home_sections hs WHERE hs.school_id = s.id
);

-- Seed inicial do Menu Principal (apenas para escolas sem itens cadastrados)
INSERT INTO public.website_navigation_items (
  school_id, location, label, href, is_external, open_in_new_tab, is_visible, display_order
)
SELECT
  s.id, 'header', nav.label, nav.href, FALSE, FALSE, TRUE, nav.display_order
FROM public.schools s
CROSS JOIN (VALUES
  ('Início', '/site', 10),
  ('Modalidades', '/site/modalidades', 20),
  ('Grade de Horários', '/site#encontre-sua-turma', 30),
  ('Professores', '/site/professores', 40),
  ('Espetáculos', '/site/espetaculos', 50),
  ('Galeria', '/site/galeria', 60),
  ('Blog', '/site/noticias', 70),
  ('Sobre Nós', '/site/sobre', 80),
  ('Contato', '/site/contato', 90)
) AS nav(label, href, display_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.website_navigation_items ni WHERE ni.school_id = s.id AND ni.location = 'header'
);

-- 13. RLS em todas as novas tabelas do CMS
ALTER TABLE public.website_blog_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_blog_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_blog_post_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_home_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_navigation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_content_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_publication_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_cms_settings ENABLE ROW LEVEL SECURITY;

-- website_home_sections
DROP POLICY IF EXISTS "home_sections_select_public_or_cms" ON public.website_home_sections;
CREATE POLICY "home_sections_select_public_or_cms" ON public.website_home_sections
  FOR SELECT USING (
    (status = 'published' AND is_visible = TRUE)
    OR (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.view'))
  );

DROP POLICY IF EXISTS "home_sections_manage_cms" ON public.website_home_sections;
CREATE POLICY "home_sections_manage_cms" ON public.website_home_sections
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND (public.user_has_cms_permission('website.edit_home') OR public.user_has_cms_permission('website.publish'))
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND (public.user_has_cms_permission('website.edit_home') OR public.user_has_cms_permission('website.publish'))
  );

-- website_blog_categories & tags
DROP POLICY IF EXISTS "blog_categories_select" ON public.website_blog_categories;
CREATE POLICY "blog_categories_select" ON public.website_blog_categories
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "blog_categories_manage" ON public.website_blog_categories;
CREATE POLICY "blog_categories_manage" ON public.website_blog_categories
  FOR ALL USING (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.manage_blog'))
  WITH CHECK (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.manage_blog'));

DROP POLICY IF EXISTS "blog_tags_select" ON public.website_blog_tags;
CREATE POLICY "blog_tags_select" ON public.website_blog_tags
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "blog_tags_manage" ON public.website_blog_tags;
CREATE POLICY "blog_tags_manage" ON public.website_blog_tags
  FOR ALL USING (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.manage_blog'))
  WITH CHECK (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.manage_blog'));

DROP POLICY IF EXISTS "blog_post_tags_select" ON public.website_blog_post_tags;
CREATE POLICY "blog_post_tags_select" ON public.website_blog_post_tags
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "blog_post_tags_manage" ON public.website_blog_post_tags;
CREATE POLICY "blog_post_tags_manage" ON public.website_blog_post_tags
  FOR ALL USING (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.manage_blog'))
  WITH CHECK (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.manage_blog'));

-- website_navigation_items
DROP POLICY IF EXISTS "nav_items_select" ON public.website_navigation_items;
CREATE POLICY "nav_items_select" ON public.website_navigation_items
  FOR SELECT USING (
    is_visible = TRUE
    OR (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.view'))
  );

DROP POLICY IF EXISTS "nav_items_manage" ON public.website_navigation_items;
CREATE POLICY "nav_items_manage" ON public.website_navigation_items
  FOR ALL USING (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.manage_navigation'))
  WITH CHECK (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.manage_navigation'));

-- website_content_versions (imutável — somente SELECT e INSERT)
DROP POLICY IF EXISTS "versions_select_cms" ON public.website_content_versions;
CREATE POLICY "versions_select_cms" ON public.website_content_versions
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.view'));

DROP POLICY IF EXISTS "versions_insert_cms" ON public.website_content_versions;
CREATE POLICY "versions_insert_cms" ON public.website_content_versions
  FOR INSERT WITH CHECK (
    school_id = public.current_user_school_id()
    AND (
      public.user_has_cms_permission('website.edit_home')
      OR public.user_has_cms_permission('website.edit_pages')
      OR public.user_has_cms_permission('website.manage_blog')
      OR public.user_has_cms_permission('website.manage_navigation')
      OR public.user_has_cms_permission('website.manage_seo')
      OR public.user_has_cms_permission('website.restore_versions')
    )
  );

-- website_publication_logs (imutável — somente SELECT e INSERT)
DROP POLICY IF EXISTS "pub_logs_select_cms" ON public.website_publication_logs;
CREATE POLICY "pub_logs_select_cms" ON public.website_publication_logs
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.user_has_cms_permission('website.view'));

DROP POLICY IF EXISTS "pub_logs_insert_cms" ON public.website_publication_logs;
CREATE POLICY "pub_logs_insert_cms" ON public.website_publication_logs
  FOR INSERT WITH CHECK (
    school_id = public.current_user_school_id()
    AND (
      public.user_has_cms_permission('website.edit_home')
      OR public.user_has_cms_permission('website.edit_pages')
      OR public.user_has_cms_permission('website.manage_blog')
      OR public.user_has_cms_permission('website.publish')
      OR public.user_has_cms_permission('website.approve')
      OR public.user_has_cms_permission('website.restore_versions')
    )
  );

-- website_cms_settings
DROP POLICY IF EXISTS "cms_settings_select" ON public.website_cms_settings;
CREATE POLICY "cms_settings_select" ON public.website_cms_settings
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "cms_settings_manage" ON public.website_cms_settings;
CREATE POLICY "cms_settings_manage" ON public.website_cms_settings
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND (public.user_has_cms_permission('website.manage_seo') OR public.user_has_cms_permission('website.approve'))
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND (public.user_has_cms_permission('website.manage_seo') OR public.user_has_cms_permission('website.approve'))
  );

-- Atualiza políticas das tabelas 0011 para respeitar permissões granulares também
DROP POLICY IF EXISTS "website_pages_manage" ON public.website_pages;
CREATE POLICY "website_pages_manage" ON public.website_pages
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND (public.user_has_cms_permission('website.edit_pages') OR public.user_has_cms_permission('website.publish'))
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND (public.user_has_cms_permission('website.edit_pages') OR public.user_has_cms_permission('website.publish'))
  );

DROP POLICY IF EXISTS "website_posts_manage" ON public.website_posts;
CREATE POLICY "website_posts_manage" ON public.website_posts
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND (public.user_has_cms_permission('website.manage_blog') OR public.user_has_cms_permission('website.publish'))
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND (public.user_has_cms_permission('website.manage_blog') OR public.user_has_cms_permission('website.publish'))
  );

DROP POLICY IF EXISTS "website_media_manage" ON public.website_media;
CREATE POLICY "website_media_manage" ON public.website_media
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND public.user_has_cms_permission('website.manage_media')
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.user_has_cms_permission('website.manage_media')
  );

-- 14. Atualiza bucket website-media para aceitar também SVG sanitizado (além de JPG/PNG/WebP)
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']
WHERE id = 'website-media';

-- 15. Revogação explícita de PUBLIC/anon na função auxiliar
REVOKE ALL ON FUNCTION public.user_has_cms_permission(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_has_cms_permission(TEXT) TO authenticated, service_role;
