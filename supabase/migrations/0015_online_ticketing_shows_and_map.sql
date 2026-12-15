-- ============================================================================
-- BalletTicket — Fase 2: Bilheteria Online (Catálogo, Múltiplas Apresentações
-- e Mapa Interativo com 8 Estados + Realtime)
-- Migration não-destrutiva: 0015_online_ticketing_shows_and_map.sql
--
-- Regras críticas:
--   1. Preserva integralmente os 532 assentos do Teatro Bangu Shopping e todas
--      as vendas presenciais já existentes.
--   2. Adiciona agrupador opcional public.shows para múltiplas apresentações
--      de um mesmo espetáculo (cada public.events mantém seu inventário próprio
--      em public.event_seats — 100% retrocompatível com V1/V2).
--   3. Adiciona colunas aditivas de estado visual (hold_kind) e configuração
--      de vendas online sem alterar nenhuma tabela existente de forma destrutiva.
--   4. Habilita leitura pública anônima SOMENTE de geometria do teatro,
--      espetáculos publicados e disponibilidade anônima de assentos (ZERO PII).
-- ============================================================================

-- 1. Agrupador de espetáculos com múltiplas apresentações
CREATE TABLE IF NOT EXISTS public.shows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  description TEXT,
  cover_image_url TEXT,
  age_rating TEXT,
  important_info TEXT,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_shows_school_slug UNIQUE (school_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_shows_school_published
  ON public.shows (school_id, is_published, created_at DESC);

DROP TRIGGER IF EXISTS trg_shows_updated_at ON public.shows;
CREATE TRIGGER trg_shows_updated_at
  BEFORE UPDATE ON public.shows
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Extensão aditiva de public.events (cada linha = uma apresentação com inventário próprio)
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS show_id UUID REFERENCES public.shows(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS performance_label TEXT,
  ADD COLUMN IF NOT EXISTS cover_image_url TEXT,
  ADD COLUMN IF NOT EXISTS age_rating TEXT,
  ADD COLUMN IF NOT EXISTS important_info TEXT,
  ADD COLUMN IF NOT EXISTS max_tickets_per_order INTEGER NOT NULL DEFAULT 6 CHECK (max_tickets_per_order BETWEEN 1 AND 20),
  ADD COLUMN IF NOT EXISTS reservation_duration_minutes INTEGER NOT NULL DEFAULT 20 CHECK (reservation_duration_minutes BETWEEN 5 AND 60),
  ADD COLUMN IF NOT EXISTS payment_grace_minutes INTEGER NOT NULL DEFAULT 5 CHECK (payment_grace_minutes BETWEEN 1 AND 15),
  ADD COLUMN IF NOT EXISTS online_sales_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS public_sale_stage TEXT NOT NULL DEFAULT 'open' CHECK (
    public_sale_stage IN (
      'preparing',
      'announced',
      'awaiting_open',
      'waiting_room',
      'open',
      'sold_out',
      'closed',
      'cancelled'
    )
  );

CREATE INDEX IF NOT EXISTS idx_events_show_id
  ON public.events (show_id)
  WHERE show_id IS NOT NULL;

-- Backfill seguro do public_sale_stage para eventos pré-existentes
UPDATE public.events
SET public_sale_stage = CASE status::TEXT
  WHEN 'open' THEN 'open'
  WHEN 'preparing' THEN 'preparing'
  WHEN 'closed' THEN 'closed'
  WHEN 'completed' THEN 'closed'
  WHEN 'cancelled' THEN 'cancelled'
  ELSE 'preparing'
END
WHERE public_sale_stage = 'open' AND status::TEXT <> 'open';

-- 3. Extensão aditiva de public.event_seats para suportar os 8 estados visuais acessíveis
ALTER TABLE public.event_seats
  ADD COLUMN IF NOT EXISTS hold_kind TEXT CHECK (
    hold_kind IS NULL OR hold_kind IN (
      'online_reservation',
      'in_payment',
      'admin_hold',
      'complimentary',
      'blocked'
    )
  ),
  ADD COLUMN IF NOT EXISTS reserved_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reserved_session_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_event_seats_event_reserved_until
  ON public.event_seats (event_id, status, reserved_until)
  WHERE status = 'reserved';

-- Marca hold_kind = 'complimentary' em assentos já vendidos como cortesia (backfill não-destrutivo)
UPDATE public.event_seats es
SET hold_kind = 'complimentary'
WHERE es.status = 'sold'
  AND es.hold_kind IS NULL
  AND EXISTS (
    SELECT 1
    FROM public.sale_items si
    JOIN public.sales s ON s.id = si.sale_id
    WHERE si.event_seat_id = es.id
      AND si.status = 'active'
      AND s.sale_type = 'complimentary'
  );

-- 4. RLS para public.shows
ALTER TABLE public.shows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "shows_select_public_or_school" ON public.shows;
CREATE POLICY "shows_select_public_or_school" ON public.shows
  FOR SELECT USING (
    is_published = TRUE
    OR school_id = public.current_user_school_id()
  );

DROP POLICY IF EXISTS "shows_manage_admin" ON public.shows;
CREATE POLICY "shows_manage_admin" ON public.shows
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin());

-- 5. Políticas RLS aditivas de leitura pública anônima para catálogo e mapa de assentos
-- (ZERO exposição de customers, sales, payments, guardians ou dados pessoais!)
DROP POLICY IF EXISTS "events_select_public_online" ON public.events;
CREATE POLICY "events_select_public_online" ON public.events
  FOR SELECT USING (
    online_sales_enabled = TRUE
    AND status::TEXT IN ('preparing', 'open', 'closed')
  );

DROP POLICY IF EXISTS "venues_select_public_with_online_event" ON public.venues;
CREATE POLICY "venues_select_public_with_online_event" ON public.venues
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.venue_id = venues.id
        AND e.online_sales_enabled = TRUE
        AND e.status::TEXT IN ('preparing', 'open', 'closed')
    )
  );

