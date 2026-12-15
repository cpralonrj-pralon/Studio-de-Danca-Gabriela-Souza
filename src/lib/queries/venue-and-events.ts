import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  EventRecord,
  MapFloorView,
  MapRowView,
  MapSeatView,
  Seat,
  SeatingRow,
  Sector,
  Venue,
  VenueFloor,
} from "@/types/domain";

export interface VenueWithStructure extends Venue {
  floors: Array<
    VenueFloor & {
      sectors: Sector[];
      rows: Array<SeatingRow & { seats: Seat[] }>;
    }
  >;
}

export async function getVenuesWithStructure(schoolId: string): Promise<VenueWithStructure[]> {
  const supabase = await createServerSupabaseClient();
  const { data: venues } = await supabase
    .from("venues")
    .select("*")
    .eq("school_id", schoolId)
    .order("created_at", { ascending: true });

  if (!venues || venues.length === 0) return [];

  const venueIds = venues.map((v) => v.id);
  const { data: floors } = await supabase
    .from("venue_floors")
    .select("*")
    .in("venue_id", venueIds)
    .order("display_order", { ascending: true });

  const floorIds = (floors ?? []).map((f) => f.id);
  const { data: sectors } =
    floorIds.length > 0
      ? await supabase
          .from("sectors")
          .select("*")
          .in("venue_floor_id", floorIds)
          .order("display_order", { ascending: true })
      : { data: [] };

  const { data: rows } =
    floorIds.length > 0
      ? await supabase
          .from("seating_rows")
          .select("*")
          .in("venue_floor_id", floorIds)
          .order("display_order", { ascending: true })
      : { data: [] };

  const rowIds = (rows ?? []).map((r) => r.id);
  const { data: seats } =
    rowIds.length > 0
      ? await supabase
          .from("seats")
          .select("*")
          .in("seating_row_id", rowIds)
          .eq("is_active", true)
          .order("sort_order", { ascending: true })
      : { data: [] };

  return (venues as Venue[]).map((venue) => {
    const vFloors = ((floors ?? []) as VenueFloor[])
      .filter((f) => f.venue_id === venue.id)
      .map((floor) => {
        const fSectors = ((sectors ?? []) as Sector[]).filter(
          (s) => s.venue_floor_id === floor.id
        );
        const fRows = ((rows ?? []) as SeatingRow[])
          .filter((r) => r.venue_floor_id === floor.id)
          .map((row) => ({
            ...row,
            aisle_positions: Array.isArray(row.aisle_positions) ? row.aisle_positions : [],
            seats: ((seats ?? []) as Seat[]).filter((s) => s.seating_row_id === row.id),
          }));

        return {
          ...floor,
          layout_metadata: floor.layout_metadata ?? {},
          sectors: fSectors,
          rows: fRows,
        };
      });

    return {
      ...venue,
      floors: vFloors,
    };
  });
}

export interface EventWithCounts extends EventRecord {
  stats: {
    total: number;
    sold: number;
    available: number;
    blocked: number;
    reserved: number;
  };
}

