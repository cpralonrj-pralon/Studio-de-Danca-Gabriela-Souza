-- ============================================================================
-- BalletTicket â€” Migration 0001: Schema Relacional Inicial (15 Tabelas)
-- PostgreSQL / Supabase
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enums de dominio
DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('admin', 'operator', 'finance');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.event_status AS ENUM (
    'draft',
    'preparing',
    'open',
    'closed',
    'completed',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.sector_placement AS ENUM ('main', 'left_wing', 'right_wing');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.row_alignment AS ENUM ('left', 'center', 'right');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.seat_side AS ENUM ('left', 'right', 'center');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.seat_type AS ENUM (
    'standard',
    'pcd',
    'companion',
    'obese',
    'restricted_view'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.seat_status AS ENUM ('available', 'reserved', 'sold', 'blocked');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.sale_type AS ENUM ('box_office', 'historical', 'complimentary', 'online');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.sale_status AS ENUM ('confirmed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.sale_item_status AS ENUM ('active', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_method AS ENUM (
    'cash',
    'pix',
    'debit_card',
    'credit_card',
    'complimentary',
    'other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status AS ENUM ('paid', 'pending', 'refunded', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Funcao generica para manter updated_at sincronizado
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- Sequencia para numero de pedido legivel (ex.: BT-2026-00001)
CREATE SEQUENCE IF NOT EXISTS public.sales_order_seq START WITH 1 INCREMENT BY 1;

-- 1. schools (preparado para multi-escola / SaaS futuro)
CREATE TABLE IF NOT EXISTS public.schools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  system_name TEXT NOT NULL DEFAULT 'BalletTicket',
  document TEXT,
  phone TEXT,
  email TEXT,
  receipt_footer TEXT DEFAULT 'Apresente este comprovante na entrada do teatro.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. users (perfil de aplicacao vinculado a auth.users)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  role public.user_role NOT NULL DEFAULT 'operator',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_users_school_email UNIQUE (school_id, email)
);

-- 3. venues (teatros)
CREATE TABLE IF NOT EXISTS public.venues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT,
  city TEXT,
  state TEXT,
  description TEXT,
  capacity INTEGER NOT NULL DEFAULT 0 CHECK (capacity >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. venue_floors (pisos do teatro, ex.: 1o Piso Plateia e 2o Piso Balcao)
CREATE TABLE IF NOT EXISTS public.venue_floors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  floor_number INTEGER NOT NULL CHECK (floor_number >= 1),
  description TEXT,
  capacity INTEGER NOT NULL DEFAULT 0 CHECK (capacity >= 0),
  display_order INTEGER NOT NULL DEFAULT 0,
  layout_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_venue_floors_number UNIQUE (venue_id, floor_number)
);

-- 5. sectors (setores dentro de cada piso, incluindo camarotes laterais opcionais)
CREATE TABLE IF NOT EXISTS public.sectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_floor_id UUID NOT NULL REFERENCES public.venue_floors(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  placement public.sector_placement NOT NULL DEFAULT 'main',
  color TEXT NOT NULL DEFAULT '#6D2842',
  default_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (default_price_cents >= 0),
  display_order INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sectors_floor_code UNIQUE (venue_floor_id, code)
);

-- 6. seating_rows (fileiras flexiveis com deslocamento visual, corredor central e obstaculos)
CREATE TABLE IF NOT EXISTS public.seating_rows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_floor_id UUID NOT NULL REFERENCES public.venue_floors(id) ON DELETE CASCADE,
  sector_id UUID REFERENCES public.sectors(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  visual_offset_x INTEGER NOT NULL DEFAULT 0,
  visual_offset_y INTEGER NOT NULL DEFAULT 0,
  alignment public.row_alignment NOT NULL DEFAULT 'center',
  has_central_aisle BOOLEAN NOT NULL DEFAULT TRUE,
  row_notice TEXT,
  aisle_positions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. seats (assentos individuais configurados na planta)
CREATE TABLE IF NOT EXISTS public.seats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seating_row_id UUID NOT NULL REFERENCES public.seating_rows(id) ON DELETE CASCADE,
  sector_id UUID NOT NULL REFERENCES public.sectors(id) ON DELETE RESTRICT,
  seat_number TEXT NOT NULL,
  side public.seat_side NOT NULL DEFAULT 'center',
  sort_order INTEGER NOT NULL DEFAULT 0,
  seat_type public.seat_type NOT NULL DEFAULT 'standard',
  is_blocked_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Impede numero de assento duplicado ativo na mesma fileira
CREATE UNIQUE INDEX IF NOT EXISTS uq_seats_active_row_number
  ON public.seats (seating_row_id, seat_number)
  WHERE is_active = TRUE;

-- 8. events (espetaculos)
CREATE TABLE IF NOT EXISTS public.events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  school_display_name TEXT NOT NULL,
  description TEXT,
  event_date DATE NOT NULL,
  event_time TIME NOT NULL,
  venue_name_snapshot TEXT NOT NULL,
  venue_address_snapshot TEXT,
  capacity INTEGER NOT NULL DEFAULT 0 CHECK (capacity >= 0),
  status public.event_status NOT NULL DEFAULT 'draft',
  sales_open_at TIMESTAMPTZ,
  sales_close_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. event_seats (estoque individual de assentos vinculado a cada espetaculo)
CREATE TABLE IF NOT EXISTS public.event_seats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  seat_id UUID NOT NULL REFERENCES public.seats(id) ON DELETE RESTRICT,
  sector_id UUID NOT NULL REFERENCES public.sectors(id) ON DELETE RESTRICT,
  price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  status public.seat_status NOT NULL DEFAULT 'available',
  reserved_until TIMESTAMPTZ,
  blocked_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_event_seats_event_seat UNIQUE (event_id, seat_id)
);

-- 10. customers (compradores)
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. sales (vendas presenciais, historicas, cortesias e futura venda online)
CREATE TABLE IF NOT EXISTS public.sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  operator_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  order_number TEXT NOT NULL UNIQUE,
  sale_type public.sale_type NOT NULL DEFAULT 'box_office',
  status public.sale_status NOT NULL DEFAULT 'confirmed',
  subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  convenience_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (convenience_fee_cents >= 0),
  total_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  sold_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  cancellation_reason TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. sale_items (itens/ingressos de cada venda, prontos para QR Code e check-in futuro)
CREATE TABLE IF NOT EXISTS public.sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE RESTRICT,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  event_seat_id UUID NOT NULL REFERENCES public.event_seats(id) ON DELETE RESTRICT,
  seat_id UUID NOT NULL REFERENCES public.seats(id) ON DELETE RESTRICT,
  unit_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (unit_price_cents >= 0),
  status public.sale_item_status NOT NULL DEFAULT 'active',
  ticket_code UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  qr_payload TEXT,
  checked_in_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- GARANTIA DE BANCO CONTRA VENDA DUPLICADA DO MESMO ASSENTO NO MESMO ESPETACULO
CREATE UNIQUE INDEX IF NOT EXISTS uq_sale_items_active_event_seat
  ON public.sale_items (event_seat_id)
  WHERE status = 'active';

-- 13. payments (pagamentos e estornos)
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE RESTRICT,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  method public.payment_method NOT NULL,
  amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  status public.payment_status NOT NULL DEFAULT 'paid',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  refunded_at TIMESTAMPTZ,
  external_reference TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. complimentary_tickets (registro separado de cortesias)
CREATE TABLE IF NOT EXISTS public.complimentary_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
  sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE RESTRICT,
  sale_item_id UUID NOT NULL UNIQUE REFERENCES public.sale_items(id) ON DELETE RESTRICT,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  beneficiary_name TEXT,
  reason TEXT,
  authorized_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reference_value_cents INTEGER NOT NULL DEFAULT 0 CHECK (reference_value_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. audit_logs (trilha de auditoria para operacoes criticas)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  old_data JSONB,
  new_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indices de performance
CREATE INDEX IF NOT EXISTS idx_users_school ON public.users (school_id);
CREATE INDEX IF NOT EXISTS idx_venues_school ON public.venues (school_id);
CREATE INDEX IF NOT EXISTS idx_venue_floors_venue ON public.venue_floors (venue_id, display_order);
CREATE INDEX IF NOT EXISTS idx_sectors_floor ON public.sectors (venue_floor_id, display_order);
CREATE INDEX IF NOT EXISTS idx_seating_rows_floor ON public.seating_rows (venue_floor_id, display_order);
CREATE INDEX IF NOT EXISTS idx_seats_row ON public.seats (seating_row_id, sort_order) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_events_school_date ON public.events (school_id, event_date DESC);
CREATE INDEX IF NOT EXISTS idx_event_seats_event_status ON public.event_seats (event_id, status);
CREATE INDEX IF NOT EXISTS idx_event_seats_event_sector ON public.event_seats (event_id, sector_id);
CREATE INDEX IF NOT EXISTS idx_customers_school_name ON public.customers (school_id, full_name);
CREATE INDEX IF NOT EXISTS idx_customers_school_phone ON public.customers (school_id, phone);
CREATE INDEX IF NOT EXISTS idx_sales_school_sold_at ON public.sales (school_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_event_status ON public.sales (event_id, status);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON public.sale_items (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_event ON public.sale_items (event_id);
CREATE INDEX IF NOT EXISTS idx_payments_school_status ON public.payments (school_id, status, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_sale ON public.payments (sale_id);
CREATE INDEX IF NOT EXISTS idx_complimentary_event ON public.complimentary_tickets (event_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_school_created ON public.audit_logs (school_id, created_at DESC);

-- Triggers de updated_at
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'schools', 'users', 'venues', 'venue_floors', 'sectors', 'seating_rows',
    'seats', 'events', 'event_seats', 'customers', 'sales', 'sale_items',
    'payments', 'complimentary_tickets'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;


-- ============================================================================
-- BalletTicket â€” Migration 0002: Row Level Security (RLS) e Controle por Perfil
-- ============================================================================

-- Funcoes auxiliares SECURITY DEFINER para evitar recursao em RLS
CREATE OR REPLACE FUNCTION public.current_user_school_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT school_id
  FROM public.users
  WHERE id = auth.uid() AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.users
  WHERE id = auth.uid() AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_operator()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() IN ('admin', 'operator'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_finance()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() IN ('admin', 'finance'), FALSE);
$$;

-- Habilitar RLS em todas as 15 tabelas
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_floors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seating_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complimentary_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. schools
DROP POLICY IF EXISTS "schools_select_own" ON public.schools;
CREATE POLICY "schools_select_own" ON public.schools
  FOR SELECT USING (id = public.current_user_school_id());

DROP POLICY IF EXISTS "schools_update_admin" ON public.schools;
CREATE POLICY "schools_update_admin" ON public.schools
  FOR UPDATE USING (id = public.current_user_school_id() AND public.is_admin())
  WITH CHECK (id = public.current_user_school_id() AND public.is_admin());

-- 2. users
DROP POLICY IF EXISTS "users_select_school" ON public.users;
CREATE POLICY "users_select_school" ON public.users
  FOR SELECT USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "users_manage_admin" ON public.users;
CREATE POLICY "users_manage_admin" ON public.users
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin());

-- 3. venues (leitura todos da escola; alteracao apenas admin)
DROP POLICY IF EXISTS "venues_select_school" ON public.venues;
CREATE POLICY "venues_select_school" ON public.venues
  FOR SELECT USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "venues_manage_admin" ON public.venues;
CREATE POLICY "venues_manage_admin" ON public.venues
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin());

-- 4. venue_floors
DROP POLICY IF EXISTS "venue_floors_select_school" ON public.venue_floors;
CREATE POLICY "venue_floors_select_school" ON public.venue_floors
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = venue_floors.venue_id
        AND v.school_id = public.current_user_school_id()
    )
  );

DROP POLICY IF EXISTS "venue_floors_manage_admin" ON public.venue_floors;
CREATE POLICY "venue_floors_manage_admin" ON public.venue_floors
  FOR ALL USING (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = venue_floors.venue_id
        AND v.school_id = public.current_user_school_id()
    )
  )
  WITH CHECK (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = venue_floors.venue_id
        AND v.school_id = public.current_user_school_id()
    )
  );

-- 5. sectors
DROP POLICY IF EXISTS "sectors_select_school" ON public.sectors;
CREATE POLICY "sectors_select_school" ON public.sectors
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.venue_floors vf
      JOIN public.venues v ON v.id = vf.venue_id
      WHERE vf.id = sectors.venue_floor_id
        AND v.school_id = public.current_user_school_id()
    )
  );

