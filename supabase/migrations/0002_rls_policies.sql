-- ============================================================================
-- BalletTicket — Migration 0002: Row Level Security (RLS) e Controle por Perfil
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
