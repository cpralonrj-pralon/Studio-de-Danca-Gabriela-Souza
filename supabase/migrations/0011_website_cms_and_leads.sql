-- ============================================================================
-- BalletTicket V2.0 — Fase 6: Website Institucional, CMS e Captação de Leads
-- Migration não-destrutiva: 0011_website_cms_and_leads.sql
--
-- Regras críticas:
--   1. Conteúdo institucional público (pages, posts, galleries, media) isolado
--      por school_id e administrável via CMS (/admin/website).
--   2. Leads e lead_history NUNCA são expostos publicamente (proteção LGPD).
--   3. Conversão de lead em aluno via RPC transacional reutilizando dados
--      existentes e prevenindo cadastros duplicados.
-- ============================================================================

-- 1. Enums do domínio de website e leads
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'website_post_status') THEN
    CREATE TYPE public.website_post_status AS ENUM ('draft', 'published', 'archived');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'lead_source') THEN
    CREATE TYPE public.lead_source AS ENUM (
      'trial_class',
      'pre_enrollment',
      'contact_form',
      'whatsapp',
      'instagram',
      'manual'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'lead_status') THEN
    CREATE TYPE public.lead_status AS ENUM (
      'new',
      'in_progress',
      'trial_scheduled',
      'trial_completed',
      'converted',
      'not_converted'
    );
  END IF;
END
$$;

-- 2. Páginas institucionais e SEO
CREATE TABLE IF NOT EXISTS public.website_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  hero_banner_url TEXT,
  content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  seo_title TEXT,
  seo_description TEXT,
  seo_og_image_url TEXT,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, slug)
);

-- 3. Notícias e artigos da escola
CREATE TABLE IF NOT EXISTS public.website_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT,
  content TEXT NOT NULL,
  cover_image_url TEXT,
  category TEXT NOT NULL DEFAULT 'Novidades',
  status public.website_post_status NOT NULL DEFAULT 'draft',
  published_at TIMESTAMPTZ,
  seo_title TEXT,
  seo_description TEXT,
  author_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_website_posts_school_status
  ON public.website_posts (school_id, status, published_at DESC);

-- 4. Galerias de fotos
CREATE TABLE IF NOT EXISTS public.website_galleries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  cover_image_url TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Mídias / Fotos / Banners
CREATE TABLE IF NOT EXISTS public.website_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  gallery_id UUID REFERENCES public.website_galleries(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  alt_text TEXT,
  media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'banner', 'video')),
  storage_path TEXT,
  public_url TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_website_media_gallery
  ON public.website_media (school_id, gallery_id, display_order);

