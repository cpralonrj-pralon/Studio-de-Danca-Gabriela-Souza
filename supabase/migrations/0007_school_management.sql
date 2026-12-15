-- ============================================================================
-- BalletTicket V2.0 — Migration 0007: Modulo de Gestao Escolar (Fase 2)
-- 12 tabelas, controle de capacidade automatico, historico contratual,
-- RLS rigoroso (incluindo escopo de Professor e Responsavel) e Storage privado.
-- Nao-destrutiva: preserva integralmente todas as tabelas anteriores.
-- ============================================================================

-- 1. Enums do dominio escolar
DO $$ BEGIN
  CREATE TYPE public.student_status AS ENUM (
    'pre_registered',
    'active',
    'inactive',
    'paused',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.class_status AS ENUM (
    'active',
    'full',
    'paused',
    'archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.enrollment_status AS ENUM (
    'active',
    'suspended',
    'paused',
    'cancelled',
    'completed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.attendance_status AS ENUM (
    'present',
    'absent',
    'justified',
    'class_cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Sequencia para numero legivel de matricula (ex.: MAT-2026-00001)
CREATE SEQUENCE IF NOT EXISTS public.enrollment_number_seq START WITH 1 INCREMENT BY 1;

-- 2. students
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  birth_date DATE,
  cpf TEXT,
  photo_path TEXT,
  address TEXT,
  phone TEXT,
  email TEXT,
  joined_at DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  status public.student_status NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_students_school_cpf
  ON public.students (school_id, cpf)
  WHERE cpf IS NOT NULL AND LENGTH(TRIM(cpf)) > 0;

-- 3. guardians (responsaveis legais e financeiros)
CREATE TABLE IF NOT EXISTS public.guardians (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID UNIQUE REFERENCES public.users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  cpf TEXT,
  phone TEXT,
  whatsapp TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_guardians_school_cpf
  ON public.guardians (school_id, cpf)
  WHERE cpf IS NOT NULL AND LENGTH(TRIM(cpf)) > 0;

-- 4. student_guardians (vinculo N:N com controle legal e financeiro)
CREATE TABLE IF NOT EXISTS public.student_guardians (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  guardian_id UUID NOT NULL REFERENCES public.guardians(id) ON DELETE CASCADE,
  relationship TEXT NOT NULL DEFAULT 'Responsável',
  is_legal_guardian BOOLEAN NOT NULL DEFAULT FALSE,
  is_financial_guardian BOOLEAN NOT NULL DEFAULT FALSE,
  is_primary_contact BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_student_guardians_pair UNIQUE (student_id, guardian_id)
);

-- 5. teachers (professores)
CREATE TABLE IF NOT EXISTS public.teachers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID UNIQUE REFERENCES public.users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  cpf TEXT,
  phone TEXT,
  email TEXT,
  specialties TEXT[] NOT NULL DEFAULT '{}',
  bio TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. modalities (modalidades de danca)
CREATE TABLE IF NOT EXISTS public.modalities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  age_range TEXT,
  default_enrollment_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (default_enrollment_fee_cents >= 0),
  default_monthly_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (default_monthly_fee_cents >= 0),
  color TEXT NOT NULL DEFAULT '#6D2842',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_modalities_school_slug UNIQUE (school_id, slug)
);

-- 7. classes (turmas)
CREATE TABLE IF NOT EXISTS public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  modality_id UUID NOT NULL REFERENCES public.modalities(id) ON DELETE RESTRICT,
  teacher_id UUID REFERENCES public.teachers(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  age_range TEXT,
  room TEXT,
  capacity INTEGER NOT NULL DEFAULT 15 CHECK (capacity >= 1),
  status public.class_status NOT NULL DEFAULT 'active',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. class_schedules (dias e horarios da turma)
CREATE TABLE IF NOT EXISTS public.class_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_class_schedule_times CHECK (end_time > start_time)
);

-- 9. enrollments (matriculas)
CREATE TABLE IF NOT EXISTS public.enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  enrollment_number TEXT NOT NULL UNIQUE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  financial_guardian_id UUID NOT NULL REFERENCES public.guardians(id) ON DELETE RESTRICT,
  modality_id UUID NOT NULL REFERENCES public.modalities(id) ON DELETE RESTRICT,
  class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  end_date DATE,
  enrollment_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (enrollment_fee_cents >= 0),
  monthly_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (monthly_fee_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  scholarship_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (scholarship_percent >= 0 AND scholarship_percent <= 100),
  due_day SMALLINT NOT NULL DEFAULT 10 CHECK (due_day BETWEEN 1 AND 28),
  status public.enrollment_status NOT NULL DEFAULT 'active',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. enrollment_history (historico imutavel de alteracoes contratuais e financeiras)
CREATE TABLE IF NOT EXISTS public.enrollment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  enrollment_id UUID NOT NULL REFERENCES public.enrollments(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  previous_data JSONB,
  new_data JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. class_students (enturmacao ativa com controle de capacidade automatico)
CREATE TABLE IF NOT EXISTS public.class_students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  enrollment_id UUID REFERENCES public.enrollments(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'transferred', 'removed')),
  joined_at DATE NOT NULL DEFAULT CURRENT_DATE,
  left_at DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_class_students_active
  ON public.class_students (class_id, student_id)
  WHERE status = 'active';

-- 12. attendance_records (controle de frequencia; nunca altera cobrancas)
CREATE TABLE IF NOT EXISTS public.attendance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  status public.attendance_status NOT NULL,
  notes TEXT,
  recorded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_attendance_class_student_date UNIQUE (class_id, student_id, attendance_date)
);

-- 13. student_documents (metadados de arquivos privados no Supabase Storage)
CREATE TABLE IF NOT EXISTS public.student_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (
    document_type IN (
      'rg_cpf',
      'medical_certificate',
      'enrollment_contract',
      'image_consent',
      'photo',
      'other'
    )
  ),
  title TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mime_type TEXT,
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indices de performance
CREATE INDEX IF NOT EXISTS idx_students_school_name ON public.students (school_id, full_name);
CREATE INDEX IF NOT EXISTS idx_students_school_status ON public.students (school_id, status);
CREATE INDEX IF NOT EXISTS idx_guardians_school_name ON public.guardians (school_id, full_name);
CREATE INDEX IF NOT EXISTS idx_guardians_user ON public.guardians (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_student_guardians_student ON public.student_guardians (student_id);
CREATE INDEX IF NOT EXISTS idx_student_guardians_guardian ON public.student_guardians (guardian_id);
CREATE INDEX IF NOT EXISTS idx_teachers_school ON public.teachers (school_id, is_active);
CREATE INDEX IF NOT EXISTS idx_teachers_user ON public.teachers (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_modalities_school ON public.modalities (school_id, display_order);
CREATE INDEX IF NOT EXISTS idx_classes_school_modality ON public.classes (school_id, modality_id, status);
CREATE INDEX IF NOT EXISTS idx_classes_teacher ON public.classes (teacher_id);
CREATE INDEX IF NOT EXISTS idx_class_schedules_class ON public.class_schedules (class_id, day_of_week, start_time);
CREATE INDEX IF NOT EXISTS idx_enrollments_school_status ON public.enrollments (school_id, status);
CREATE INDEX IF NOT EXISTS idx_enrollments_student ON public.enrollments (student_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_guardian ON public.enrollments (financial_guardian_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_class ON public.enrollments (class_id);
CREATE INDEX IF NOT EXISTS idx_enrollment_history_enrollment ON public.enrollment_history (enrollment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_class_students_class_active ON public.class_students (class_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_class_students_student ON public.class_students (student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_class_date ON public.attendance_records (class_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_student_date ON public.attendance_records (student_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_student_documents_student ON public.student_documents (student_id, created_at DESC);

-- Triggers de updated_at
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'students', 'guardians', 'student_guardians', 'teachers', 'modalities',
    'classes', 'enrollments', 'class_students', 'attendance_records'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 14. Controle automatico de capacidade da turma (lock pessimista em classes)
CREATE OR REPLACE FUNCTION public.enforce_class_capacity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class RECORD;
  v_active_count INTEGER;
BEGIN
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status <> 'active' OR OLD.class_id <> NEW.class_id) THEN
    SELECT id, capacity, status INTO v_class
    FROM public.classes
    WHERE id = NEW.class_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'CLASS_NOT_FOUND: Turma não encontrada.';
    END IF;

    IF v_class.status IN ('paused', 'archived') THEN
      RAISE EXCEPTION 'CLASS_CLOSED: Esta turma não aceita novas matrículas (status: %).', v_class.status;
    END IF;

    SELECT COUNT(*) INTO v_active_count
    FROM public.class_students
    WHERE class_id = NEW.class_id
      AND status = 'active'
      AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::UUID);

    IF v_active_count >= v_class.capacity THEN
      RAISE EXCEPTION 'CLASS_FULL: A turma atingiu sua capacidade máxima de % aluno(s).', v_class.capacity;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_class_capacity ON public.class_students;
CREATE TRIGGER trg_enforce_class_capacity
  BEFORE INSERT OR UPDATE ON public.class_students
  FOR EACH ROW EXECUTE FUNCTION public.enforce_class_capacity();

CREATE OR REPLACE FUNCTION public.sync_class_full_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_class_id UUID;
  v_active_count INTEGER;
  v_capacity INTEGER;
  v_status public.class_status;
BEGIN
  FOR v_target_class_id IN
    SELECT DISTINCT cid FROM (
      SELECT CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.class_id ELSE NULL END AS cid
      UNION ALL
      SELECT CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.class_id ELSE NULL END AS cid
    ) t
    WHERE cid IS NOT NULL
  LOOP
    SELECT capacity, status INTO v_capacity, v_status
    FROM public.classes
    WHERE id = v_target_class_id;

    IF v_status IN ('active', 'full') THEN
      SELECT COUNT(*) INTO v_active_count
      FROM public.class_students
      WHERE class_id = v_target_class_id AND status = 'active';

      IF v_active_count >= v_capacity AND v_status <> 'full' THEN
        UPDATE public.classes SET status = 'full' WHERE id = v_target_class_id;
      ELSIF v_active_count < v_capacity AND v_status = 'full' THEN
        UPDATE public.classes SET status = 'active' WHERE id = v_target_class_id;
      END IF;
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_class_full_status ON public.class_students;
CREATE TRIGGER trg_sync_class_full_status
  AFTER INSERT OR UPDATE OR DELETE ON public.class_students
  FOR EACH ROW EXECUTE FUNCTION public.sync_class_full_status();

-- 15. Funcoes auxiliares de RLS escolar (Professor e Responsavel)
CREATE OR REPLACE FUNCTION public.is_school_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role()::TEXT IN ('admin', 'secretary'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_of_class(p_class_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.classes c
    JOIN public.teachers t ON t.id = c.teacher_id
    WHERE c.id = p_class_id
      AND c.school_id = public.current_user_school_id()
      AND t.user_id = auth.uid()
      AND t.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_of_student(p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.class_students cs
    JOIN public.classes c ON c.id = cs.class_id
    JOIN public.teachers t ON t.id = c.teacher_id
    WHERE cs.student_id = p_student_id
      AND cs.status = 'active'
      AND c.school_id = public.current_user_school_id()
      AND t.user_id = auth.uid()
      AND t.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_guardian_of_student(p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.student_guardians sg
    JOIN public.guardians g ON g.id = sg.guardian_id
    WHERE sg.student_id = p_student_id
      AND g.school_id = public.current_user_school_id()
      AND g.user_id = auth.uid()
  );
$$;

-- 16. Habilitar RLS em todas as 12 novas tabelas
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modalities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_documents ENABLE ROW LEVEL SECURITY;

-- students
DROP POLICY IF EXISTS "students_select_authorized" ON public.students;
CREATE POLICY "students_select_authorized" ON public.students
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'secretary', 'finance')
      OR public.is_teacher_of_student(id)
      OR public.is_guardian_of_student(id)
    )
  );

DROP POLICY IF EXISTS "students_manage_school" ON public.students;
CREATE POLICY "students_manage_school" ON public.students
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- guardians
DROP POLICY IF EXISTS "guardians_select_authorized" ON public.guardians;
CREATE POLICY "guardians_select_authorized" ON public.guardians
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'secretary', 'finance')
      OR user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "guardians_manage_school" ON public.guardians;
CREATE POLICY "guardians_manage_school" ON public.guardians
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- student_guardians
DROP POLICY IF EXISTS "student_guardians_select_authorized" ON public.student_guardians;
CREATE POLICY "student_guardians_select_authorized" ON public.student_guardians
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'secretary', 'finance')
      OR public.is_guardian_of_student(student_id)
    )
  );

DROP POLICY IF EXISTS "student_guardians_manage_school" ON public.student_guardians;
CREATE POLICY "student_guardians_manage_school" ON public.student_guardians
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- teachers
DROP POLICY IF EXISTS "teachers_select_school" ON public.teachers;
CREATE POLICY "teachers_select_school" ON public.teachers
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (public.is_staff() OR public.is_guardian())
  );

DROP POLICY IF EXISTS "teachers_manage_school" ON public.teachers;
CREATE POLICY "teachers_manage_school" ON public.teachers
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- modalities
DROP POLICY IF EXISTS "modalities_select_school" ON public.modalities;
CREATE POLICY "modalities_select_school" ON public.modalities
  FOR SELECT USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "modalities_manage_school" ON public.modalities;
CREATE POLICY "modalities_manage_school" ON public.modalities
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- classes
DROP POLICY IF EXISTS "classes_select_authorized" ON public.classes;
CREATE POLICY "classes_select_authorized" ON public.classes
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'secretary', 'finance', 'communication')
      OR public.is_teacher_of_class(id)
      OR EXISTS (
        SELECT 1 FROM public.class_students cs
        WHERE cs.class_id = classes.id
          AND cs.status = 'active'
          AND public.is_guardian_of_student(cs.student_id)
      )
    )
  );

DROP POLICY IF EXISTS "classes_manage_school" ON public.classes;
CREATE POLICY "classes_manage_school" ON public.classes
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- class_schedules
DROP POLICY IF EXISTS "class_schedules_select_school" ON public.class_schedules;
CREATE POLICY "class_schedules_select_school" ON public.class_schedules
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND EXISTS (SELECT 1 FROM public.classes c WHERE c.id = class_schedules.class_id)
  );