DROP POLICY IF EXISTS "sectors_manage_admin" ON public.sectors;
CREATE POLICY "sectors_manage_admin" ON public.sectors
  FOR ALL USING (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.venue_floors vf
      JOIN public.venues v ON v.id = vf.venue_id
      WHERE vf.id = sectors.venue_floor_id
        AND v.school_id = public.current_user_school_id()
    )
  )
  WITH CHECK (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.venue_floors vf
      JOIN public.venues v ON v.id = vf.venue_id
      WHERE vf.id = sectors.venue_floor_id
        AND v.school_id = public.current_user_school_id()
    )
  );

-- 6. seating_rows
DROP POLICY IF EXISTS "seating_rows_select_school" ON public.seating_rows;
CREATE POLICY "seating_rows_select_school" ON public.seating_rows
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.venue_floors vf
      JOIN public.venues v ON v.id = vf.venue_id
      WHERE vf.id = seating_rows.venue_floor_id
        AND v.school_id = public.current_user_school_id()
    )
  );

DROP POLICY IF EXISTS "seating_rows_manage_admin" ON public.seating_rows;
CREATE POLICY "seating_rows_manage_admin" ON public.seating_rows
  FOR ALL USING (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.venue_floors vf
      JOIN public.venues v ON v.id = vf.venue_id
      WHERE vf.id = seating_rows.venue_floor_id
        AND v.school_id = public.current_user_school_id()
    )
  )
  WITH CHECK (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.venue_floors vf
      JOIN public.venues v ON v.id = vf.venue_id
      WHERE vf.id = seating_rows.venue_floor_id
        AND v.school_id = public.current_user_school_id()
    )
  );

