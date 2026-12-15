import { createServerSupabaseClient } from "@/lib/supabase/server";
import { saoPauloDayRangeIso } from "@/lib/formatters";
import type { PaymentMethod, PaymentStatus, SaleStatus, SaleType } from "@/types/domain";
import type { ReceiptViewData, SaleListItem } from "./sales-types";

export interface SalesFilterParams {
  search?: string;
  eventId?: string;
  floorName?: string;
  paymentMethod?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
}

const SALES_PAGE_SIZE = 1000;

export async function getSalesList(
  schoolId: string,
  filters: SalesFilterParams = {}
): Promise<SaleListItem[]> {
  const supabase = await createServerSupabaseClient();

  // Pagina em blocos de 1.000 para nunca truncar buscas ou exportações CSV
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawRows: any[] = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from("sales")
      .select(
        `
        id, order_number, event_id, sale_type, status, total_cents, subtotal_cents, sold_at, cancellation_reason,
        events!inner(name),
        customers(full_name, phone),
        operator:users!sales_operator_id_fkey(full_name),
        payments(method, status),
        sale_items(
          status,
          seats!inner(
            seat_number,
            seating_rows!inner(
              label,
              venue_floors!inner(name)
            )
          )
        )
      `
      )
      .eq("school_id", schoolId)
      .order("sold_at", { ascending: false })
      .range(from, from + SALES_PAGE_SIZE - 1);

    if (filters.eventId) query = query.eq("event_id", filters.eventId);
    if (filters.status) query = query.eq("status", filters.status);
    if (filters.dateFrom) query = query.gte("sold_at", saoPauloDayRangeIso(filters.dateFrom).start);
    if (filters.dateTo) query = query.lte("sold_at", saoPauloDayRangeIso(filters.dateTo).end);

    const { data } = await query;
    const chunk = data ?? [];
    rawRows.push(...chunk);
    if (chunk.length < SALES_PAGE_SIZE) break;
    from += SALES_PAGE_SIZE;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let rows: SaleListItem[] = rawRows.map((row: any) => {
    const eventObj = Array.isArray(row.events) ? row.events[0] : row.events;
    const custObj = Array.isArray(row.customers) ? row.customers[0] : row.customers;
    const opObj = Array.isArray(row.operator) ? row.operator[0] : row.operator;
    const payObj = Array.isArray(row.payments) ? row.payments[0] : row.payments;

    const seatLabels: string[] = [];
    const floorSet = new Set<string>();

    for (const item of row.sale_items ?? []) {
      const seat = Array.isArray(item.seats) ? item.seats[0] : item.seats;
      const sRow = seat
        ? Array.isArray(seat.seating_rows)
          ? seat.seating_rows[0]
          : seat.seating_rows
        : null;
      const floor = sRow
        ? Array.isArray(sRow.venue_floors)
          ? sRow.venue_floors[0]
          : sRow.venue_floors
        : null;
      if (sRow && seat) {
        seatLabels.push(`${sRow.label}-${seat.seat_number}`);
      }
      if (floor?.name) {
        floorSet.add(floor.name);
      }
    }

    return {
      id: row.id,
      order_number: row.order_number,
      event_id: row.event_id,
      event_name: eventObj?.name ?? "—",
      buyer_name: custObj?.full_name ?? null,
      buyer_phone: custObj?.phone ?? null,
      operator_name: opObj?.full_name ?? "—",
      sale_type: row.sale_type as SaleType,
      status: row.status as SaleStatus,
      payment_method: (payObj?.method ?? "other") as PaymentMethod,
      payment_status: (payObj?.status ?? "paid") as PaymentStatus,
      total_cents: row.total_cents,
      subtotal_cents: row.subtotal_cents,
      sold_at: row.sold_at,
      cancellation_reason: row.cancellation_reason ?? null,
      seat_labels: seatLabels,
      floor_names: Array.from(floorSet),
    };
  });

  if (filters.paymentMethod) {
    rows = rows.filter((r) => r.payment_method === filters.paymentMethod);
  }
  if (filters.floorName) {
    rows = rows.filter((r) => r.floor_names.includes(filters.floorName!));
  }
  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    rows = rows.filter(
      (r) =>
        r.order_number.toLowerCase().includes(q) ||
        (r.buyer_name ?? "").toLowerCase().includes(q) ||
        (r.buyer_phone ?? "").toLowerCase().includes(q) ||
        r.event_name.toLowerCase().includes(q) ||
        r.seat_labels.some((s) => s.toLowerCase().includes(q))
    );
  }

  return rows;
}