-- 6. Leads (Aula experimental, Pré-matrícula, Contato)
CREATE TABLE IF NOT EXISTS public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  source public.lead_source NOT NULL DEFAULT 'trial_class',
  status public.lead_status NOT NULL DEFAULT 'new',
  student_name TEXT NOT NULL,
  student_age INTEGER CHECK (student_age IS NULL OR (student_age >= 1 AND student_age <= 100)),
  guardian_name TEXT,
  phone TEXT,
  whatsapp TEXT,
  email TEXT,
  modality_id UUID REFERENCES public.modalities(id) ON DELETE SET NULL,
  modality_interest_text TEXT,
  preferred_schedule TEXT,
  notes TEXT,
  trial_scheduled_at TIMESTAMPTZ,
  converted_student_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
  converted_guardian_id UUID REFERENCES public.guardians(id) ON DELETE SET NULL,
  converted_at TIMESTAMPTZ,
  assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leads_school_status
  ON public.leads (school_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_school_source
  ON public.leads (school_id, source, created_at DESC);

-- 7. Histórico de atendimento e mudanças de status de leads
CREATE TABLE IF NOT EXISTS public.lead_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  previous_status public.lead_status,
  new_status public.lead_status NOT NULL,
  note TEXT,
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_history_lead
  ON public.lead_history (lead_id, created_at DESC);

-- 8. Triggers updated_at
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'website_pages', 'website_posts', 'website_galleries', 'website_media', 'leads'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 9. Seed idempotente das páginas institucionais padrão
INSERT INTO public.website_pages (
  school_id, slug, title, subtitle, content_json, seo_title, seo_description, is_published
)
SELECT
  s.id,
  p.slug,
  p.title,
  p.subtitle,
  p.content_json,
  p.seo_title,
  p.seo_description,
  TRUE
FROM public.schools s
CROSS JOIN (
  VALUES
    (
      'home',
      'Arte, disciplina e movimento para todas as idades',
      'Formação em dança com acolhimento, metodologia estruturada e espetáculos inesquecíveis.',
      jsonb_build_object(
        'hero_badge', 'Matrículas Abertas',
        'primary_cta_label', 'Agendar Aula Experimental',
        'primary_cta_href', '/site/aula-experimental',
        'secondary_cta_label', 'Conhecer Modalidades',
        'secondary_cta_href', '/site/modalidades',
        'highlights', jsonb_build_array(
          jsonb_build_object('title', 'Ensino por faixa etária', 'description', 'Turmas organizadas do Ballet Baby ao Adulto com acompanhamento próximo.'),
          jsonb_build_object('title', 'Professores especializados', 'description', 'Equipe pedagógica dedicada à técnica, musicalidade e bem-estar.'),
          jsonb_build_object('title', 'Espetáculos anuais', 'description', 'Produções completas em teatro com bilheteria digital integrada.')
        )
      ),
      'Escola de Dança — Aulas de Ballet, Jazz e Dança Contemporânea',
      'Conheça nossas modalidades, turmas, professores e agende sua aula experimental gratuita.'
    ),
    (
      'sobre',
      'Sobre a Nossa Escola',
      'Tradição, cuidado pedagógico e paixão pela dança em cada detalhe.',
      jsonb_build_object(
        'history', 'Nossa escola nasceu com o propósito de oferecer ensino de dança com excelência técnica, acolhimento familiar e formação artística completa. Atendemos crianças, jovens e adultos em um ambiente seguro e inspirador.',
        'mission', 'Desenvolver expressão artística, disciplina, postura e autoconfiança por meio da dança.',
        'vision', 'Ser referência regional em educação artística e produção de espetáculos.',
        'values', jsonb_build_array('Acolhimento', 'Excelência técnica', 'Respeito ao ritmo de cada aluno', 'Transparência com as famílias')
      ),
      'Sobre a Escola — História, Missão e Metodologia',
      'Conheça a história, metodologia pedagógica e valores da nossa escola de dança.'
    ),
    (
      'contato',
      'Fale Conosco',
      'Tire dúvidas sobre turmas, horários, valores e agende uma visita à escola.',
      jsonb_build_object(
        'address', 'Informe o endereço completo da escola no CMS (/admin/website).',
        'opening_hours', 'Segunda a Sexta: 08h às 20h · Sábado: 08h às 13h',
        'instagram_url', '',
        'whatsapp_number', ''
      ),
      'Contato — Localização e Atendimento',
      'Entre em contato com a secretaria da escola ou envie uma mensagem online.'
    )
) AS p(slug, title, subtitle, content_json, seo_title, seo_description)
ON CONFLICT (school_id, slug) DO NOTHING;

-- 10. RLS (Row Level Security)
ALTER TABLE public.website_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_galleries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_history ENABLE ROW LEVEL SECURITY;

-- Função auxiliar para quem gerencia CMS
CREATE OR REPLACE FUNCTION public.is_website_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role()::TEXT IN ('admin', 'communication'), FALSE);
$$;

-- website_pages: leitura pública das publicadas; gestão admin/communication
DROP POLICY IF EXISTS "website_pages_select_public_or_staff" ON public.website_pages;
CREATE POLICY "website_pages_select_public_or_staff" ON public.website_pages
  FOR SELECT USING (
    is_published = TRUE
    OR (school_id = public.current_user_school_id() AND public.is_website_manager())
  );

DROP POLICY IF EXISTS "website_pages_manage" ON public.website_pages;
CREATE POLICY "website_pages_manage" ON public.website_pages
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_website_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_website_manager());

-- website_posts
DROP POLICY IF EXISTS "website_posts_select_public_or_staff" ON public.website_posts;
CREATE POLICY "website_posts_select_public_or_staff" ON public.website_posts
  FOR SELECT USING (
    status = 'published'
    OR (school_id = public.current_user_school_id() AND public.is_website_manager())
  );

DROP POLICY IF EXISTS "website_posts_manage" ON public.website_posts;
CREATE POLICY "website_posts_manage" ON public.website_posts
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_website_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_website_manager());