DROP POLICY IF EXISTS "class_schedules_manage_school" ON public.class_schedules;
CREATE POLICY "class_schedules_manage_school" ON public.class_schedules
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- enrollments
DROP POLICY IF EXISTS "enrollments_select_authorized" ON public.enrollments;
CREATE POLICY "enrollments_select_authorized" ON public.enrollments
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'secretary', 'finance')
      OR public.is_guardian_of_student(student_id)
    )
  );

DROP POLICY IF EXISTS "enrollments_manage_school" ON public.enrollments;
CREATE POLICY "enrollments_manage_school" ON public.enrollments
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- enrollment_history (somente leitura + insercao; historico nunca e apagado)
DROP POLICY IF EXISTS "enrollment_history_select_authorized" ON public.enrollment_history;
CREATE POLICY "enrollment_history_select_authorized" ON public.enrollment_history
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND public.current_user_role()::TEXT IN ('admin', 'secretary', 'finance')
  );

DROP POLICY IF EXISTS "enrollment_history_insert_school" ON public.enrollment_history;
CREATE POLICY "enrollment_history_insert_school" ON public.enrollment_history
  FOR INSERT WITH CHECK (
    school_id = public.current_user_school_id()
    AND public.is_school_manager()
  );

-- class_students
DROP POLICY IF EXISTS "class_students_select_authorized" ON public.class_students;
CREATE POLICY "class_students_select_authorized" ON public.class_students
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'secretary', 'finance')
      OR public.is_teacher_of_class(class_id)
      OR public.is_guardian_of_student(student_id)
    )
  );