export async function getSaleReceiptData(
  saleId: string,
  schoolId: string
): Promise<ReceiptViewData | null> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("sales")
    .select(
      `
      id, order_number, sale_type, status, sold_at, subtotal_cents, discount_cents, total_cents,
      notes, cancellation_reason, cancelled_at,
      schools!inner(name, system_name, receipt_footer),
      events!inner(id, name, school_display_name, event_date, event_time, venue_name_snapshot, venue_address_snapshot),
      customers(full_name, phone, email),
      operator:users!sales_operator_id_fkey(full_name),
      payments(method, status),
      sale_items(
        id, ticket_code, qr_payload, unit_price_cents, status,
        seats!inner(
          seat_number,
          sectors!inner(name),
          seating_rows!inner(
            label,
            venue_floors!inner(name)
          )
        )
      )
    `
    )
    .eq("id", saleId)
    .eq("school_id", schoolId)
    .single();

  if (!data) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const row: any = data;
  const schoolObj = Array.isArray(row.schools) ? row.schools[0] : row.schools;
  const eventObj = Array.isArray(row.events) ? row.events[0] : row.events;
  const custObj = Array.isArray(row.customers) ? row.customers[0] : row.customers;
  const opObj = Array.isArray(row.operator) ? row.operator[0] : row.operator;
  const payObj = Array.isArray(row.payments) ? row.payments[0] : row.payments;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items = (row.sale_items ?? []).map((item: any) => {
    const seat = Array.isArray(item.seats) ? item.seats[0] : item.seats;
    const sector = seat ? (Array.isArray(seat.sectors) ? seat.sectors[0] : seat.sectors) : null;
    const sRow = seat
      ? Array.isArray(seat.seating_rows)
        ? seat.seating_rows[0]
        : seat.seating_rows
      : null;
    const floor = sRow
      ? Array.isArray(sRow.venue_floors)
        ? sRow.venue_floors[0]
        : sRow.venue_floors
      : null;

    return {
      sale_item_id: item.id,
      ticket_code: item.ticket_code,
      qr_payload: item.qr_payload,
      floor_name: floor?.name ?? "—",
      sector_name: sector?.name ?? "—",
      row_label: sRow?.label ?? "—",
      seat_number: seat?.seat_number ?? "—",
      unit_price_cents: item.unit_price_cents,
      status: item.status,
    };
  });

  return {
    sale_id: row.id,
    order_number: row.order_number,
    sale_type: row.sale_type,
    status: row.status,
    sold_at: row.sold_at,
    subtotal_cents: row.subtotal_cents,
    discount_cents: row.discount_cents,
    total_cents: row.total_cents,
    notes: row.notes,
    cancellation_reason: row.cancellation_reason,
    cancelled_at: row.cancelled_at,
    system_name: schoolObj?.system_name ?? "BalletTicket",
    school_name: schoolObj?.name ?? "Escola de Balé",
    receipt_footer: schoolObj?.receipt_footer ?? null,
    event_id: eventObj?.id ?? "",
    event_name: eventObj?.name ?? "—",
    school_display_name: eventObj?.school_display_name ?? schoolObj?.name ?? "—",
    event_date: eventObj?.event_date ?? "",
    event_time: eventObj?.event_time ?? "",
    venue_name: eventObj?.venue_name_snapshot ?? "—",
    venue_address: eventObj?.venue_address_snapshot ?? null,
    buyer_name: custObj?.full_name ?? null,
    buyer_phone: custObj?.phone ?? null,
    buyer_email: custObj?.email ?? null,
    operator_name: opObj?.full_name ?? "—",
    payment_method: (payObj?.method ?? "other") as PaymentMethod,
    payment_status: (payObj?.status ?? "paid") as PaymentStatus,
    items,
  };
}