export async function getEventsWithStats(schoolId: string): Promise<EventWithCounts[]> {
  const supabase = await createServerSupabaseClient();
  const { data: events } = await supabase
    .from("events")
    .select("*")
    .eq("school_id", schoolId)
    .order("event_date", { ascending: false });

  if (!events || events.length === 0) return [];

  const eventIds = events.map((e) => e.id);
  const countMap = new Map<
    string,
    { total: number; sold: number; available: number; blocked: number; reserved: number }
  >();

  // Usa RPC agregada no PostgreSQL (migration 0005), com fallback paginado para evitar limite de 1.000 linhas
  const { data: rpcStats, error: rpcError } = await supabase.rpc("get_event_seat_stats", {
    p_school_id: schoolId,
    p_event_id: null,
  });

  if (!rpcError && Array.isArray(rpcStats)) {
    for (const row of rpcStats as Array<{
      event_id: string;
      total_seats: number;
      sold_seats: number;
      available_seats: number;
      blocked_seats: number;
      reserved_seats: number;
    }>) {
      countMap.set(row.event_id, {
        total: Number(row.total_seats ?? 0),
        sold: Number(row.sold_seats ?? 0),
        available: Number(row.available_seats ?? 0),
        blocked: Number(row.blocked_seats ?? 0),
        reserved: Number(row.reserved_seats ?? 0),
      });
    }
  } else {
    const PAGE_SIZE = 1000;
    let from = 0;
    while (true) {
      const { data: chunk } = await supabase
        .from("event_seats")
        .select("event_id, status")
        .in("event_id", eventIds)
        .range(from, from + PAGE_SIZE - 1);

      const rows = chunk ?? [];
      for (const es of rows) {
        const entry = countMap.get(es.event_id) ?? {
          total: 0,
          sold: 0,
          available: 0,
          blocked: 0,
          reserved: 0,
        };
        entry.total += 1;
        if (es.status === "sold") entry.sold += 1;
        else if (es.status === "available") entry.available += 1;
        else if (es.status === "blocked") entry.blocked += 1;
        else if (es.status === "reserved") entry.reserved += 1;
        countMap.set(es.event_id, entry);
      }
      if (rows.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }
  }

  return (events as EventRecord[]).map((ev) => ({
    ...ev,
    stats: countMap.get(ev.id) ?? {
      total: 0,
      sold: 0,
      available: 0,
      blocked: 0,
      reserved: 0,
    },
  }));
}

export async function getEventSeatMap(eventId: string): Promise<{
  event: EventRecord | null;
  floors: MapFloorView[];
}> {
  const supabase = await createServerSupabaseClient();
  const { data: event } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .single();

  if (!event) {
    return { event: null, floors: [] };
  }

  const { data: floors } = await supabase
    .from("venue_floors")
    .select("*")
    .eq("venue_id", event.venue_id)
    .order("display_order", { ascending: true });

  const floorIds = (floors ?? []).map((f) => f.id);
  if (floorIds.length === 0) {
    return { event: event as EventRecord, floors: [] };
  }

  const [{ data: sectors }, { data: rows }] = await Promise.all([
    supabase
      .from("sectors")
      .select("*")
      .in("venue_floor_id", floorIds)
      .order("display_order", { ascending: true }),
    supabase
      .from("seating_rows")
      .select("*")
      .in("venue_floor_id", floorIds)
      .order("display_order", { ascending: true }),
  ]);

  // Busca paginada de event_seats (suporta teatros com mais de 1.000 lugares)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const eventSeats: any[] = [];
  const PAGE_SIZE = 1000;
  let seatFrom = 0;
  while (true) {
    let { data: chunk, error: chunkErr } = await supabase
      .from("event_seats")
      .select(
        "id, event_id, seat_id, sector_id, price_cents, status, blocked_reason, hold_kind, reserved_until, seats!inner(id, seating_row_id, seat_number, side, sort_order, seat_type, is_active)"
      )
      .eq("event_id", eventId)
      .range(seatFrom, seatFrom + PAGE_SIZE - 1);

    if (chunkErr) {
      const fallback = await supabase
        .from("event_seats")
        .select(
          "id, event_id, seat_id, sector_id, price_cents, status, blocked_reason, seats!inner(id, seating_row_id, seat_number, side, sort_order, seat_type, is_active)"
        )
        .eq("event_id", eventId)
        .range(seatFrom, seatFrom + PAGE_SIZE - 1);
      chunk = fallback.data as typeof chunk;
      chunkErr = fallback.error;
    }

    const chunkRows = chunk ?? [];
    eventSeats.push(...chunkRows);
    if (chunkRows.length < PAGE_SIZE) break;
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

  for (const es of eventSeats ?? []) {
    const rawSeat = Array.isArray(es.seats) ? es.seats[0] : es.seats;
    if (!rawSeat) continue;
    const row = rowById.get(rawSeat.seating_row_id);
    const sector = sectorById.get(es.sector_id);
    if (!row || !sector) continue;
    const floor = floorById.get(row.venue_floor_id);
    if (!floor) continue;

    const mapped: MapSeatView = {
      event_seat_id: es.id,
      event_id: es.event_id,
      seat_id: es.seat_id,
      seat_number: rawSeat.seat_number,
      side: rawSeat.side,
      sort_order: rawSeat.sort_order,
      seat_type: rawSeat.seat_type,
      status: es.status,
      price_cents: es.price_cents,
      blocked_reason: es.blocked_reason,
      hold_kind: es.hold_kind ?? null,
      reserved_until: es.reserved_until ?? null,
      is_complimentary: es.hold_kind === "complimentary",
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
    event: event as EventRecord,
    floors: mappedFloors,
  };
}
