import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  groupPerformancesByShow,
  resolveEffectiveSaleStage,
  type OnlinePerformanceCatalogItem,
  type OnlineSectorPricing,
  type OnlineShowGroup,
} from "@/lib/ticketing/online-catalog";
import type {
  EventStatus,
  MapFloorView,
  MapRowView,
  MapSeatView,
  OnlineSaleStage,
  SeatHoldKind,
  SeatStatus,
  Sector,
  SeatingRow,
  VenueFloor,
} from "@/types/domain";

type RawEventRow = {
  id: string;
  school_id: string;
  venue_id: string;
  name: string;
  description: string | null;
  event_date: string;
  event_time: string;
  venue_name_snapshot: string;
  venue_address_snapshot: string | null;
  capacity: number;
  status: EventStatus;
  sales_open_at: string | null;
  sales_close_at: string | null;
  show_id?: string | null;
  performance_label?: string | null;
  cover_image_url?: string | null;
  age_rating?: string | null;
  important_info?: string | null;
  max_tickets_per_order?: number | null;
  reservation_duration_minutes?: number | null;
  online_sales_enabled?: boolean | null;
  public_sale_stage?: OnlineSaleStage | null;
};

type RawShowRow = {
  id: string;
  title: string;
  description: string | null;
  cover_image_url: string | null;
  age_rating: string | null;
  important_info: string | null;
  is_published: boolean;
};

/**
 * Carrega o catálogo completo de espetáculos e apresentações com inventário real
 * de assentos e tabela de preços por setor.
 * Tolera ausência temporária da migration 0015 (fallback automático para colunas base).
 */