-- website_galleries
DROP POLICY IF EXISTS "website_galleries_select_public_or_staff" ON public.website_galleries;
CREATE POLICY "website_galleries_select_public_or_staff" ON public.website_galleries
  FOR SELECT USING (
    is_published = TRUE
    OR (school_id = public.current_user_school_id() AND public.is_website_manager())
  );

DROP POLICY IF EXISTS "website_galleries_manage" ON public.website_galleries;
CREATE POLICY "website_galleries_manage" ON public.website_galleries
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_website_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_website_manager());

-- website_media
DROP POLICY IF EXISTS "website_media_select_public_or_staff" ON public.website_media;
CREATE POLICY "website_media_select_public_or_staff" ON public.website_media
  FOR SELECT USING (
    gallery_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.website_galleries g
      WHERE g.id = website_media.gallery_id AND g.is_published = TRUE
    )
    OR (school_id = public.current_user_school_id() AND public.is_website_manager())
  );

DROP POLICY IF EXISTS "website_media_manage" ON public.website_media;
CREATE POLICY "website_media_manage" ON public.website_media
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_website_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_website_manager());

-- leads & lead_history: ESTRITAMENTE PRIVADOS PARA EQUIPE AUTORIZADA (NUNCA leitura pública)
DROP POLICY IF EXISTS "leads_select_staff" ON public.leads;
CREATE POLICY "leads_select_staff" ON public.leads
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'secretary', 'communication')
  );

DROP POLICY IF EXISTS "leads_manage_staff" ON public.leads;
CREATE POLICY "leads_manage_staff" ON public.leads
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'secretary', 'communication')
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'secretary', 'communication')
  );

DROP POLICY IF EXISTS "lead_history_select_staff" ON public.lead_history;
CREATE POLICY "lead_history_select_staff" ON public.lead_history
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'secretary', 'communication')
  );

DROP POLICY IF EXISTS "lead_history_insert_staff" ON public.lead_history;
CREATE POLICY "lead_history_insert_staff" ON public.lead_history
  FOR INSERT WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'secretary', 'communication')
  );