DROP POLICY IF EXISTS "class_students_manage_school" ON public.class_students;
CREATE POLICY "class_students_manage_school" ON public.class_students
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- attendance_records (professores somente em suas proprias turmas)
DROP POLICY IF EXISTS "attendance_select_authorized" ON public.attendance_records;
CREATE POLICY "attendance_select_authorized" ON public.attendance_records
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'secretary', 'finance')
      OR public.is_teacher_of_class(class_id)
      OR public.is_guardian_of_student(student_id)
    )
  );

DROP POLICY IF EXISTS "attendance_manage_authorized" ON public.attendance_records;
CREATE POLICY "attendance_manage_authorized" ON public.attendance_records
  FOR ALL USING (
    school_id = public.current_user_school_id()
    AND (public.is_school_manager() OR public.is_teacher_of_class(class_id))
  )
  WITH CHECK (
    school_id = public.current_user_school_id()
    AND (public.is_school_manager() OR public.is_teacher_of_class(class_id))
  );

-- student_documents (arquivos privados LGPD)
DROP POLICY IF EXISTS "student_documents_select_authorized" ON public.student_documents;
CREATE POLICY "student_documents_select_authorized" ON public.student_documents
  FOR SELECT USING (
    school_id = public.current_user_school_id()
    AND (
      public.current_user_role()::TEXT IN ('admin', 'secretary')
      OR public.is_guardian_of_student(student_id)
    )
  );