-- 7. seats
DROP POLICY IF EXISTS "seats_select_school" ON public.seats;
CREATE POLICY "seats_select_school" ON public.seats
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.seating_rows sr
      JOIN public.venue_floors vf ON vf.id = sr.venue_floor_id
      JOIN public.venues v ON v.id = vf.venue_id
      WHERE sr.id = seats.seating_row_id
        AND v.school_id = public.current_user_school_id()
    )
  );

DROP POLICY IF EXISTS "seats_manage_admin" ON public.seats;
CREATE POLICY "seats_manage_admin" ON public.seats
  FOR ALL USING (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.seating_rows sr
      JOIN public.venue_floors vf ON vf.id = sr.venue_floor_id
      JOIN public.venues v ON v.id = vf.venue_id
      WHERE sr.id = seats.seating_row_id
        AND v.school_id = public.current_user_school_id()
    )
  )
  WITH CHECK (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.seating_rows sr
      JOIN public.venue_floors vf ON vf.id = sr.venue_floor_id
      JOIN public.venues v ON v.id = vf.venue_id
      WHERE sr.id = seats.seating_row_id
        AND v.school_id = public.current_user_school_id()
    )
  );

-- 8. events
DROP POLICY IF EXISTS "events_select_school" ON public.events;
CREATE POLICY "events_select_school" ON public.events
  FOR SELECT USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "events_manage_admin" ON public.events;