export async function getOnlineSpectaclesCatalog(
  schoolId: string,
  options: { includeHidden?: boolean } = {}
): Promise<{
  performances: OnlinePerformanceCatalogItem[];
  shows: OnlineShowGroup[];
  migration0015Applied: boolean;
}> {
  const admin = createAdminSupabaseClient();

  let migration0015Applied = true;
  let eventsData: RawEventRow[] = [];

  const extRes = await admin
    .from("events")
    .select(
      `
      id, school_id, venue_id, name, description, event_date, event_time,
      venue_name_snapshot, venue_address_snapshot, capacity, status,
      sales_open_at, sales_close_at, show_id, performance_label,
      cover_image_url, age_rating, important_info, max_tickets_per_order,
      reservation_duration_minutes, online_sales_enabled, public_sale_stage
    `
    )
    .eq("school_id", schoolId)
    .in("status", options.includeHidden ? ["draft", "preparing", "open", "closed", "cancelled"] : ["preparing", "open", "closed"])
    .order("event_date", { ascending: true })
    .order("event_time", { ascending: true });

  if (extRes.error) {
    migration0015Applied = false;
    const baseRes = await admin
      .from("events")
      .select(
        "id, school_id, venue_id, name, description, event_date, event_time, venue_name_snapshot, venue_address_snapshot, capacity, status, sales_open_at, sales_close_at"
      )
      .eq("school_id", schoolId)
      .in("status", options.includeHidden ? ["draft", "preparing", "open", "closed", "cancelled"] : ["preparing", "open", "closed"])
      .order("event_date", { ascending: true })
      .order("event_time", { ascending: true });
    eventsData = (baseRes.data ?? []) as RawEventRow[];
  } else {
    eventsData = (extRes.data ?? []) as RawEventRow[];
  }

  const filteredEvents = options.includeHidden
    ? eventsData
    : eventsData.filter((e) => e.online_sales_enabled !== false);

  if (filteredEvents.length === 0) {
    return { performances: [], shows: [], migration0015Applied };
  }

  // Busca agrupadores shows quando 0015 estiver aplicada
  const showById = new Map<string, RawShowRow>();
  if (migration0015Applied) {
    const showIds = Array.from(
      new Set(filteredEvents.map((e) => e.show_id).filter((id): id is string => Boolean(id)))
    );
    if (showIds.length > 0) {
      const { data: showRows } = await admin
        .from("shows")
        .select("id, title, description, cover_image_url, age_rating, important_info, is_published")
        .eq("school_id", schoolId)
        .in("id", showIds);
      for (const s of (showRows ?? []) as RawShowRow[]) {
        showById.set(s.id, s);
      }
    }
  }

  const eventIds = filteredEvents.map((e) => e.id);
  const venueIds = Array.from(new Set(filteredEvents.map((e) => e.venue_id)));

  const [{ data: floorsData }, { data: eventSeatsData }] = await Promise.all([
    admin
      .from("venue_floors")
      .select("id, venue_id, name, display_order")
      .in("venue_id", venueIds)
      .order("display_order", { ascending: true }),
    admin
      .from("event_seats")
      .select("event_id, sector_id, price_cents, status, reserved_until")
      .in("event_id", eventIds),
  ]);

  const floorIds = ((floorsData ?? []) as Array<{ id: string }>).map((f) => f.id);
  const floorNameById = new Map(
    ((floorsData ?? []) as Array<{ id: string; name: string }>).map((f) => [f.id, f.name])
  );

  const { data: sectorsData } =
    floorIds.length > 0
      ? await admin
          .from("sectors")
          .select("id, venue_floor_id, name, color, default_price_cents, display_order")
          .in("venue_floor_id", floorIds)
          .order("display_order", { ascending: true })
      : { data: [] };

  const sectorInfoById = new Map(
    (
      (sectorsData ?? []) as Array<{
        id: string;
        venue_floor_id: string;
        name: string;
        color: string;
        default_price_cents: number;
      }>
    ).map((s) => [
      s.id,
      {
        name: s.name,
        color: s.color,
        floorName: floorNameById.get(s.venue_floor_id) ?? "Piso",
        defaultPrice: s.default_price_cents,
      },
    ])
  );

  const nowMs = Date.now();
  const seatAggByEvent = new Map<
    string,
    {
      available: number;
      reserved: number;
      sold: number;
      blocked: number;
      minPrice: number | null;
      maxPrice: number | null;
      sectors: Map<string, OnlineSectorPricing>;
    }
  >();

  for (const es of (eventSeatsData ?? []) as Array<{
    event_id: string;
    sector_id: string;
    price_cents: number;
    status: SeatStatus;
    reserved_until: string | null;
  }>) {
    let agg = seatAggByEvent.get(es.event_id);
    if (!agg) {
      agg = {
        available: 0,
        reserved: 0,
        sold: 0,
        blocked: 0,
        minPrice: null,
        maxPrice: null,
        sectors: new Map(),
      };
      seatAggByEvent.set(es.event_id, agg);
    }

    const isExpiredReservation =
      es.status === "reserved" &&
      Boolean(es.reserved_until) &&
      new Date(es.reserved_until!).getTime() <= nowMs;

    const effectiveStatus: SeatStatus = isExpiredReservation ? "available" : es.status;

    if (effectiveStatus === "available") agg.available += 1;
    else if (effectiveStatus === "reserved") agg.reserved += 1;
    else if (effectiveStatus === "sold") agg.sold += 1;
    else if (effectiveStatus === "blocked") agg.blocked += 1;

    if (es.price_cents > 0) {
      agg.minPrice = agg.minPrice === null ? es.price_cents : Math.min(agg.minPrice, es.price_cents);
      agg.maxPrice = agg.maxPrice === null ? es.price_cents : Math.max(agg.maxPrice, es.price_cents);
    }

    const secInfo = sectorInfoById.get(es.sector_id);
    const existingSec = agg.sectors.get(es.sector_id);
    if (!existingSec) {
      agg.sectors.set(es.sector_id, {
        sector_id: es.sector_id,
        sector_name: secInfo?.name ?? "Setor",
        sector_color: secInfo?.color ?? "#1d4ed8",
        floor_name: secInfo?.floorName ?? "Piso",
        price_cents: es.price_cents,
        available_count: effectiveStatus === "available" ? 1 : 0,
        total_count: 1,
      });
    } else {
      existingSec.total_count += 1;
      if (effectiveStatus === "available") existingSec.available_count += 1;
    }
  }

  const performances: OnlinePerformanceCatalogItem[] = filteredEvents.map((ev) => {
    const show = ev.show_id ? showById.get(ev.show_id) ?? null : null;
    const agg = seatAggByEvent.get(ev.id);
    const available = agg?.available ?? 0;
    const reserved = agg?.reserved ?? 0;
    const sold = agg?.sold ?? 0;
    const blocked = agg?.blocked ?? 0;

    const configuredStage: OnlineSaleStage =
      ev.public_sale_stage ??
      (ev.status === "open"
        ? "open"
        : ev.status === "closed" || ev.status === "completed"
          ? "closed"
          : ev.status === "cancelled"
            ? "cancelled"
            : "preparing");

    const effectiveStage = resolveEffectiveSaleStage({
      eventStatus: ev.status,
      configuredStage,
      availableSeats: available,
      capacity: ev.capacity,
      salesOpenAt: ev.sales_open_at,
      salesCloseAt: ev.sales_close_at,
      nowMs,
    });

    return {
      id: ev.id,
      show_id: ev.show_id ?? null,
      show_title: show?.title ?? null,
      name: ev.name,
      performance_label: ev.performance_label ?? null,
      description: ev.description ?? show?.description ?? null,
      cover_image_url: ev.cover_image_url ?? show?.cover_image_url ?? null,
      age_rating: ev.age_rating ?? show?.age_rating ?? null,
      important_info: ev.important_info ?? show?.important_info ?? null,
      event_date: ev.event_date,
      event_time: ev.event_time,
      venue_id: ev.venue_id,
      venue_name: ev.venue_name_snapshot,
      venue_address: ev.venue_address_snapshot,
      status: ev.status,
      configured_stage: configuredStage,
      effective_stage: effectiveStage,
      online_sales_enabled: ev.online_sales_enabled !== false,
      sales_open_at: ev.sales_open_at,
      sales_close_at: ev.sales_close_at,
      max_tickets_per_order: ev.max_tickets_per_order ?? 6,
      reservation_duration_minutes: ev.reservation_duration_minutes ?? 20,
      capacity: ev.capacity,
      available_seats: available,
      reserved_seats: reserved,
      sold_seats: sold,
      blocked_seats: blocked,
      min_price_cents: agg?.minPrice ?? null,
      max_price_cents: agg?.maxPrice ?? null,
      sectors: agg ? Array.from(agg.sectors.values()) : [],
    };
  });

  return {
    performances,
    shows: groupPerformancesByShow(performances),
    migration0015Applied,
  };
}

