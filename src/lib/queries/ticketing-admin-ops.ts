import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  computeAverageQueueWait,
  computeSeatInventoryTotals,
  computeSectorOccupancy,
  type OperationalSeatSnapshot,
  type OperationalSeatTotals,
  type SectorOccupancySummary,
} from "@/lib/ticketing/admin-ops-helpers";
import type { VirtualQueueConfigRecord } from "@/lib/ticketing/queue-engine";

export interface OpsEventOption {
  id: string;
  name: string;
  event_date: string | null;
  event_time: string | null;
  status: string;
  public_sale_stage?: string | null;
}

export interface OpsReservationRow {
  id: string;
  status: string;
  user_id: string | null;
  seat_count: number;
  seat_labels: string[];
  created_at: string;
  expires_at: string;
  payment_grace_until: string | null;
  cancelled_reason: string | null;
}

export interface OpsReservationHistoryRow {
  id: string;
  reservation_id: string;
  event_type: string;
  previous_status: string | null;
  new_status: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface OpsPaymentTxRow {
  id: string;
  reservation_id: string;
  sale_id: string | null;
  provider_name: string;
  payment_method: string;
  amount_cents: number;
  status: string;
  buyer_name: string | null;
  buyer_email: string | null;
  conflict_reason: string | null;
  created_at: string;
  paid_at: string | null;
}

export interface OpsSaleRow {
  id: string;
  order_number: string;
  sale_type: string;
  payment_method: string | null;
  total_cents: number;
  status: string;
  buyer_name: string | null;
  sold_at: string;
  seat_count: number;
}

export interface OpsQueueEntryRow {
  id: string;
  identity_key: string;
  status: string;
  assigned_position: number | null;
  joined_before_open: boolean;
  joined_at: string;
  admitted_at: string | null;
}

export interface OpsQueueEventRow {
  id: string;
  event_type: string;
  actor_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface TicketingOperationsDashboardData {
  events: OpsEventOption[];
  selectedEvent: OpsEventOption | null;
  seatTotals: OperationalSeatTotals;
  sectorOccupancy: SectorOccupancySummary[];
  seats: OperationalSeatSnapshot[];
  reservations: {
    activeCount: number;
    inPaymentCount: number;
    expiredCount: number;
    confirmedCount: number;
    cancelledCount: number;
    recent: OpsReservationRow[];
    history: OpsReservationHistoryRow[];
    migration0016Applied: boolean;
  };
  payments: {
    pendingCount: number;
    paidCount: number;
    failedOrConflictCount: number;
    recentTransactions: OpsPaymentTxRow[];
    migration0018Applied: boolean;
  };
  sales: {
    confirmedCount: number;
    cancelledCount: number;
    complimentaryCount: number;
    confirmedRevenueCents: number;
    recent: OpsSaleRow[];
  };
  queue: {
    config: VirtualQueueConfigRecord | null;
    waitingRoomCount: number;
    queuedCount: number;
    admittedCount: number;
    expiredCount: number;
    completedCount: number;
    avgWaitMinutes: number;
    avgWaitSampleCount: number;
    entries: OpsQueueEntryRow[];
    events: OpsQueueEventRow[];
    migration0017Applied: boolean;
  };
}

export async function getTicketingOperationsDashboard(
  schoolId: string,
  requestedEventId?: string | null
): Promise<TicketingOperationsDashboardData> {
  const admin = createAdminSupabaseClient();

  const { data: eventRows } = await admin
    .from("events")
    .select("id, name, event_date, event_time, status")
    .eq("school_id", schoolId)
    .order("event_date", { ascending: false })
    .limit(30);

  const events = (eventRows ?? []) as OpsEventOption[];
  const selectedEvent =
    events.find((e) => e.id === requestedEventId) ??
    events.find((e) => e.status === "open") ??
    events[0] ??
    null;

  if (!selectedEvent) {
    return {
      events: [],
      selectedEvent: null,
      seatTotals: computeSeatInventoryTotals([]),
      sectorOccupancy: [],
      seats: [],
      reservations: {
        activeCount: 0,
        inPaymentCount: 0,
        expiredCount: 0,
        confirmedCount: 0,
        cancelledCount: 0,
        recent: [],
        history: [],
        migration0016Applied: true,
      },
      payments: {
        pendingCount: 0,
        paidCount: 0,
        failedOrConflictCount: 0,
        recentTransactions: [],
        migration0018Applied: true,
      },
      sales: {
        confirmedCount: 0,
        cancelledCount: 0,
        complimentaryCount: 0,
        confirmedRevenueCents: 0,
        recent: [],
      },
      queue: {
        config: null,
        waitingRoomCount: 0,
        queuedCount: 0,
        admittedCount: 0,
        expiredCount: 0,
        completedCount: 0,
        avgWaitMinutes: 0,
        avgWaitSampleCount: 0,
        entries: [],
        events: [],
        migration0017Applied: true,
      },
    };
  }

  const eventId = selectedEvent.id;

  // Carrega public_sale_stage (0015) de forma tolerante
  const stageRes = await admin
    .from("events")
    .select("public_sale_stage")
    .eq("id", eventId)
    .maybeSingle();
  if (!stageRes.error && stageRes.data) {
    selectedEvent.public_sale_stage = (stageRes.data.public_sale_stage as string | null) ?? null;
  }

  // Consultas em paralelo (tolerando ausência de 0016, 0017 ou 0018)
  const [
    eventSeatsRes,
    salesRes,
    saleItemsRes,
    reservationsRes,
    resHistoryRes,
    payTxRes,
    queueRes,
  ] = await Promise.all([
    admin
      .from("event_seats")
      .select(
        `
        id, seat_id, sector_id, status, price_cents, block_reason, reserved_until,
        seat:seats!inner(
          seat_number,
          seating_row:seating_rows!inner(label, venue_floor:venue_floors!inner(name))
        ),
        sector:sectors!inner(name)
      `
      )
      .eq("event_id", eventId),
    admin
      .from("sales")
      .select(
        "id, order_number, sale_type, payment_method, total_cents, status, sold_at, buyer_name_snapshot"
      )
      .eq("school_id", schoolId)
      .eq("event_id", eventId)
      .order("sold_at", { ascending: false })
      .limit(100),
    admin.from("sale_items").select("sale_id").eq("event_id", eventId),
    admin
      .from("ticket_reservations")
      .select(
        `
        id, status, user_id, created_at, expires_at, payment_grace_until, cancelled_reason,
        items:ticket_reservation_seats(event_seat_id)
      `
      )
      .eq("event_id", eventId)
      .order("created_at", { ascending: false })
      .limit(80),
    admin
      .from("ticket_reservation_history")
      .select("id, reservation_id, event_type, previous_status, new_status, metadata, created_at")
      .eq("event_id", eventId)
      .order("created_at", { ascending: false })
      .limit(40),
    admin
      .from("ticket_payment_transactions")
      .select(
        "id, reservation_id, sale_id, provider_name, payment_method, amount_cents, status, buyer_name, buyer_email, conflict_reason, created_at, paid_at"
      )
      .eq("event_id", eventId)
      .order("created_at", { ascending: false })
      .limit(60),
    admin.from("virtual_queues").select("*").eq("event_id", eventId).maybeSingle(),
  ]);

  // Enriquece hold_kind e active_reservation_id (0015 / 0016) separadamente
  const extraSeatMap = new Map<
    string,
    { hold_kind: string | null; active_reservation_id: string | null }
  >();
  const extraSeatRes = await admin
    .from("event_seats")
    .select("id, hold_kind, active_reservation_id")
    .eq("event_id", eventId);
  if (!extraSeatRes.error && extraSeatRes.data) {
    for (const r of extraSeatRes.data) {
      extraSeatMap.set(r.id as string, {
        hold_kind: (r.hold_kind as string | null) ?? null,
        active_reservation_id: (r.active_reservation_id as string | null) ?? null,
      });
    }
  }

  const seats: OperationalSeatSnapshot[] = (eventSeatsRes.data ?? []).map((row) => {
    const seatObj = Array.isArray(row.seat) ? row.seat[0] : row.seat;
    const rowObj = seatObj
      ? Array.isArray(seatObj.seating_row)
        ? seatObj.seating_row[0]
        : seatObj.seating_row
      : null;
    const floorObj = rowObj
      ? Array.isArray(rowObj.venue_floor)
        ? rowObj.venue_floor[0]
        : rowObj.venue_floor
      : null;
    const sectorObj = Array.isArray(row.sector) ? row.sector[0] : row.sector;
    const extra = extraSeatMap.get(row.id as string);

    return {
      id: row.id as string,
      seat_id: row.seat_id as string,
      sector_id: row.sector_id as string,
      sector_name: (sectorObj?.name as string) ?? "Setor",
      floor_name: (floorObj?.name as string) ?? "Piso",
      row_label: (rowObj?.label as string) ?? "—",
      seat_number: (seatObj?.seat_number as string) ?? "—",
      status: row.status as OperationalSeatSnapshot["status"],
      hold_kind: extra?.hold_kind ?? null,
      price_cents: Number(row.price_cents ?? 0),
      block_reason: (row.block_reason as string | null) ?? null,
      reserved_until: (row.reserved_until as string | null) ?? null,
      active_reservation_id: extra?.active_reservation_id ?? null,
    };
  });

  const seatLabelById = new Map<string, string>();
  for (const s of seats) {
    seatLabelById.set(s.id, `${s.row_label}${s.seat_number} (${s.sector_name})`);
  }

  const seatTotals = computeSeatInventoryTotals(seats);
  const sectorOccupancy = computeSectorOccupancy(seats);

  // Vendas
  const seatCountBySale = new Map<string, number>();
  for (const si of saleItemsRes.data ?? []) {
    const sid = si.sale_id as string;
    seatCountBySale.set(sid, (seatCountBySale.get(sid) ?? 0) + 1);
  }

  let confirmedSalesCount = 0;
  let cancelledSalesCount = 0;
  let complimentarySalesCount = 0;
  let confirmedRevenueCents = 0;

  const recentSales: OpsSaleRow[] = (salesRes.data ?? []).map((s) => {
    const status = String(s.status);
    const total = Number(s.total_cents ?? 0);
    if (status === "confirmed") {
      confirmedSalesCount += 1;
      confirmedRevenueCents += total;
      if (s.sale_type === "complimentary") complimentarySalesCount += 1;
    } else if (status === "cancelled") {
      cancelledSalesCount += 1;
    }

    return {
      id: s.id as string,
      order_number: s.order_number as string,
      sale_type: String(s.sale_type),
      payment_method: (s.payment_method as string | null) ?? null,
      total_cents: total,
      status,
      buyer_name: (s.buyer_name_snapshot as string | null) ?? null,
      sold_at: String(s.sold_at),
      seat_count: seatCountBySale.get(s.id as string) ?? 0,
    };
  });

  // Reservas (0016)
  const migration0016Applied = !reservationsRes.error;
  let activeResCount = 0;
  let inPaymentResCount = 0;
  let expiredResCount = 0;
  let confirmedResCount = 0;
  let cancelledResCount = 0;

  const recentReservations: OpsReservationRow[] = migration0016Applied
    ? (reservationsRes.data ?? []).map((r) => {
        const st = String(r.status);
        if (st === "active") activeResCount += 1;
        else if (st === "in_payment") inPaymentResCount += 1;
        else if (st === "expired") expiredResCount += 1;
        else if (st === "confirmed") confirmedResCount += 1;
        else if (st === "cancelled") cancelledResCount += 1;

        const itemsArr = Array.isArray(r.items)
          ? (r.items as { event_seat_id: string }[])
          : [];
        const labels = itemsArr
          .map((i) => seatLabelById.get(i.event_seat_id) ?? i.event_seat_id.slice(0, 6))
          .slice(0, 8);

        return {
          id: r.id as string,
          status: st,
          user_id: (r.user_id as string | null) ?? null,
          seat_count: itemsArr.length,
          seat_labels: labels,
          created_at: String(r.created_at),
          expires_at: String(r.expires_at),
          payment_grace_until: (r.payment_grace_until as string | null) ?? null,
          cancelled_reason: (r.cancelled_reason as string | null) ?? null,
        };
      })
    : [];

  const reservationHistory: OpsReservationHistoryRow[] = resHistoryRes.error
    ? []
    : ((resHistoryRes.data ?? []) as OpsReservationHistoryRow[]);

  // Pagamentos online (0018)
  const migration0018Applied = !payTxRes.error;
  let pendingPayCount = 0;
  let paidPayCount = 0;
  let failedOrConflictPayCount = 0;
  const recentTransactions: OpsPaymentTxRow[] = migration0018Applied
    ? (payTxRes.data ?? []).map((p) => {
        const st = String(p.status);
        if (st === "pending") pendingPayCount += 1;
        else if (st === "paid") paidPayCount += 1;
        else if (
          st === "failed" ||
          st === "conflict_refund_required" ||
          st === "refunded"
        ) {
          failedOrConflictPayCount += 1;
        }
        return {
          id: p.id as string,
          reservation_id: p.reservation_id as string,
          sale_id: (p.sale_id as string | null) ?? null,
          provider_name: String(p.provider_name),
          payment_method: String(p.payment_method),
          amount_cents: Number(p.amount_cents ?? 0),
          status: st,
          buyer_name: (p.buyer_name as string | null) ?? null,
          buyer_email: (p.buyer_email as string | null) ?? null,
          conflict_reason: (p.conflict_reason as string | null) ?? null,
          created_at: String(p.created_at),
          paid_at: (p.paid_at as string | null) ?? null,
        };
      })
    : [];

  // Fila Virtual (0017)
  const migration0017Applied = !queueRes.error;
  const queueConfig = migration0017Applied
    ? ((queueRes.data as VirtualQueueConfigRecord | null) ?? null)
    : null;

  let waitingRoomCount = 0;
  let queuedCount = 0;
  let admittedCount = 0;
  let expiredQueueCount = 0;
  let completedQueueCount = 0;
  let queueEntries: OpsQueueEntryRow[] = [];
  let queueEvents: OpsQueueEventRow[] = [];

  if (migration0017Applied && queueConfig) {
    const [entriesRes, admissionsRes, qEventsRes] = await Promise.all([
      admin
        .from("virtual_queue_entries")
        .select(
          "id, identity_key, status, assigned_position, entered_before_open, entered_at"
        )
        .eq("queue_id", queueConfig.id)
        .order("assigned_position", { ascending: true, nullsFirst: false })
        .order("entered_at", { ascending: true })
        .limit(100),
      admin
        .from("virtual_queue_admissions")
        .select("entry_id, admitted_at")
        .eq("queue_id", queueConfig.id)
        .order("admitted_at", { ascending: false })
        .limit(200),
      admin
        .from("virtual_queue_events")
        .select("id, event_type, actor_id, metadata, created_at")
        .eq("queue_id", queueConfig.id)
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

    const admittedAtByEntry = new Map<string, string>();
    for (const a of admissionsRes.data ?? []) {
      const eid = a.entry_id as string;
      if (!admittedAtByEntry.has(eid) && a.admitted_at) {
        admittedAtByEntry.set(eid, String(a.admitted_at));
      }
    }

    queueEntries = (entriesRes.data ?? []).map((e) => ({
      id: e.id as string,
      identity_key: String(e.identity_key),
      status: String(e.status),
      assigned_position: (e.assigned_position as number | null) ?? null,
      joined_before_open: Boolean(e.entered_before_open),
      joined_at: String(e.entered_at),
      admitted_at: admittedAtByEntry.get(e.id as string) ?? null,
    }));
    queueEvents = (qEventsRes.data ?? []) as OpsQueueEventRow[];

    for (const e of queueEntries) {
      if (e.status === "waiting_room") waitingRoomCount += 1;
      else if (e.status === "queued") queuedCount += 1;
      else if (e.status === "admitted") admittedCount += 1;
      else if (e.status === "expired") expiredQueueCount += 1;
      else if (e.status === "completed") completedQueueCount += 1;
    }
  }

  const avgWait = computeAverageQueueWait(queueEntries);

  return {
    events,
    selectedEvent,
    seatTotals,
    sectorOccupancy,
    seats,
    reservations: {
      activeCount: activeResCount,
      inPaymentCount: inPaymentResCount,
      expiredCount: expiredResCount,
      confirmedCount: confirmedResCount,
      cancelledCount: cancelledResCount,
      recent: recentReservations,
      history: reservationHistory,
      migration0016Applied,
    },
    payments: {
      pendingCount: pendingPayCount,
      paidCount: paidPayCount,
      failedOrConflictCount: failedOrConflictPayCount,
      recentTransactions,
      migration0018Applied,
    },
    sales: {
      confirmedCount: confirmedSalesCount,
      cancelledCount: cancelledSalesCount,
      complimentaryCount: complimentarySalesCount,
      confirmedRevenueCents,
      recent: recentSales,
    },
    queue: {
      config: queueConfig,
      waitingRoomCount,
      queuedCount,
      admittedCount,
      expiredCount: expiredQueueCount,
      completedCount: completedQueueCount,
      avgWaitMinutes: avgWait.avgWaitMinutes,
      avgWaitSampleCount: avgWait.sampleCount,
      entries: queueEntries,
      events: queueEvents,
      migration0017Applied,
    },
  };
}