CREATE POLICY "events_manage_admin" ON public.events
  FOR ALL USING (school_id = public.current_user_school_id() AND public.is_admin())
  WITH CHECK (school_id = public.current_user_school_id() AND public.is_admin());

-- 9. event_seats (leitura geral; mutacao direta apenas admin; vendas passam pela RPC transacional)
DROP POLICY IF EXISTS "event_seats_select_school" ON public.event_seats;
CREATE POLICY "event_seats_select_school" ON public.event_seats
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_seats.event_id
        AND e.school_id = public.current_user_school_id()
    )
  );

DROP POLICY IF EXISTS "event_seats_manage_admin" ON public.event_seats;
CREATE POLICY "event_seats_manage_admin" ON public.event_seats
  FOR ALL USING (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_seats.event_id
        AND e.school_id = public.current_user_school_id()
    )
  )
  WITH CHECK (
    public.is_admin() AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_seats.event_id
        AND e.school_id = public.current_user_school_id()
    )
  );

-- 10. customers
DROP POLICY IF EXISTS "customers_select_school" ON public.customers;
CREATE POLICY "customers_select_school" ON public.customers
  FOR SELECT USING (school_id = public.current_user_school_id());

DROP POLICY IF EXISTS "customers_insert_staff" ON public.customers;
CREATE POLICY "customers_insert_staff" ON public.customers
  FOR INSERT WITH CHECK (
    school_id = public.current_user_school_id() AND public.is_admin_or_operator()
  );

DROP POLICY IF EXISTS "customers_update_staff" ON public.customers;
CREATE POLICY "customers_update_staff" ON public.customers
  FOR UPDATE USING (
    school_id = public.current_user_school_id() AND public.is_admin_or_operator()
  )
  WITH CHECK (
    school_id = public.current_user_school_id() AND public.is_admin_or_operator()
  );

-- 11. sales (NUNCA deletar vendas; mutacoes criticas passam pelas RPCs)
DROP POLICY IF EXISTS "sales_select_school" ON public.sales;
CREATE POLICY "sales_select_school" ON public.sales
  FOR SELECT USING (school_id = public.current_user_school_id());

-- 12. sale_items
DROP POLICY IF EXISTS "sale_items_select_school" ON public.sale_items;
CREATE POLICY "sale_items_select_school" ON public.sale_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.sales s
      WHERE s.id = sale_items.sale_id
        AND s.school_id = public.current_user_school_id()
    )
  );

-- 13. payments
DROP POLICY IF EXISTS "payments_select_school" ON public.payments;
CREATE POLICY "payments_select_school" ON public.payments
  FOR SELECT USING (school_id = public.current_user_school_id());

-- 14. complimentary_tickets
DROP POLICY IF EXISTS "complimentary_select_school" ON public.complimentary_tickets;
CREATE POLICY "complimentary_select_school" ON public.complimentary_tickets
  FOR SELECT USING (school_id = public.current_user_school_id());

-- 15. audit_logs (somente leitura para admin/financeiro; gravacao via RPC/server)
DROP POLICY IF EXISTS "audit_logs_select_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_select_admin" ON public.audit_logs
  FOR SELECT USING (school_id = public.current_user_school_id() AND public.is_admin_or_finance());

DROP POLICY IF EXISTS "audit_logs_insert_authenticated" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_authenticated" ON public.audit_logs
  FOR INSERT WITH CHECK (school_id = public.current_user_school_id());


-- ============================================================================
-- BalletTicket â€” Migration 0003: RPCs Transacionais e Protecao de Concorrencia
-- ============================================================================

