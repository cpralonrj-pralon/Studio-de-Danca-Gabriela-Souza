-- ============================================================================
-- BalletTicket — Migration 0004: Estrutura Base do Teatro Bangu Shopping
-- (Apenas teatro, 2 pisos e setores iniciais — SEM inventar fileiras ou assentos)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_default_teatro_bangu_venue(p_school_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_venue_id UUID;
  v_floor1_id UUID;
  v_floor2_id UUID;
BEGIN
  -- Evita duplicacao caso o teatro ja exista para a escola
  SELECT id INTO v_venue_id
  FROM public.venues
  WHERE school_id = p_school_id AND name = 'Teatro Bangu Shopping'
  LIMIT 1;

  IF v_venue_id IS NOT NULL THEN
    RETURN v_venue_id;
  END IF;

  INSERT INTO public.venues (school_id, name, address, city, state, description, capacity)
  VALUES (
    p_school_id,
    'Teatro Bangu Shopping',
    'Rua Fonseca, 240 — Bangu Shopping',
    'Rio de Janeiro',
    'RJ',
    'Planta base com 1º Piso (Plateia e Camarotes) e 2º Piso (Balcão). Fileiras e assentos configuráveis pelo administrador.',
    0
  )
  RETURNING id INTO v_venue_id;

  -- 1o Piso — Plateia
  INSERT INTO public.venue_floors (
    venue_id, name, floor_number, description, capacity, display_order, layout_metadata
  )
  VALUES (
    v_venue_id,
    '1º Piso — Plateia',
    1,
    'Plateia principal com corredor central, saídas de emergência laterais e camarotes laterais opcionais.',
    0,
    1,
    jsonb_build_object(
      'row_label_position', 'center',
      'top_barrier_label', 'PALCO',
      'bottom_access_label', 'Acesso Plateia',
      'side_exit_label', 'Saída de Emergência'
    )
  )
  RETURNING id INTO v_floor1_id;

  INSERT INTO public.sectors (
    venue_floor_id, name, code, placement, color, default_price_cents, display_order, description
  )
  VALUES
    (v_floor1_id, 'Plateia', 'PLAT', 'main', '#6D2842', 8000, 1, 'Setor principal do 1º Piso'),
    (v_floor1_id, 'Camarote Esquerdo', 'CAM-E', 'left_wing', '#8B5E3C', 10000, 2, 'Camarote lateral esquerdo (opcional)'),
    (v_floor1_id, 'Camarote Direito', 'CAM-D', 'right_wing', '#8B5E3C', 10000, 3, 'Camarote lateral direito (opcional)');

  -- 2o Piso — Balcao
  INSERT INTO public.venue_floors (
    venue_id, name, floor_number, description, capacity, display_order, layout_metadata
  )
  VALUES (
    v_venue_id,
    '2º Piso — Balcão',
    2,
    'Balcão superior com guarda-corpo espelhado, aviso de visão parcial nas primeiras fileiras e cabines de som e luz no fundo.',
    0,
    2,
    jsonb_build_object(
      'row_label_position', 'sides',
      'top_barrier_label', 'Guarda-Corpo Espelhado',
      'bottom_access_label', 'Acesso ao setor balcão por escada',
      'partial_view_notice', 'Assentos das fileiras A e B possuem visão parcial'
    )
  )
  RETURNING id INTO v_floor2_id;

  INSERT INTO public.sectors (
    venue_floor_id, name, code, placement, color, default_price_cents, display_order, description
  )
  VALUES
    (v_floor2_id, 'Balcão', 'BALC', 'main', '#3B5978', 6000, 1, 'Setor principal do 2º Piso');

  RETURN v_venue_id;
END;
$$;

-- Helper de onboarding inicial: executavel via SQL Editor apos criar o primeiro usuario no Supabase Auth
CREATE OR REPLACE FUNCTION public.bootstrap_school_admin(
  p_auth_user_id UUID,
  p_email TEXT,
  p_full_name TEXT,
  p_school_name TEXT DEFAULT 'Escola de Balé',
  p_system_name TEXT DEFAULT 'BalletTicket'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school_id UUID;
BEGIN
  INSERT INTO public.schools (name, system_name)
  VALUES (p_school_name, p_system_name)
  RETURNING id INTO v_school_id;

  INSERT INTO public.users (id, school_id, full_name, email, role, is_active)
  VALUES (p_auth_user_id, v_school_id, p_full_name, p_email, 'admin', TRUE);

  PERFORM public.create_default_teatro_bangu_venue(v_school_id);

  RETURN v_school_id;
END;
$$;
