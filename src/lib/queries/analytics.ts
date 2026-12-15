import { createServerSupabaseClient } from "@/lib/supabase/server";
import { toSaoPauloDateKey } from "@/lib/formatters";
import type { EventRecord, PaymentMethod, PaymentStatus, SaleStatus, SaleType } from "@/types/domain";
import {
  computeFinancialSummary,
  type FinancialSummary,
  type RawComplimentaryForFinance,
  type RawSaleForFinance,
} from "./analytics-calculations";

export type DashboardPeriod = "all" | "7d" | "30d" | "90d";

export interface DashboardSnapshot {
  events: EventRecord[];
  eventsCount: number;
  seatCounts: {
    total: number;
    sold: number;
    available: number;
    blocked: number;
    reserved: number;
  };
  finance: FinancialSummary;
}

const PAGE_SIZE = 1000;

function computePeriodStartIso(period: DashboardPeriod): string | null {
  if (period === "all") return null;
  const days = period === "7d" ? 7 : period === "30d" ? 30 : 90;
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

export async function getDashboardAndFinanceData(
  schoolId: string,
  eventId?: string,
  period: DashboardPeriod = "all"
): Promise<DashboardSnapshot> {
  const supabase = await createServerSupabaseClient();
  const periodStartIso = computePeriodStartIso(period);

  // Busca paginada de vendas reais (sem truncamento de 1.000 linhas)
  const fetchAllSales = async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rowsAcc: any[] = [];
    let salesFrom = 0;
    while (true) {
      let salesQuery = supabase
        .from("sales")
        .select(
          `
          id, event_id, sale_type, status, subtotal_cents, total_cents, sold_at,
          events!inner(name),
          payments(method, status, amount_cents),
          sale_items(
            unit_price_cents,
            status,
            seats!inner(
              seating_rows!inner(
                venue_floors!inner(name)
              )
            )
          )
        `
        )
        .eq("school_id", schoolId)
        .order("sold_at", { ascending: false })
        .range(salesFrom, salesFrom + PAGE_SIZE - 1);

      if (eventId) salesQuery = salesQuery.eq("event_id", eventId);
      if (periodStartIso) salesQuery = salesQuery.gte("sold_at", periodStartIso);

      const { data: chunk } = await salesQuery;
      const rows = chunk ?? [];
      rowsAcc.push(...rows);
      if (rows.length < PAGE_SIZE) break;
      salesFrom += PAGE_SIZE;
    }
    return rowsAcc;
  };

  // Busca paginada de cortesias
  const fetchAllComp = async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rowsAcc: any[] = [];
    let compFrom = 0;
    while (true) {
      let compQuery = supabase
        .from("complimentary_tickets")
        .select("id, event_id, reference_value_cents, created_at, sales!inner(status, sold_at)")
        .eq("school_id", schoolId)
        .range(compFrom, compFrom + PAGE_SIZE - 1);

      if (eventId) compQuery = compQuery.eq("event_id", eventId);

      const { data: chunk } = await compQuery;
      const rows = chunk ?? [];
      rowsAcc.push(...rows);
      if (rows.length < PAGE_SIZE) break;
      compFrom += PAGE_SIZE;
    }
    return rowsAcc;
  };

  // Executa eventos, estatísticas agregadas de assentos, vendas e cortesias EM PARALELO
  const [eventsRes, rpcStatsRes, allRawSales, allRawComp] = await Promise.all([
    supabase
      .from("events")
      .select("*")
      .eq("school_id", schoolId)
      .order("event_date", { ascending: false }),
    supabase.rpc("get_event_seat_stats", {
      p_school_id: schoolId,
      p_event_id: eventId ?? null,
    }),
    fetchAllSales(),
    fetchAllComp(),
  ]);

  const events = (eventsRes.data ?? []) as EventRecord[];
  const targetEventIds = eventId ? [eventId] : events.map((e) => e.id);

  // Estoque de ingressos: usa RPC agregada já retornada em paralelo, com fallback paginado (>1.000 linhas)
  const seatCounts = { total: 0, sold: 0, available: 0, blocked: 0, reserved: 0 };
  if (targetEventIds.length > 0) {
    if (!rpcStatsRes.error && Array.isArray(rpcStatsRes.data)) {
      for (const row of rpcStatsRes.data as Array<{
        total_seats: number;
        sold_seats: number;
        available_seats: number;
        blocked_seats: number;
        reserved_seats: number;
      }>) {
        seatCounts.total += Number(row.total_seats ?? 0);
        seatCounts.sold += Number(row.sold_seats ?? 0);
        seatCounts.available += Number(row.available_seats ?? 0);
        seatCounts.blocked += Number(row.blocked_seats ?? 0);
        seatCounts.reserved += Number(row.reserved_seats ?? 0);
      }
    } else {
      let from = 0;
      while (true) {
        const { data: chunk } = await supabase
          .from("event_seats")
          .select("status")
          .in("event_id", targetEventIds)
          .range(from, from + PAGE_SIZE - 1);

        const rows = chunk ?? [];
        for (const es of rows) {
          seatCounts.total += 1;
          if (es.status === "sold") seatCounts.sold += 1;
          else if (es.status === "available") seatCounts.available += 1;
          else if (es.status === "blocked") seatCounts.blocked += 1;
          else if (es.status === "reserved") seatCounts.reserved += 1;
        }
        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const normalizedSales: RawSaleForFinance[] = allRawSales.map((s: any) => {
    const ev = Array.isArray(s.events) ? s.events[0] : s.events;
    const pay = Array.isArray(s.payments) ? s.payments[0] : s.payments;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items = (s.sale_items ?? []).map((it: any) => {
      const seat = Array.isArray(it.seats) ? it.seats[0] : it.seats;
      const row = seat
        ? Array.isArray(seat.seating_rows)
          ? seat.seating_rows[0]
          : seat.seating_rows
        : null;
      const floor = row
        ? Array.isArray(row.venue_floors)
          ? row.venue_floors[0]
          : row.venue_floors
        : null;
      return {
        floor_name: floor?.name ?? "Sem piso",
        unit_price_cents: it.unit_price_cents ?? 0,
        status: it.status as "active" | "cancelled",
      };
    });

    return {
      id: s.id,
      event_id: s.event_id,
      event_name: ev?.name ?? "—",
      sale_type: s.sale_type as SaleType,
      status: s.status as SaleStatus,
      subtotal_cents: s.subtotal_cents ?? 0,
      total_cents: s.total_cents ?? 0,
      sold_at: s.sold_at,
      payment_method: (pay?.method ?? "other") as PaymentMethod,
      payment_status: (pay?.status ?? "paid") as PaymentStatus,
      payment_amount_cents: pay?.amount_cents ?? s.total_cents ?? 0,
      items,
    };
  });

  const normalizedComp: RawComplimentaryForFinance[] = allRawComp
    .filter((c: { sales?: { sold_at?: string } | Array<{ sold_at?: string }> }) => {
      if (!periodStartIso) return true;
      const saleObj = Array.isArray(c.sales) ? c.sales[0] : c.sales;
      return !saleObj?.sold_at || saleObj.sold_at >= periodStartIso;
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((c: any) => {
      const saleObj = Array.isArray(c.sales) ? c.sales[0] : c.sales;
      return {
        id: c.id,
        event_id: c.event_id,
        reference_value_cents: c.reference_value_cents ?? 0,
        sale_status: (saleObj?.status ?? "confirmed") as SaleStatus,
      };
    });

  const todayIso = toSaoPauloDateKey(new Date());
  const finance = computeFinancialSummary(normalizedSales, normalizedComp, todayIso);

  return {
    events,
    eventsCount: events.length,
    seatCounts,
    finance,
  };
}