-- 1. Sincroniza o inventario event_seats a partir da planta do teatro do espetaculo
CREATE OR REPLACE FUNCTION public.sync_event_seats(p_event_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event RECORD;
  v_actor_school UUID;
  v_inserted INTEGER := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administradores podem sincronizar assentos do espetÃ¡culo.';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: EspetÃ¡culo nÃ£o encontrado.';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_actor_school := public.current_user_school_id();
    IF v_event.school_id <> v_actor_school THEN
      RAISE EXCEPTION 'FORBIDDEN: EspetÃ¡culo pertence a outra escola.';
    END IF;
  END IF;

  INSERT INTO public.event_seats (event_id, seat_id, sector_id, price_cents, status, blocked_reason)
  SELECT
    v_event.id,
    s.id,
    s.sector_id,
    sec.default_price_cents,
    CASE WHEN s.is_blocked_default THEN 'blocked'::public.seat_status ELSE 'available'::public.seat_status END,
    CASE WHEN s.is_blocked_default THEN 'Bloqueio padrÃ£o da planta' ELSE NULL END
  FROM public.seats s
  JOIN public.seating_rows sr ON sr.id = s.seating_row_id
  JOIN public.venue_floors vf ON vf.id = sr.venue_floor_id
  JOIN public.sectors sec ON sec.id = s.sector_id
  WHERE vf.venue_id = v_event.venue_id
    AND s.is_active = TRUE
  ON CONFLICT (event_id, seat_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  -- Atualiza capacidade do evento com a contagem real de assentos vinculados
  UPDATE public.events
  SET capacity = (SELECT COUNT(*) FROM public.event_seats WHERE event_id = v_event.id)
  WHERE id = v_event.id;

  RETURN v_inserted;
END;
$$;

-- 2. Venda atomica de bilheteria / historica / cortesia com protecao contra concorrencia
CREATE OR REPLACE FUNCTION public.create_box_office_sale(
  p_event_id UUID,
  p_event_seat_ids UUID[],
  p_sale_type public.sale_type DEFAULT 'box_office',
  p_payment_method public.payment_method DEFAULT 'pix',
  p_buyer_name TEXT DEFAULT NULL,
  p_buyer_phone TEXT DEFAULT NULL,
  p_buyer_email TEXT DEFAULT NULL,
  p_discount_cents INTEGER DEFAULT 0,
  p_sold_at TIMESTAMPTZ DEFAULT NULL,
  p_complimentary_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_operator_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_operator_id UUID;
  v_operator RECORD;
  v_event RECORD;
  v_seat RECORD;
  v_unique_ids UUID[];
  v_locked_count INTEGER := 0;
  v_subtotal_cents INTEGER := 0;
  v_total_cents INTEGER := 0;
  v_customer_id UUID := NULL;
  v_sale_id UUID;
  v_sale_item_id UUID;
  v_order_number TEXT;
  v_sold_at TIMESTAMPTZ := COALESCE(p_sold_at, NOW());
  v_effective_method public.payment_method;
  v_ticket_code UUID;
BEGIN
  -- Identifica operador autenticado (ou parametro explicito em execucoes de teste service-role)
  v_operator_id := COALESCE(auth.uid(), p_operator_id);
  IF v_operator_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Operador nÃ£o identificado.';
  END IF;

  SELECT * INTO v_operator
  FROM public.users
  WHERE id = v_operator_id AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Perfil de operador invÃ¡lido ou inativo.';
  END IF;

  IF v_operator.role NOT IN ('admin', 'operator') THEN
    RAISE EXCEPTION 'FORBIDDEN: Seu perfil nÃ£o tem permissÃ£o para registrar vendas.';
  END IF;

  -- Remove duplicatas no array de entrada e ordena para evitar deadlock
  SELECT ARRAY_AGG(DISTINCT x ORDER BY x) INTO v_unique_ids
  FROM UNNEST(p_event_seat_ids) AS x;

  IF v_unique_ids IS NULL OR ARRAY_LENGTH(v_unique_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selecione ao menos um assento.';
  END IF;

  IF p_discount_cents < 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Desconto nÃ£o pode ser negativo.';
  END IF;

  -- Valida espetaculo
  SELECT * INTO v_event
  FROM public.events
  WHERE id = p_event_id AND school_id = v_operator.school_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: EspetÃ¡culo nÃ£o encontrado.';
  END IF;

  IF p_sale_type = 'box_office' AND v_event.status NOT IN ('open') THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN: Este espetÃ¡culo nÃ£o estÃ¡ com vendas abertas (status atual: %).', v_event.status;
  END IF;

  IF v_event.status = 'cancelled' THEN
    RAISE EXCEPTION 'EVENT_CANCELLED: NÃ£o Ã© possÃ­vel vender ingressos para um espetÃ¡culo cancelado.';
  END IF;

  -- LOCK PESSIMISTA ORDENADO POR ID (previne race condition e deadlock)
  FOR v_seat IN
    SELECT es.id, es.seat_id, es.status, es.price_cents, s.seat_number, sr.label AS row_label
    FROM public.event_seats es
    JOIN public.seats s ON s.id = es.seat_id
    JOIN public.seating_rows sr ON sr.id = s.seating_row_id
    WHERE es.event_id = p_event_id
      AND es.id = ANY(v_unique_ids)
    ORDER BY es.id
    FOR UPDATE OF es
  LOOP
    v_locked_count := v_locked_count + 1;
    IF v_seat.status <> 'available' THEN
      RAISE EXCEPTION 'SEAT_UNAVAILABLE: Assento %-% nÃ£o estÃ¡ disponÃ­vel (status: %).',
        v_seat.row_label, v_seat.seat_number, v_seat.status;
    END IF;
    v_subtotal_cents := v_subtotal_cents + v_seat.price_cents;
  END LOOP;

  IF v_locked_count <> ARRAY_LENGTH(v_unique_ids, 1) THEN
    RAISE EXCEPTION 'SEAT_NOT_FOUND: Um ou mais assentos selecionados nÃ£o pertencem a este espetÃ¡culo.';
  END IF;

  -- Regras de valores para cortesia vs venda paga
  IF p_sale_type = 'complimentary' THEN
    v_effective_method := 'complimentary';
    v_total_cents := 0;
  ELSE
    v_effective_method := p_payment_method;
    v_total_cents := GREATEST(v_subtotal_cents - COALESCE(p_discount_cents, 0), 0);
  END IF;

  -- Vincula ou cria comprador quando informado
  IF p_buyer_name IS NOT NULL AND LENGTH(TRIM(p_buyer_name)) > 0 THEN
    IF p_buyer_phone IS NOT NULL AND LENGTH(TRIM(p_buyer_phone)) > 0 THEN
      SELECT id INTO v_customer_id
      FROM public.customers
      WHERE school_id = v_operator.school_id
        AND LOWER(TRIM(full_name)) = LOWER(TRIM(p_buyer_name))
        AND TRIM(COALESCE(phone, '')) = TRIM(p_buyer_phone)
      LIMIT 1;
    END IF;

    IF v_customer_id IS NULL THEN
      INSERT INTO public.customers (school_id, full_name, phone, email)
      VALUES (
        v_operator.school_id,
        TRIM(p_buyer_name),
        NULLIF(TRIM(COALESCE(p_buyer_phone, '')), ''),
        NULLIF(TRIM(COALESCE(p_buyer_email, '')), '')
      )
      RETURNING id INTO v_customer_id;
    END IF;
  END IF;

  -- Gera numero de pedido unico
  v_order_number := 'BT-' || TO_CHAR(v_sold_at, 'YYYY') || '-' || LPAD(NEXTVAL('public.sales_order_seq')::TEXT, 5, '0');

  -- Cria venda
  INSERT INTO public.sales (
    school_id,
    event_id,
    customer_id,
    operator_id,
    order_number,
    sale_type,
    status,
    subtotal_cents,
    discount_cents,
    convenience_fee_cents,
    total_cents,
    sold_at,
    notes
  )
  VALUES (
    v_operator.school_id,
    p_event_id,
    v_customer_id,
    v_operator_id,
    v_order_number,
    p_sale_type,
    'confirmed',
    v_subtotal_cents,
    CASE WHEN p_sale_type = 'complimentary' THEN v_subtotal_cents ELSE COALESCE(p_discount_cents, 0) END,
    0,
    v_total_cents,
    v_sold_at,
    NULLIF(TRIM(COALESCE(p_notes, '')), '')
  )
  RETURNING id INTO v_sale_id;

  -- Insere itens e marca assentos como vendidos
  FOR v_seat IN
    SELECT es.id, es.seat_id, es.price_cents
    FROM public.event_seats es
    WHERE es.id = ANY(v_unique_ids)
    ORDER BY es.id
  LOOP
    v_ticket_code := gen_random_uuid();

    INSERT INTO public.sale_items (
      sale_id,
      event_id,
      event_seat_id,
      seat_id,
      unit_price_cents,
      status,
      ticket_code,
      qr_payload
    )
    VALUES (
      v_sale_id,
      p_event_id,
      v_seat.id,
      v_seat.seat_id,
      CASE WHEN p_sale_type = 'complimentary' THEN 0 ELSE v_seat.price_cents END,
      'active',
      v_ticket_code,
      jsonb_build_object(
        'v', 1,
        'order', v_order_number,
        'ticket', v_ticket_code,
        'event_id', p_event_id,
        'seat_id', v_seat.seat_id
      )::TEXT
    )
    RETURNING id INTO v_sale_item_id;

    UPDATE public.event_seats
    SET status = 'sold', reserved_until = NULL
    WHERE id = v_seat.id;

    IF p_sale_type = 'complimentary' THEN
      INSERT INTO public.complimentary_tickets (
        school_id,
        sale_id,
        sale_item_id,
        event_id,
        beneficiary_name,
        reason,
        authorized_by,
        reference_value_cents
      )
      VALUES (
        v_operator.school_id,
        v_sale_id,
        v_sale_item_id,
        p_event_id,
        NULLIF(TRIM(COALESCE(p_buyer_name, '')), ''),
        NULLIF(TRIM(COALESCE(p_complimentary_reason, p_notes, '')), ''),
        v_operator_id,
        v_seat.price_cents
      );
    END IF;
  END LOOP;

  -- Registra pagamento
  INSERT INTO public.payments (
    sale_id,
    school_id,
    method,
    amount_cents,
    status,
    paid_at,
    notes
  )
  VALUES (
    v_sale_id,
    v_operator.school_id,
    v_effective_method,
    v_total_cents,
    'paid',
    v_sold_at,
    NULLIF(TRIM(COALESCE(p_notes, '')), '')
  );

  -- Registra auditoria
  INSERT INTO public.audit_logs (
    school_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    new_data
  )
  VALUES (
    v_operator.school_id,
    v_operator_id,
    'SALE_CREATED',
    'sales',
    v_sale_id,
    jsonb_build_object(
      'order_number', v_order_number,
      'sale_type', p_sale_type,
      'payment_method', v_effective_method,
      'seat_count', ARRAY_LENGTH(v_unique_ids, 1),
      'total_cents', v_total_cents
    )
  );

  RETURN jsonb_build_object(
    'sale_id', v_sale_id,
    'order_number', v_order_number,
    'total_cents', v_total_cents,
    'seat_count', ARRAY_LENGTH(v_unique_ids, 1)
  );
END;
$$;

-- 3. Cancelamento atomico de venda (nunca exclui registro; libera assentos com seguranca)
CREATE OR REPLACE FUNCTION public.cancel_sale(
  p_sale_id UUID,
  p_reason TEXT,
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_actor RECORD;
  v_sale RECORD;
  v_released_count INTEGER := 0;
BEGIN
  v_actor_id := COALESCE(auth.uid(), p_actor_id);
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: UsuÃ¡rio nÃ£o identificado.';
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = v_actor_id AND is_active = TRUE;

  IF NOT FOUND OR v_actor.role <> 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administradores podem cancelar vendas.';
  END IF;

  IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 3 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Informe o motivo do cancelamento.';
  END IF;

  SELECT * INTO v_sale
  FROM public.sales
  WHERE id = p_sale_id AND school_id = v_actor.school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Venda nÃ£o encontrada.';
  END IF;

  IF v_sale.status = 'cancelled' THEN
    RAISE EXCEPTION 'ALREADY_CANCELLED: Esta venda jÃ¡ foi cancelada anteriormente.';
  END IF;

  -- Trava os event_seats relacionados antes de liberar
  PERFORM es.id
  FROM public.event_seats es
  JOIN public.sale_items si ON si.event_seat_id = es.id
  WHERE si.sale_id = p_sale_id AND si.status = 'active'
  ORDER BY es.id
  FOR UPDATE OF es;

  UPDATE public.event_seats es
  SET status = 'available'
  FROM public.sale_items si
  WHERE si.event_seat_id = es.id
    AND si.sale_id = p_sale_id
    AND si.status = 'active';

  GET DIAGNOSTICS v_released_count = ROW_COUNT;

  UPDATE public.sale_items
  SET status = 'cancelled'
  WHERE sale_id = p_sale_id AND status = 'active';

  UPDATE public.sales
  SET
    status = 'cancelled',
    cancelled_at = NOW(),
    cancelled_by = v_actor_id,
    cancellation_reason = TRIM(p_reason)
  WHERE id = p_sale_id;

  UPDATE public.payments
  SET
    status = CASE WHEN amount_cents > 0 THEN 'refunded'::public.payment_status ELSE 'cancelled'::public.payment_status END,
    refunded_at = NOW()
  WHERE sale_id = p_sale_id AND status IN ('paid', 'pending');

  INSERT INTO public.audit_logs (
    school_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    old_data,
    new_data
  )
  VALUES (
    v_actor.school_id,
    v_actor_id,
    'SALE_CANCELLED',
    'sales',
    p_sale_id,
    jsonb_build_object('status', 'confirmed', 'total_cents', v_sale.total_cents),
    jsonb_build_object(
      'status', 'cancelled',
      'reason', TRIM(p_reason),
      'released_seats', v_released_count
    )
  );

  RETURN jsonb_build_object(
    'sale_id', p_sale_id,
    'order_number', v_sale.order_number,
    'released_seats', v_released_count
  );
END;
$$;

-- 4. Bloqueio/desbloqueio individual de assento em um espetaculo (apenas admin)
CREATE OR REPLACE FUNCTION public.toggle_event_seat_block(
  p_event_seat_id UUID,
  p_block BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS public.seat_status
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seat RECORD;
  v_school_id UUID;
  v_new_status public.seat_status;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Apenas administradores podem bloquear ou desbloquear assentos.';
  END IF;

  v_school_id := public.current_user_school_id();

  SELECT es.*, e.school_id
  INTO v_seat
  FROM public.event_seats es
  JOIN public.events e ON e.id = es.event_id
  WHERE es.id = p_event_seat_id
  FOR UPDATE OF es;

  IF NOT FOUND OR v_seat.school_id <> v_school_id THEN
    RAISE EXCEPTION 'NOT_FOUND: Assento do espetÃ¡culo nÃ£o encontrado.';
  END IF;

  IF v_seat.status = 'sold' THEN
    RAISE EXCEPTION 'SEAT_SOLD: NÃ£o Ã© possÃ­vel alterar o bloqueio de um assento jÃ¡ vendido.';
  END IF;

  v_new_status := CASE WHEN p_block THEN 'blocked'::public.seat_status ELSE 'available'::public.seat_status END;

  UPDATE public.event_seats
  SET
    status = v_new_status,
    blocked_reason = CASE WHEN p_block THEN NULLIF(TRIM(COALESCE(p_reason, 'Bloqueado pela administraÃ§Ã£o')), '') ELSE NULL END
  WHERE id = p_event_seat_id;

  INSERT INTO public.audit_logs (school_id, actor_id, action, entity_type, entity_id, old_data, new_data)
  VALUES (
    v_school_id,
    auth.uid(),
    CASE WHEN p_block THEN 'SEAT_BLOCKED' ELSE 'SEAT_UNBLOCKED' END,
    'event_seats',
    p_event_seat_id,
    jsonb_build_object('status', v_seat.status),
    jsonb_build_object('status', v_new_status, 'reason', p_reason)
  );

  RETURN v_new_status;
END;
$$;


-- ============================================================================
-- BalletTicket â€” Migration 0004: Estrutura Base do Teatro Bangu Shopping
-- (Apenas teatro, 2 pisos e setores iniciais â€” SEM inventar fileiras ou assentos)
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
    'Rua Fonseca, 240 â€” Bangu Shopping',
    'Rio de Janeiro',
    'RJ',
    'Planta base com 1Âº Piso (Plateia e Camarotes) e 2Âº Piso (BalcÃ£o). Fileiras e assentos configurÃ¡veis pelo administrador.',
    0
  )
  RETURNING id INTO v_venue_id;

  -- 1o Piso â€” Plateia
  INSERT INTO public.venue_floors (
    venue_id, name, floor_number, description, capacity, display_order, layout_metadata
  )
  VALUES (
    v_venue_id,
    '1Âº Piso â€” Plateia',
    1,
    'Plateia principal com corredor central, saÃ­das de emergÃªncia laterais e camarotes laterais opcionais.',
    0,
    1,
    jsonb_build_object(
      'row_label_position', 'center',
      'top_barrier_label', 'PALCO',
      'bottom_access_label', 'Acesso Plateia',
      'side_exit_label', 'SaÃ­da de EmergÃªncia'
    )
  )
  RETURNING id INTO v_floor1_id;

  INSERT INTO public.sectors (
    venue_floor_id, name, code, placement, color, default_price_cents, display_order, description
  )
  VALUES
    (v_floor1_id, 'Plateia', 'PLAT', 'main', '#6D2842', 8000, 1, 'Setor principal do 1Âº Piso'),
    (v_floor1_id, 'Camarote Esquerdo', 'CAM-E', 'left_wing', '#8B5E3C', 10000, 2, 'Camarote lateral esquerdo (opcional)'),
    (v_floor1_id, 'Camarote Direito', 'CAM-D', 'right_wing', '#8B5E3C', 10000, 3, 'Camarote lateral direito (opcional)');

  -- 2o Piso â€” Balcao
  INSERT INTO public.venue_floors (
    venue_id, name, floor_number, description, capacity, display_order, layout_metadata
  )
  VALUES (
    v_venue_id,
    '2Âº Piso â€” BalcÃ£o',
    2,
    'BalcÃ£o superior com guarda-corpo espelhado, aviso de visÃ£o parcial nas primeiras fileiras e cabines de som e luz no fundo.',
    0,
    2,
    jsonb_build_object(
      'row_label_position', 'sides',
      'top_barrier_label', 'Guarda-Corpo Espelhado',
      'bottom_access_label', 'Acesso ao setor balcÃ£o por escada',
      'partial_view_notice', 'Assentos das fileiras A e B possuem visÃ£o parcial'
    )
  )
  RETURNING id INTO v_floor2_id;

  INSERT INTO public.sectors (
    venue_floor_id, name, code, placement, color, default_price_cents, display_order, description
  )
  VALUES
    (v_floor2_id, 'BalcÃ£o', 'BALC', 'main', '#3B5978', 6000, 1, 'Setor principal do 2Âº Piso');

  RETURN v_venue_id;
END;
$$;

-- Helper de onboarding inicial: executavel via SQL Editor apos criar o primeiro usuario no Supabase Auth
CREATE OR REPLACE FUNCTION public.bootstrap_school_admin(
  p_auth_user_id UUID,
  p_email TEXT,
  p_full_name TEXT,
  p_school_name TEXT DEFAULT 'Escola de BalÃ©',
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

