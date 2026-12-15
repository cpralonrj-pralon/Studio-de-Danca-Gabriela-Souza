import type { RowAisleItem, SeatSide, SeatType } from "@/types/domain";

export interface PresetSeatDef {
  seat_number: string;
  side: SeatSide;
  sort_order: number;
  seat_type: SeatType;
  is_blocked_default?: boolean;
}

export interface PresetRowDef {
  label: string;
  sector_code: "PLAT" | "CAM-E" | "CAM-D" | "BALC";
  display_order: number;
  visual_offset_x?: number;
  visual_offset_y?: number;
  has_central_aisle: boolean;
  row_notice?: string | null;
  aisle_positions?: RowAisleItem[];
  seats: PresetSeatDef[];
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

function buildSymmetricPlateiaRow(
  label: string,
  displayOrder: number,
  maxOdd: number,
  maxEven: number,
  options?: {
    visualOffsetY?: number;
    leftTypes?: Record<number, SeatType>;
    rightTypes?: Record<number, SeatType>;
    extraCenterGap?: boolean;
  }
): PresetRowDef {
  const leftNums = makeOddDesc(maxOdd);
  const rightNums = makeEvenAsc(maxEven);

  const seats: PresetSeatDef[] = [];
  let sort = 1;
  for (const n of leftNums) {
    seats.push({
      seat_number: String(n),
      side: "left",
      sort_order: sort++,
      seat_type: options?.leftTypes?.[n] ?? "standard",
    });
  }
  for (const n of rightNums) {
    seats.push({
      seat_number: String(n),
      side: "right",
      sort_order: sort++,
      seat_type: options?.rightTypes?.[n] ?? "standard",
    });
  }

  return {
    label,
    sector_code: "PLAT",
    display_order: displayOrder,
    visual_offset_y: options?.visualOffsetY ?? 0,
    has_central_aisle: true,
    aisle_positions: options?.extraCenterGap
      ? [{ after_index: 0, width_units: 2, kind: "aisle" }]
      : [],
    seats,
  };
}

/**
 * Planta oficial transcrita fielmente das imagens enviadas do Teatro Bangu Shopping (RJ):
 * - 1o Piso: Plateia (A..R = 364 assentos) + Camarote Esquerdo (8) + Camarote Direito (8) = 380 assentos
 * - 2o Piso: Balcao (A..G = 152 assentos)
 * Total: 532 assentos.
 */
export const TEATRO_BANGU_FLOOR1_ROWS: PresetRowDef[] = [
  // Plateia A..D (8 esquerda + 8 direita = 16 cada)
  buildSymmetricPlateiaRow("A", 1, 15, 16),
  buildSymmetricPlateiaRow("B", 2, 15, 16),
  buildSymmetricPlateiaRow("C", 3, 15, 16),
  buildSymmetricPlateiaRow("D", 4, 15, 16),

  // Plateia E..H (9 esquerda + 9 direita = 18 cada)
  buildSymmetricPlateiaRow("E", 5, 17, 18),
  buildSymmetricPlateiaRow("F", 6, 17, 18),
  buildSymmetricPlateiaRow("G", 7, 17, 18),
  buildSymmetricPlateiaRow("H", 8, 17, 18),

  // Corredor transversal + Fileira I (11 esquerda + 11 direita = 22, com Cadeirante e Acompanhante nas pontas)
  buildSymmetricPlateiaRow("I", 9, 21, 22, {
    visualOffsetY: 34,
    leftTypes: {
      21: "pcd",
      19: "pcd",
      17: "companion",
      15: "companion",
    },
    rightTypes: {
      16: "companion",
      18: "companion",
      20: "pcd",
      22: "pcd",
    },
  }),

  // Plateia J..P (12 esquerda + 12 direita = 24 cada)
  buildSymmetricPlateiaRow("J", 10, 23, 24),
  buildSymmetricPlateiaRow("K", 11, 23, 24),
  buildSymmetricPlateiaRow("L", 12, 23, 24),
  buildSymmetricPlateiaRow("M", 13, 23, 24),
  buildSymmetricPlateiaRow("N", 14, 23, 24),
  buildSymmetricPlateiaRow("O", 15, 23, 24),
  buildSymmetricPlateiaRow("P", 16, 23, 24),

  // Fileira Q (12 esquerda + 12 direita = 24, com Cadeirante 1/2 e Acompanhante 3/4 junto ao corredor central)
  buildSymmetricPlateiaRow("Q", 17, 23, 24, {
    leftTypes: {
      3: "companion",
      1: "pcd",
    },
    rightTypes: {
      2: "pcd",
      4: "companion",
    },
  }),

  // Fileira R (7 esquerda + 7 direita = 14, acima do Acesso Plateia)
  buildSymmetricPlateiaRow("R", 18, 13, 14, { extraCenterGap: true }),

  // Camarote Esquerdo (1o Piso Camarote: A: 1,3 | B: 5,7 | C: 9,11 | D: 13,15)
  {
    label: "A",
    sector_code: "CAM-E",
    display_order: 101,
    has_central_aisle: false,
    seats: [
      { seat_number: "1", side: "center", sort_order: 1, seat_type: "standard" },
      { seat_number: "3", side: "center", sort_order: 2, seat_type: "standard" },
    ],
  },
  {
    label: "B",
    sector_code: "CAM-E",
    display_order: 102,
    has_central_aisle: false,
    seats: [
      { seat_number: "5", side: "center", sort_order: 1, seat_type: "standard" },
      { seat_number: "7", side: "center", sort_order: 2, seat_type: "standard" },
    ],
  },
  {
    label: "C",
    sector_code: "CAM-E",
    display_order: 103,
    has_central_aisle: false,
    seats: [
      { seat_number: "9", side: "center", sort_order: 1, seat_type: "standard" },
      { seat_number: "11", side: "center", sort_order: 2, seat_type: "standard" },
    ],
  },
  {
    label: "D",
    sector_code: "CAM-E",
    display_order: 104,
    has_central_aisle: false,
    seats: [
      { seat_number: "13", side: "center", sort_order: 1, seat_type: "standard" },
      { seat_number: "15", side: "center", sort_order: 2, seat_type: "standard" },
    ],
  },

  // Camarote Direito (1o Piso Camarote: A: 2,4 | B: 6,8 | C: 10,12 | D: 14,16)
  {
    label: "A",
    sector_code: "CAM-D",
    display_order: 201,
    has_central_aisle: false,
    seats: [
      { seat_number: "2", side: "center", sort_order: 1, seat_type: "standard" },
      { seat_number: "4", side: "center", sort_order: 2, seat_type: "standard" },
    ],
  },
  {
    label: "B",
    sector_code: "CAM-D",
    display_order: 202,
    has_central_aisle: false,
    seats: [
      { seat_number: "6", side: "center", sort_order: 1, seat_type: "standard" },
      { seat_number: "8", side: "center", sort_order: 2, seat_type: "standard" },
    ],
  },
  {
    label: "C",
    sector_code: "CAM-D",
    display_order: 203,
    has_central_aisle: false,
    seats: [
      { seat_number: "10", side: "center", sort_order: 1, seat_type: "standard" },
      { seat_number: "12", side: "center", sort_order: 2, seat_type: "standard" },
    ],
  },
  {
    label: "D",
    sector_code: "CAM-D",
    display_order: 204,
    has_central_aisle: false,
    seats: [
      { seat_number: "14", side: "center", sort_order: 1, seat_type: "standard" },
      { seat_number: "16", side: "center", sort_order: 2, seat_type: "standard" },
    ],
  },
];

function buildBalcaoRow(
  label: string,
  displayOrder: number,
  maxOdd: number,
  maxEven: number,
  options?: {
    restricted?: boolean;
    rowNotice?: string | null;
    obstacles?: RowAisleItem[];
  }
): PresetRowDef {
  const leftNums = makeOddDesc(maxOdd);
  const rightNums = makeEvenAsc(maxEven);
  const seatType: SeatType = options?.restricted ? "restricted_view" : "standard";

  const seats: PresetSeatDef[] = [];
  let sort = 1;
  for (const n of leftNums) {
    seats.push({ seat_number: String(n), side: "left", sort_order: sort++, seat_type: seatType });
  }
  for (const n of rightNums) {
    seats.push({ seat_number: String(n), side: "right", sort_order: sort++, seat_type: seatType });
  }

  return {
    label,
    sector_code: "BALC",
    display_order: displayOrder,
    has_central_aisle: true,
    row_notice: options?.rowNotice ?? null,
    aisle_positions: options?.obstacles ?? [],
    seats,
  };
}

export const TEATRO_BANGU_FLOOR2_ROWS: PresetRowDef[] = [
  buildBalcaoRow("A", 1, 23, 24, {
    restricted: true,
    rowNotice: 'Assentos da fileira "A e B" possuem visão parcial',
  }),
  buildBalcaoRow("B", 2, 23, 24, {
    restricted: true,
    rowNotice: 'Assentos da fileira "A e B" possuem visão parcial',
  }),
  buildBalcaoRow("C", 3, 23, 24),
  buildBalcaoRow("D", 4, 23, 24),
  buildBalcaoRow("E", 5, 23, 24),
  buildBalcaoRow("F", 6, 23, 24),
  buildBalcaoRow("G", 7, 7, 8, {
    obstacles: [
      { after_index: 0, width_units: 4, label: "Controle de Som e Luz", kind: "obstacle" },
      { after_index: 1, width_units: 4, label: "Controle de Som e Luz", kind: "obstacle" },
    ],
  }),
];
