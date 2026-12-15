-- ============================================================================
-- BalletTicket — Migration 0001: Schema Relacional Inicial (15 Tabelas)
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