-- 11. RPC: Conversão idempotente e sem duplicidade de Lead em Aluno + Responsável
CREATE OR REPLACE FUNCTION public.convert_lead_to_student(
  p_lead_id UUID,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_school_id UUID;
  v_lead RECORD;
  v_student_id UUID;
  v_guardian_id UUID := NULL;
  v_reused_student BOOLEAN := FALSE;
  v_reused_guardian BOOLEAN := FALSE;
  v_clean_email TEXT;
  v_clean_phone TEXT;
  v_clean_wa TEXT;
BEGIN
  IF v_uid IS NULL OR NOT public.is_school_manager() THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administração ou secretaria podem converter leads em alunos.';
  END IF;

  v_school_id := public.current_user_school_id();

  SELECT * INTO v_lead
  FROM public.leads
  WHERE id = p_lead_id AND school_id = v_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Lead não encontrado.';
  END IF;

  -- Idempotência: se já foi convertido, retorna o vínculo existente
  IF v_lead.status = 'converted' AND v_lead.converted_student_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'already_converted', TRUE,
      'student_id', v_lead.converted_student_id,
      'guardian_id', v_lead.converted_guardian_id,
      'reused_student', TRUE,
      'reused_guardian', v_lead.converted_guardian_id IS NOT NULL
    );
  END IF;

  v_clean_email := NULLIF(LOWER(TRIM(COALESCE(v_lead.email, ''))), '');
  v_clean_phone := NULLIF(REGEXP_REPLACE(COALESCE(v_lead.phone, ''), '\D', '', 'g'), '');
  v_clean_wa := NULLIF(REGEXP_REPLACE(COALESCE(v_lead.whatsapp, ''), '\D', '', 'g'), '');

  -- 1. Busca aluno já existente para evitar duplicidade
  SELECT s.id INTO v_student_id
  FROM public.students s
  WHERE s.school_id = v_school_id
    AND LOWER(TRIM(s.full_name)) = LOWER(TRIM(v_lead.student_name))
    AND (
      (v_clean_email IS NOT NULL AND LOWER(TRIM(COALESCE(s.email, ''))) = v_clean_email)
      OR (v_clean_phone IS NOT NULL AND REGEXP_REPLACE(COALESCE(s.phone, ''), '\D', '', 'g') = v_clean_phone)
      OR (v_clean_email IS NULL AND v_clean_phone IS NULL)
    )
  LIMIT 1;

  IF v_student_id IS NOT NULL THEN
    v_reused_student := TRUE;
  ELSE
    INSERT INTO public.students (
      school_id, full_name, phone, email, status, notes
    )
    VALUES (
      v_school_id,
      TRIM(v_lead.student_name),
      NULLIF(TRIM(COALESCE(v_lead.phone, v_lead.whatsapp, '')), ''),
      v_clean_email,
      'pre_registered',
      CONCAT_WS(
        ' | ',
        'Origem: Website (' || v_lead.source::TEXT || ')',
        CASE WHEN v_lead.modality_interest_text IS NOT NULL THEN 'Interesse: ' || v_lead.modality_interest_text ELSE NULL END,
        NULLIF(TRIM(COALESCE(v_lead.notes, '')), '')
      )
    )
    RETURNING id INTO v_student_id;
  END IF;

  -- 2. Reutiliza ou cria responsável caso informado no lead
  IF NULLIF(TRIM(COALESCE(v_lead.guardian_name, '')), '') IS NOT NULL THEN
    SELECT g.id INTO v_guardian_id
    FROM public.guardians g
    WHERE g.school_id = v_school_id
      AND (
        (v_clean_email IS NOT NULL AND LOWER(TRIM(COALESCE(g.email, ''))) = v_clean_email)
        OR (v_clean_wa IS NOT NULL AND REGEXP_REPLACE(COALESCE(g.whatsapp, ''), '\D', '', 'g') = v_clean_wa)
        OR LOWER(TRIM(g.full_name)) = LOWER(TRIM(v_lead.guardian_name))
      )
    LIMIT 1;

    IF v_guardian_id IS NOT NULL THEN
      v_reused_guardian := TRUE;
    ELSE
      INSERT INTO public.guardians (
        school_id, full_name, phone, whatsapp, email, relationship
      )
      VALUES (
        v_school_id,
        TRIM(v_lead.guardian_name),
        NULLIF(TRIM(COALESCE(v_lead.phone, '')), ''),
        NULLIF(TRIM(COALESCE(v_lead.whatsapp, v_lead.phone, '')), ''),
        v_clean_email,
        'Responsável'
      )
      RETURNING id INTO v_guardian_id;
    END IF;

    INSERT INTO public.student_guardians (
      school_id, student_id, guardian_id, relationship, is_legal_guardian, is_financial_guardian
    )
    VALUES (
      v_school_id, v_student_id, v_guardian_id, 'Responsável', TRUE, TRUE
    )
    ON CONFLICT (student_id, guardian_id) DO NOTHING;
  END IF;

  -- 3. Atualiza lead e registra histórico + auditoria
  UPDATE public.leads
  SET
    status = 'converted',
    converted_student_id = v_student_id,
    converted_guardian_id = v_guardian_id,
    converted_at = NOW()
  WHERE id = v_lead.id;

  INSERT INTO public.lead_history (
    school_id, lead_id, previous_status, new_status, note, actor_id
  )
  VALUES (
    v_school_id,
    v_lead.id,
    v_lead.status,
    'converted',
    COALESCE(NULLIF(TRIM(COALESCE(p_note, '')), ''), 'Lead convertido em cadastro de aluno.'),
    v_uid
  );

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    v_school_id,
    v_uid,
    'LEAD_CONVERTED_TO_STUDENT',
    'leads',
    v_lead.id,
    jsonb_build_object(
      'student_id', v_student_id,
      'guardian_id', v_guardian_id,
      'reused_student', v_reused_student,
      'reused_guardian', v_reused_guardian
    )
  );

  RETURN jsonb_build_object(
    'already_converted', FALSE,
    'student_id', v_student_id,
    'guardian_id', v_guardian_id,
    'reused_student', v_reused_student,
    'reused_guardian', v_reused_guardian
  );
END;
$$;

-- 12. Bucket público de mídias institucionais no Supabase Storage
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'website-media',
  'website-media',
  TRUE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- 13. Revogação explícita de PUBLIC/anon na RPC de conversão
REVOKE ALL ON FUNCTION public.convert_lead_to_student(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.convert_lead_to_student(UUID, TEXT) TO authenticated, service_role;