/**
 * Carrega a planta oficial completa (1º Piso Plateia + Camarotes e 2º Piso Balcão)
 * para visualização/seleção na Bilheteria Online, retornando somente estados anônimos dos assentos (ZERO PII).
 */
export async function getOnlinePerformanceSeatMap(
  schoolId: string,
  eventId: string,
  currentUserId?: string | null
): Promise<{
  performance: OnlinePerformanceCatalogItem | null;
  siblingPerformances: OnlinePerformanceCatalogItem[];
  floors: MapFloorView[];
  serverNowIso: string;
}> {
  const catalog = await getOnlineSpectaclesCatalog(schoolId, { includeHidden: false });
  const performance = catalog.performances.find((p) => p.id === eventId) ?? null;

  if (!performance) {
    return {
      performance: null,
      siblingPerformances: [],
      floors: [],
      serverNowIso: new Date().toISOString(),
    };
  }

  const siblingPerformances = performance.show_id
    ? catalog.performances.filter((p) => p.show_id === performance.show_id)
    : [performance];

  const admin = createAdminSupabaseClient();

  const { data: floors } = await admin
    .from("venue_floors")
    .select("*")
    .eq("venue_id", performance.venue_id)
    .order("display_order", { ascending: true });

  const floorIds = ((floors ?? []) as VenueFloor[]).map((f) => f.id);
  if (floorIds.length === 0) {
    return {
      performance,
      siblingPerformances,
      floors: [],
      serverNowIso: new Date().toISOString(),
    };
  }

  const [{ data: sectors }, { data: rows }] = await Promise.all([
    admin
      .from("sectors")
      .select("*")
      .in("venue_floor_id", floorIds)
      .order("display_order", { ascending: true }),
    admin
      .from("seating_rows")
      .select("*")
      .in("venue_floor_id", floorIds)
      .order("display_order", { ascending: true }),
  ]);

  // Busca paginada de event_seats (com fallback se hold_kind ainda não existir no banco)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const eventSeats: any[] = [];
  const PAGE_SIZE = 1000;
  let seatFrom = 0;

  while (true) {
    const extChunk = await admin
      .from("event_seats")
      .select(
        "id, event_id, seat_id, sector_id, price_cents, status, hold_kind, reserved_until, reserved_by_user_id, blocked_reason, seats!inner(id, seating_row_id, seat_number, side, sort_order, seat_type, is_active)"
      )
      .eq("event_id", eventId)
      .range(seatFrom, seatFrom + PAGE_SIZE - 1);

    if (extChunk.error) {
      const baseChunk = await admin
        .from("event_seats")
        .select(
          "id, event_id, seat_id, sector_id, price_cents, status, reserved_until, blocked_reason, seats!inner(id, seating_row_id, seat_number, side, sort_order, seat_type, is_active)"
        )
        .eq("event_id", eventId)
        .range(seatFrom, seatFrom + PAGE_SIZE - 1);
      const chunkRows = baseChunk.data ?? [];
      eventSeats.push(...chunkRows);
      if (chunkRows.length < PAGE_SIZE) break;
    } else {
      const chunkRows = extChunk.data ?? [];
      eventSeats.push(...chunkRows);
      if (chunkRows.length < PAGE_SIZE) break;
    }
    seatFrom += PAGE_SIZE;
  }

  const sectorById = new Map<string, Sector>(
    ((sectors ?? []) as Sector[]).map((s) => [s.id, s])
  );
  const floorById = new Map<string, VenueFloor>(
    ((floors ?? []) as VenueFloor[]).map((f) => [f.id, f])
  );
  const rowById = new Map<string, SeatingRow>(
    ((rows ?? []) as SeatingRow[]).map((r) => [r.id, r])
  );

  const seatsByRow = new Map<string, MapSeatView[]>();

  for (const es of eventSeats) {
    const rawSeat = Array.isArray(es.seats) ? es.seats[0] : es.seats;
    if (!rawSeat || rawSeat.is_active === false) continue;
    const row = rowById.get(rawSeat.seating_row_id);
    const sector = sectorById.get(es.sector_id);
    if (!row || !sector) continue;
    const floor = floorById.get(row.venue_floor_id);
    if (!floor) continue;

    const holdKind = (es.hold_kind ?? null) as SeatHoldKind | null;
    const reservedByMe = Boolean(
      currentUserId && es.reserved_by_user_id && es.reserved_by_user_id === currentUserId
    );

    const mapped: MapSeatView = {
      event_seat_id: es.id,
      event_id: es.event_id,
      seat_id: es.seat_id,
      seat_number: rawSeat.seat_number,
      side: rawSeat.side,
      sort_order: rawSeat.sort_order,
      seat_type: rawSeat.seat_type,
      status: es.status,
      hold_kind: holdKind,
      reserved_until: es.reserved_until ?? null,
      is_complimentary: holdKind === "complimentary",
      reserved_by_me: reservedByMe,
      price_cents: es.price_cents,
      blocked_reason: es.blocked_reason,
      row_id: row.id,
      row_label: row.label,
      sector_id: sector.id,
      sector_name: sector.name,
      sector_color: sector.color,
      sector_placement: sector.placement,
      floor_id: floor.id,
      floor_name: floor.name,
    };

    const list = seatsByRow.get(row.id) ?? [];
    list.push(mapped);
    seatsByRow.set(row.id, list);
  }

  for (const list of seatsByRow.values()) {
    list.sort((a, b) => a.sort_order - b.sort_order);
  }

  const mappedFloors: MapFloorView[] = ((floors ?? []) as VenueFloor[]).map((floor) => {
    const fSectors = ((sectors ?? []) as Sector[]).filter(
      (s) => s.venue_floor_id === floor.id
    );
    const fRows: MapRowView[] = ((rows ?? []) as SeatingRow[])
      .filter((r) => r.venue_floor_id === floor.id)
      .map((row) => ({
        ...row,
        aisle_positions: Array.isArray(row.aisle_positions) ? row.aisle_positions : [],
        seats: seatsByRow.get(row.id) ?? [],
      }));

    return {
      ...floor,
      layout_metadata: floor.layout_metadata ?? {},
      sectors: fSectors,
      rows: fRows,
    };
  });

  return {
    performance,
    siblingPerformances,
    floors: mappedFloors,
    serverNowIso: new Date().toISOString(),
  };
}
