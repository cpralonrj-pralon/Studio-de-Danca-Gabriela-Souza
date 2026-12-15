import { describe, expect, it } from "vitest";
import {
  TEATRO_MIGUEL_FALABELLA_FLOOR1_ROWS,
  TEATRO_MIGUEL_FALABELLA_FLOOR2_ROWS,
  TEATRO_MIGUEL_FALABELLA_META,
} from "@/lib/venue-presets/teatro-miguel-falabella";

describe("Planta Oficial — Teatro Miguel Falabella (440 lugares)", () => {
  it("soma exatamente 308 lugares na Plateia (1º Piso) e 132 no Balcão (2º Piso) = 440 lugares", () => {
    const f1Seats = TEATRO_MIGUEL_FALABELLA_FLOOR1_ROWS.reduce((acc, r) => acc + r.seats.length, 0);
    const f2Seats = TEATRO_MIGUEL_FALABELLA_FLOOR2_ROWS.reduce((acc, r) => acc + r.seats.length, 0);

    expect(f1Seats).toBe(308);
    expect(f2Seats).toBe(132);
    expect(f1Seats + f2Seats).toBe(TEATRO_MIGUEL_FALABELLA_META.totalCapacity);
    expect(f1Seats + f2Seats).toBe(440);
  });

  it("respeita exatamente as letras de fileira A..N (pulando K) na Plateia e O..T no Balcão", () => {
    expect(TEATRO_MIGUEL_FALABELLA_FLOOR1_ROWS.map((r) => r.label)).toEqual([
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "G",
      "H",
      "I",
      "J",
      "L",
      "M",
      "N",
    ]);
    expect(TEATRO_MIGUEL_FALABELLA_FLOOR2_ROWS.map((r) => r.label)).toEqual([
      "O",
      "P",
      "Q",
      "R",
      "S",
      "T",
    ]);
  });

  it("preserva numeração ímpar decrescente à esquerda, par crescente à direita e marcações de acessibilidade", () => {
    const rowA = TEATRO_MIGUEL_FALABELLA_FLOOR1_ROWS.find((r) => r.label === "A")!;
    expect(rowA.seats.filter((s) => s.side === "left").map((s) => s.seat_number)).toEqual([
      "21",
      "19",
      "17",
      "15",
      "13",
      "11",
      "09",
      "07",
      "05",
      "03",
      "01",
    ]);
    expect(rowA.seats.filter((s) => s.side === "right").map((s) => s.seat_number)).toEqual([
      "02",
      "04",
      "06",
      "08",
      "10",
      "12",
      "14",
      "16",
      "18",
      "20",
      "22",
    ]);

    // Fileira N: Cadeirantes 19 e 09 + Acompanhantes 17, 15, 07, 05
    const rowN = TEATRO_MIGUEL_FALABELLA_FLOOR1_ROWS.find((r) => r.label === "N")!;
    expect(rowN.seats.filter((s) => s.seat_type === "pcd").map((s) => s.seat_number)).toEqual([
      "19",
      "09",
    ]);
    expect(
      rowN.seats.filter((s) => s.seat_type === "companion").map((s) => s.seat_number)
    ).toEqual(["17", "15", "07", "05"]);

    // Fileira M: 21, 01, 02, 22 (PMR/Obeso)
    const rowM = TEATRO_MIGUEL_FALABELLA_FLOOR1_ROWS.find((r) => r.label === "M")!;
    expect(rowM.seats.filter((s) => s.seat_type === "pcd").map((s) => s.seat_number)).toEqual([
      "21",
      "01",
      "02",
      "22",
    ]);
  });
});
