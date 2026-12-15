export interface OperationalSeatSnapshot {
  id: string;
  seat_id: string;
  sector_id: string;
  sector_name: string;
  floor_name: string;
  row_label: string;
  seat_number: string;
  status: "available" | "reserved" | "sold" | "blocked" | "complimentary";
  hold_kind: string | null;
  price_cents: number;
  block_reason: string | null;
  reserved_until: string | null;
  active_reservation_id: string | null;
}

export interface SectorOccupancySummary {
  sectorId: string;
  sectorName: string;
  total: number;
  sold: number;
  complimentary: number;
  reserved: number;
  blocked: number;
  available: number;
  occupancyPercent: number;
}

export interface QueueWaitEntrySample {
  joined_at: string;
  admitted_at: string | null;
}

export interface OperationalSeatTotals {
  totalSeats: number;
  soldSeats: number;
  complimentarySeats: number;
  reservedSeats: number;
  adminHoldSeats: number;
  blockedSeats: number;
  availableSeats: number;
  occupancyPercent: number;
}

/**
 * Calcula totais globais do inventário de assentos (online + presencial unificados).
 */
export function computeSeatInventoryTotals(
  seats: OperationalSeatSnapshot[]
): OperationalSeatTotals {
  let soldSeats = 0;
  let complimentarySeats = 0;
  let reservedSeats = 0;
  let adminHoldSeats = 0;
  let blockedSeats = 0;
  let availableSeats = 0;

  for (const s of seats) {
    if (s.status === "sold") soldSeats += 1;
    else if (s.status === "complimentary") complimentarySeats += 1;
    else if (s.status === "blocked") blockedSeats += 1;
    else if (s.status === "reserved") {
      reservedSeats += 1;
      if (s.hold_kind === "admin_hold") adminHoldSeats += 1;
    } else {
      availableSeats += 1;
    }
  }

  const totalSeats = seats.length;
  const occupied = soldSeats + complimentarySeats;
  const occupancyPercent =
    totalSeats > 0 ? Math.round((occupied / totalSeats) * 1000) / 10 : 0;

  return {
    totalSeats,
    soldSeats,
    complimentarySeats,
    reservedSeats,
    adminHoldSeats,
    blockedSeats,
    availableSeats,
    occupancyPercent,
  };
}

/**
 * Calcula ocupação detalhada por setor (Plateia, Camarotes, Balcão, etc.).
 */
export function computeSectorOccupancy(
  seats: OperationalSeatSnapshot[]
): SectorOccupancySummary[] {
  const bySector = new Map<string, SectorOccupancySummary>();

  for (const s of seats) {
    let bucket = bySector.get(s.sector_id);
    if (!bucket) {
      bucket = {
        sectorId: s.sector_id,
        sectorName: s.sector_name,
        total: 0,
        sold: 0,
        complimentary: 0,
        reserved: 0,
        blocked: 0,
        available: 0,
        occupancyPercent: 0,
      };
      bySector.set(s.sector_id, bucket);
    }

    bucket.total += 1;
    if (s.status === "sold") bucket.sold += 1;
    else if (s.status === "complimentary") bucket.complimentary += 1;
    else if (s.status === "reserved") bucket.reserved += 1;
    else if (s.status === "blocked") bucket.blocked += 1;
    else bucket.available += 1;
  }

  const list = Array.from(bySector.values());
  for (const b of list) {
    b.occupancyPercent =
      b.total > 0 ? Math.round(((b.sold + b.complimentary) / b.total) * 1000) / 10 : 0;
  }

  return list.sort((a, b) => b.total - a.total || a.sectorName.localeCompare(b.sectorName));
}

/**
 * Calcula o tempo médio real de espera (em segundos e minutos arredondados)
 * com base nas entradas efetivamente admitidas na fila virtual.
 */
export function computeAverageQueueWait(entries: QueueWaitEntrySample[]): {
  sampleCount: number;
  avgWaitSeconds: number;
  avgWaitMinutes: number;
} {
  let totalSec = 0;
  let sampleCount = 0;

  for (const e of entries) {
    if (!e.admitted_at || !e.joined_at) continue;
    const startMs = Date.parse(e.joined_at);
    const endMs = Date.parse(e.admitted_at);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) continue;
    totalSec += Math.floor((endMs - startMs) / 1000);
    sampleCount += 1;
  }

  if (sampleCount === 0) {
    return { sampleCount: 0, avgWaitSeconds: 0, avgWaitMinutes: 0 };
  }

  const avgWaitSeconds = Math.round(totalSec / sampleCount);
  const avgWaitMinutes = Math.round((avgWaitSeconds / 60) * 10) / 10;
  return { sampleCount, avgWaitSeconds, avgWaitMinutes };
}
