import { describe, expect, it } from "vitest";
import {
  computeAverageQueueWait,
  computeSeatInventoryTotals,
  computeSectorOccupancy,
  type OperationalSeatSnapshot,
} from "@/lib/ticketing/admin-ops-helpers";

function makeSeat(
  partial: Partial<OperationalSeatSnapshot> & Pick<OperationalSeatSnapshot, "id" | "sector_id" | "sector_name" | "status">
): OperationalSeatSnapshot {
  return {
    seat_id: `s-${partial.id}`,
    floor_name: "1º Piso",
    row_label: "A",
    seat_number: partial.id,
    hold_kind: null,
    price_cents: 8000,
    block_reason: null,
    reserved_until: null,
    active_reservation_id: null,
    ...partial,
  };
}

describe("Fase 7 — Painel Operacional da Bilheteria & Fila Virtual (Métricas e Ocupação)", () => {
  it("calcula totais globais de inventário distinguindo reservas de comprador e admin_hold", () => {
    const seats: OperationalSeatSnapshot[] = [
      makeSeat({ id: "1", sector_id: "plat", sector_name: "Plateia", status: "sold" }),
      makeSeat({ id: "2", sector_id: "plat", sector_name: "Plateia", status: "sold" }),
      makeSeat({ id: "3", sector_id: "plat", sector_name: "Plateia", status: "complimentary" }),
      makeSeat({ id: "4", sector_id: "plat", sector_name: "Plateia", status: "reserved", hold_kind: "buyer" }),
      makeSeat({ id: "5", sector_id: "plat", sector_name: "Plateia", status: "reserved", hold_kind: "admin_hold" }),
      makeSeat({ id: "6", sector_id: "balc", sector_name: "Balcão", status: "blocked" }),
      makeSeat({ id: "7", sector_id: "balc", sector_name: "Balcão", status: "available" }),
      makeSeat({ id: "8", sector_id: "balc", sector_name: "Balcão", status: "available" }),
    ];

    const totals = computeSeatInventoryTotals(seats);
    expect(totals).toEqual({
      totalSeats: 8,
      soldSeats: 2,
      complimentarySeats: 1,
      reservedSeats: 2,
      adminHoldSeats: 1,
      blockedSeats: 1,
      availableSeats: 2,
      occupancyPercent: 37.5, // (2 sold + 1 complimentary) / 8 = 37.5%
    });
  });

  it("calcula ocupação detalhada por setor ordenada por capacidade", () => {
    const seats: OperationalSeatSnapshot[] = [
      makeSeat({ id: "1", sector_id: "plat", sector_name: "Plateia", status: "sold" }),
      makeSeat({ id: "2", sector_id: "plat", sector_name: "Plateia", status: "sold" }),
      makeSeat({ id: "3", sector_id: "plat", sector_name: "Plateia", status: "available" }),
      makeSeat({ id: "4", sector_id: "plat", sector_name: "Plateia", status: "blocked" }),
      makeSeat({ id: "5", sector_id: "balc", sector_name: "Balcão", status: "complimentary" }),
      makeSeat({ id: "6", sector_id: "balc", sector_name: "Balcão", status: "available" }),
    ];

    const sectors = computeSectorOccupancy(seats);
    expect(sectors).toHaveLength(2);
    expect(sectors[0]).toMatchObject({
      sectorName: "Plateia",
      total: 4,
      sold: 2,
      available: 1,
      blocked: 1,
      occupancyPercent: 50,
    });
    expect(sectors[1]).toMatchObject({
      sectorName: "Balcão",
      total: 2,
      complimentary: 1,
      available: 1,
      occupancyPercent: 50,
    });
  });

  it("calcula tempo médio de espera da fila ignorando entradas ainda não admitidas ou inválidas", () => {
    const wait = computeAverageQueueWait([
      {
        joined_at: "2026-12-20T18:00:00.000Z",
        admitted_at: "2026-12-20T18:05:00.000Z", // 300s (5 min)
      },
      {
        joined_at: "2026-12-20T18:00:00.000Z",
        admitted_at: "2026-12-20T18:11:00.000Z", // 660s (11 min)
      },
      {
        joined_at: "2026-12-20T18:02:00.000Z",
        admitted_at: null, // ainda na fila
      },
    ]);

    expect(wait).toEqual({
      sampleCount: 2,
      avgWaitSeconds: 480,
      avgWaitMinutes: 8,
    });

    expect(computeAverageQueueWait([])).toEqual({
      sampleCount: 0,
      avgWaitSeconds: 0,
      avgWaitMinutes: 0,
    });
  });
});