DROP POLICY IF EXISTS "student_documents_manage_school" ON public.student_documents;
CREATE POLICY "student_documents_manage_school" ON public.student_documents
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_school_manager())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_school_manager());

-- 17. RPC transacional para criar matricula + enturmar + historico + auditoria
CREATE OR REPLACE FUNCTION public.create_school_enrollment(
  p_student_id UUID,
  p_financial_guardian_id UUID,
  p_modality_id UUID,
  p_class_id UUID DEFAULT NULL,
  p_start_date DATE DEFAULT CURRENT_DATE,
  p_enrollment_fee_cents INTEGER DEFAULT 0,
  p_monthly_fee_cents INTEGER DEFAULT 0,
  p_discount_cents INTEGER DEFAULT 0,
  p_discount_percent NUMERIC DEFAULT 0,
  p_scholarship_percent NUMERIC DEFAULT 0,
  p_due_day SMALLINT DEFAULT 10,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_school_id UUID;
  v_enrollment_id UUID;
  v_enrollment_number TEXT;
  v_student RECORD;
  v_guardian RECORD;
  v_modality RECORD;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_school_manager() THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administradores e secretaria podem criar matrículas.';
  END IF;

  v_school_id := public.current_user_school_id();

  SELECT id, full_name, status INTO v_student
  FROM public.students
  WHERE id = p_student_id AND school_id = v_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Aluno não encontrado.';
  END IF;

  SELECT id, full_name INTO v_guardian
  FROM public.guardians
  WHERE id = p_financial_guardian_id AND school_id = v_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Responsável financeiro não encontrado.';
  END IF;

  SELECT id, name INTO v_modality
  FROM public.modalities
  WHERE id = p_modality_id AND school_id = v_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Modalidade não encontrada.';
  END IF;

  v_enrollment_number := 'MAT-' || TO_CHAR(p_start_date, 'YYYY') || '-' || LPAD(NEXTVAL('public.enrollment_number_seq')::TEXT, 5, '0');

  INSERT INTO public.enrollments (
    school_id, enrollment_number, student_id, financial_guardian_id, modality_id, class_id,
    start_date, enrollment_fee_cents, monthly_fee_cents, discount_cents,
    discount_percent, scholarship_percent, due_day, status, notes
  )
  VALUES (
    v_school_id, v_enrollment_number, p_student_id, p_financial_guardian_id, p_modality_id, p_class_id,
    p_start_date, p_enrollment_fee_cents, p_monthly_fee_cents, p_discount_cents,
    p_discount_percent, p_scholarship_percent, p_due_day, 'active', NULLIF(TRIM(COALESCE(p_notes, '')), '')
  )
  RETURNING id INTO v_enrollment_id;

  -- Garante vinculo do responsavel financeiro na tabela student_guardians
  INSERT INTO public.student_guardians (
    school_id, student_id, guardian_id, relationship, is_financial_guardian
  )
  VALUES (v_school_id, p_student_id, p_financial_guardian_id, 'Responsável Financeiro', TRUE)
  ON CONFLICT (student_id, guardian_id)
  DO UPDATE SET is_financial_guardian = TRUE;

  -- Ativa o aluno automaticamente caso estivesse pre-cadastrado ou inativo
  IF v_student.status IN ('pre_registered', 'inactive') THEN
    UPDATE public.students SET status = 'active' WHERE id = p_student_id;
  END IF;

  -- Enturma automaticamente (dispara trigger de capacidade com lock FOR UPDATE)
  IF p_class_id IS NOT NULL THEN
    INSERT INTO public.class_students (school_id, class_id, student_id, enrollment_id, status, joined_at)
    VALUES (v_school_id, p_class_id, p_student_id, v_enrollment_id, 'active', p_start_date)
    ON CONFLICT (class_id, student_id) WHERE status = 'active'
    DO UPDATE SET enrollment_id = EXCLUDED.enrollment_id;
  END IF;

  INSERT INTO public.enrollment_history (
    school_id, enrollment_id, action, actor_id, new_data, reason
  )
  VALUES (
    v_school_id, v_enrollment_id, 'created', v_actor_id,
    jsonb_build_object(
      'enrollment_number', v_enrollment_number,
      'class_id', p_class_id,
      'modality_id', p_modality_id,
      'enrollment_fee_cents', p_enrollment_fee_cents,
      'monthly_fee_cents', p_monthly_fee_cents,
      'discount_cents', p_discount_cents,
      'discount_percent', p_discount_percent,
      'scholarship_percent', p_scholarship_percent,
      'due_day', p_due_day
    ),
    'Matrícula inicial registrada'
  );

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    v_school_id, v_actor_id, 'ENROLLMENT_CREATED', 'enrollments', v_enrollment_id,
    jsonb_build_object(
      'enrollment_number', v_enrollment_number,
      'student_id', p_student_id,
      'class_id', p_class_id,
      'monthly_fee_cents', p_monthly_fee_cents
    )
  );

  RETURN jsonb_build_object(
    'enrollment_id', v_enrollment_id,
    'enrollment_number', v_enrollment_number
  );
END;
$$;

-- 18. Bucket privado de documentos dos alunos no Supabase Storage (LGPD)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'student-documents',
  'student-documents',
  FALSE,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- Revogacoes e permissoes minimas das funcoes novas
REVOKE ALL ON FUNCTION public.is_school_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_school_manager() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_teacher_of_class(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_teacher_of_class(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_teacher_of_student(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_teacher_of_student(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_guardian_of_student(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_guardian_of_student(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_school_enrollment(
  UUID, UUID, UUID, UUID, DATE, INTEGER, INTEGER, INTEGER, NUMERIC, NUMERIC, SMALLINT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_school_enrollment(
  UUID, UUID, UUID, UUID, DATE, INTEGER, INTEGER, INTEGER, NUMERIC, NUMERIC, SMALLINT, TEXT
) TO authenticated, service_role;