DROP POLICY IF EXISTS "venue_floors_select_public_with_online_event" ON public.venue_floors;
CREATE POLICY "venue_floors_select_public_with_online_event" ON public.venue_floors
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.venue_id = venue_floors.venue_id
        AND e.online_sales_enabled = TRUE
        AND e.status::TEXT IN ('preparing', 'open', 'closed')
    )
  );

DROP POLICY IF EXISTS "sectors_select_public_with_online_event" ON public.sectors;
CREATE POLICY "sectors_select_public_with_online_event" ON public.sectors
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.venue_floors vf
      JOIN public.events e ON e.venue_id = vf.venue_id
      WHERE vf.id = sectors.venue_floor_id
        AND e.online_sales_enabled = TRUE
        AND e.status::TEXT IN ('preparing', 'open', 'closed')
    )
  );

DROP POLICY IF EXISTS "seating_rows_select_public_with_online_event" ON public.seating_rows;
CREATE POLICY "seating_rows_select_public_with_online_event" ON public.seating_rows
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.venue_floors vf
      JOIN public.events e ON e.venue_id = vf.venue_id
      WHERE vf.id = seating_rows.venue_floor_id
        AND e.online_sales_enabled = TRUE
        AND e.status::TEXT IN ('preparing', 'open', 'closed')
    )
  );

DROP POLICY IF EXISTS "seats_select_public_with_online_event" ON public.seats;
CREATE POLICY "seats_select_public_with_online_event" ON public.seats
  FOR SELECT USING (
    is_active = TRUE
    AND EXISTS (
      SELECT 1
      FROM public.seating_rows sr
      JOIN public.venue_floors vf ON vf.id = sr.venue_floor_id
      JOIN public.events e ON e.venue_id = vf.venue_id
      WHERE sr.id = seats.seating_row_id
        AND e.online_sales_enabled = TRUE
        AND e.status::TEXT IN ('preparing', 'open', 'closed')
    )
  );

DROP POLICY IF EXISTS "event_seats_select_public_online" ON public.event_seats;
CREATE POLICY "event_seats_select_public_online" ON public.event_seats
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_seats.event_id
        AND e.online_sales_enabled = TRUE
        AND e.status::TEXT IN ('preparing', 'open', 'closed')
    )
  );

-- 6. Publicação no Supabase Realtime para atualização instantânea do mapa
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'event_seats'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.event_seats;
    END IF;
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- Tolera ambientes locais sem publicação supabase_realtime configurada
  NULL;
END
$$;
