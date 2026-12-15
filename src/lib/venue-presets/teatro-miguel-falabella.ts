import type { SeatType } from "@/types/domain";
import type { PresetRowDef, PresetSeatDef } from "./teatro-bangu-shopping";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function makeOddDesc(maxOdd: number): number[] {
  const nums: number[] = [];
  for (let n = maxOdd; n >= 1; n -= 2) nums.push(n);
  return nums;
}

function makeEvenAsc(maxEven: number): number[] {
  const nums: number[] = [];
  for (let n = 2; n <= maxEven; n += 2) nums.push(n);
  return nums;
}

function buildMiguelFalabellaRow(
  label: string,
  sectorCode: "PLAT" | "BALC",
  displayOrder: number,
  maxOdd: number,
  maxEven: number,
  options?: {
    leftTypes?: Record<number, SeatType>;
    rightTypes?: Record<number, SeatType>;
    rowNotice?: string | null;
  }
): PresetRowDef {
  const leftNums = makeOddDesc(maxOdd);
  const rightNums = makeEvenAsc(maxEven);

  const seats: PresetSeatDef[] = [];
  let sort = 1;

  for (const n of leftNums) {
    seats.push({
      seat_number: pad2(n),
      side: "left",
      sort_order: sort++,
      seat_type: options?.leftTypes?.[n] ?? "standard",
    });
  }

  for (const n of rightNums) {
    seats.push({
      seat_number: pad2(n),
      side: "right",
      sort_order: sort++,
      seat_type: options?.rightTypes?.[n] ?? "standard",
    });
  }

  return {
    label,
    sector_code: sectorCode,
    display_order: displayOrder,
    visual_offset_y: 0,
    has_central_aisle: true,
    row_notice: options?.rowNotice ?? null,
    aisle_positions: [],
    seats,
  };
}

/**
 * Planta oficial transcrita fielmente das imagens enviadas do Teatro Miguel Falabella (NorteShopping — RJ):
 *
 * - 1º Piso — Plateia (Fileiras A..N, sem a letra K):
 *   · A: ímpares 21..01 (11) | pares 02..22 (11) = 22
 *   · B: ímpares 23..01 (12, 03/01 Deficiente Visual) | pares 02..24 (12, 02/04 Deficiente Visual) = 24
 *   · C: ímpares 23..01 (12, 03/01 Deficiente Auditivo) | pares 02..24 (12, 02/04 Deficiente Auditivo) = 24
 *   · D, E, F, G, H, I, J, L: 8 fileiras × 24 (23..01 | 02..24) = 192
 *   · M: ímpares 21..01 (11, 21/01 Obeso/PMR) | pares 02..22 (11, 02/22 Obeso/PMR) = 22
 *   · N: ímpares 23..01 (12, 19 e 09 Cadeirante; 17, 15, 07, 05 Acompanhante) | pares 02..24 (12) = 24
 *   Subtotal 1º Piso Plateia = 308 assentos
 *
 * - 2º Piso — Balcão (Acesso por escadas — Fileiras O..T):
 *   · O, P, Q, R, S, T: 6 fileiras × 22 (21..01 | 02..22) = 132
 *   Subtotal 2º Piso Balcão = 132 assentos
 *
 * Total oficial: 440 assentos.
 */
export const TEATRO_MIGUEL_FALABELLA_FLOOR1_ROWS: PresetRowDef[] = [
  buildMiguelFalabellaRow("A", "PLAT", 1, 21, 22),
  buildMiguelFalabellaRow("B", "PLAT", 2, 23, 24, {
    leftTypes: { 3: "pcd", 1: "pcd" },
    rightTypes: { 2: "pcd", 4: "pcd" },
    rowNotice: "Assentos 01, 02, 03 e 04 reservados para Deficiente Visual",
  }),
  buildMiguelFalabellaRow("C", "PLAT", 3, 23, 24, {
    leftTypes: { 3: "pcd", 1: "pcd" },
    rightTypes: { 2: "pcd", 4: "pcd" },
    rowNotice: "Assentos 01, 02, 03 e 04 reservados para Deficiente Auditivo",
  }),
  buildMiguelFalabellaRow("D", "PLAT", 4, 23, 24),
  buildMiguelFalabellaRow("E", "PLAT", 5, 23, 24),
  buildMiguelFalabellaRow("F", "PLAT", 6, 23, 24),
  buildMiguelFalabellaRow("G", "PLAT", 7, 23, 24),
  buildMiguelFalabellaRow("H", "PLAT", 8, 23, 24),
  buildMiguelFalabellaRow("I", "PLAT", 9, 23, 24),
  buildMiguelFalabellaRow("J", "PLAT", 10, 23, 24),
  // Pula a letra K exatamente como na planta oficial do Teatro Miguel Falabella
  buildMiguelFalabellaRow("L", "PLAT", 11, 23, 24),
  buildMiguelFalabellaRow("M", "PLAT", 12, 21, 22, {
    leftTypes: { 21: "pcd", 1: "pcd" },
    rightTypes: { 2: "pcd", 22: "pcd" },
    rowNotice: "Assentos 21, 01, 02 e 22 destinados a Pessoa Obesa / PMR",
  }),
  buildMiguelFalabellaRow("N", "PLAT", 13, 23, 24, {
    leftTypes: {
      19: "pcd",
      17: "companion",
      15: "companion",
      9: "pcd",
      7: "companion",
      5: "companion",
    },
    rowNotice: "Assentos 19 e 09 para Cadeirante; 17, 15, 07 e 05 para Acompanhante",
  }),
];

export const TEATRO_MIGUEL_FALABELLA_FLOOR2_ROWS: PresetRowDef[] = [
  buildMiguelFalabellaRow("O", "BALC", 1, 21, 22),
  buildMiguelFalabellaRow("P", "BALC", 2, 21, 22),
  buildMiguelFalabellaRow("Q", "BALC", 3, 21, 22),
  buildMiguelFalabellaRow("R", "BALC", 4, 21, 22),
  buildMiguelFalabellaRow("S", "BALC", 5, 21, 22),
  buildMiguelFalabellaRow("T", "BALC", 6, 21, 22),
];

export const TEATRO_MIGUEL_FALABELLA_META = {
  name: "Teatro Miguel Falabella",
  address: "Av. Dom Hélder Câmara, 5332 — NorteShopping",
  city: "Rio de Janeiro",
  state: "RJ",
  description:
    "Planta oficial do Teatro Miguel Falabella (NorteShopping): 1º Piso Plateia (Fileiras A a N, sem K — 308 lugares) e 2º Piso Balcão com acesso por escadas (Fileiras O a T — 132 lugares). Total: 440 lugares.",
  floor1Capacity: 308,
  floor2Capacity: 132,
  totalCapacity: 440,
} as const;
