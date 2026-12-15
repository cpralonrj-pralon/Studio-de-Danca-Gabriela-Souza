import type { FloorLayoutMetadata, MapFloorView } from "@/types/domain";
import type { PresetSeatDef } from "./teatro-bangu-shopping";

export type CulturalVenuePresetKey = "arlindo_cruz" | "hermeto_pascoal";

export interface GeneralAdmissionVenuePreset {
  key: CulturalVenuePresetKey;
  name: string;
  shortLabel: string;
  address: string;
  city: string;
  state: string;
  capacity: number;
  capacityNote: string;
  description: string;
  floorName: string;
  floorDescription: string;
  sectorName: string;
  sectorCode: string;
  sectorColor: string;
  defaultPriceCents: number;
  layoutMetadata: FloorLayoutMetadata;
}

export const GENERAL_ADMISSION_ROW_LABEL = "LIVRE";

/**
 * Lonas e Espaços Culturais sem cadeira marcada (Entrada Livre — Ordem de Chegada).
 * Capacidades baseadas nos registros públicos localizados via Google,
 * mantendo ajuste livre no Configurador caso a produção defina outra lotação.
 */
export const CULTURAL_VENUE_PRESETS: Record<CulturalVenuePresetKey, GeneralAdmissionVenuePreset> = {
  arlindo_cruz: {
    key: "arlindo_cruz",
    name: "Espaço Cultural Arlindo Cruz",
    shortLabel: "Espaço Arlindo Cruz (120)",
    address: "Rua Marechal Joaquim Inácio, s/nº (sob o Viaduto de Realengo) — Realengo",
    city: "Rio de Janeiro",
    state: "RJ",
    capacity: 120,
    capacityNote:
      "Referência pública de 120 lugares em formato de apresentação/auditório (espaço cultural livre sem cadeira marcada; lotação ajustável conforme montagem do evento).",
    description:
      "Espaço Cultural Arlindo Cruz (Realengo) — Lona/espaço cultural de entrada livre (sem cadeira marcada, ocupação por ordem de chegada). Capacidade de referência: 120 lugares.",
    floorName: "Área Única — Entrada Livre (Sem Cadeira Marcada)",
    floorDescription: "Espaço cultural sem cadeira marcada — ocupação por ordem de chegada.",
    sectorName: "Plateia Livre (Ordem de Chegada)",
    sectorCode: "LIVRE",
    sectorColor: "#1d4ed8",
    defaultPriceCents: 4000,
    layoutMetadata: {
      seating_mode: "general_admission",
      row_label_position: "center",
      top_barrier_label: "PALCO",
      bottom_access_label: "Entrada Livre — Ordem de Chegada (Sem Cadeira Marcada)",
    },
  },
  hermeto_pascoal: {
    key: "hermeto_pascoal",
    name: "Areninha Cultural Hermeto Pascoal",
    shortLabel: "Areninha Hermeto Pascoal (320)",
    address: "Praça Primeiro de Maio, s/nº — Bangu, CEP 21830-006",
    city: "Rio de Janeiro",
    state: "RJ",
    capacity: 320,
    capacityNote:
      "Capacidade oficial de 320 lugares na arquibancada/teatro interno climatizado (antiga Lona Cultural de Bangu; área externa adicional comporta até 300 pessoas).",
    description:
      "Areninha Cultural Hermeto Pascoal (antiga Lona Cultural de Bangu) — Entrada livre sem cadeira marcada (ocupação por ordem de chegada). Capacidade interna oficial: 320 lugares.",
    floorName: "Arena Interna — Entrada Livre (Sem Cadeira Marcada)",
    floorDescription:
      "Arquibancada e plateia interna sem cadeira marcada — ocupação por ordem de chegada (320 lugares).",
    sectorName: "Arquibancada / Plateia Livre",
    sectorCode: "LIVRE",
    sectorColor: "#0b2454",
    defaultPriceCents: 4000,
    layoutMetadata: {
      seating_mode: "general_admission",
      row_label_position: "center",
      top_barrier_label: "PALCO",
      bottom_access_label: "Entrada Livre — Ordem de Chegada (Sem Cadeira Marcada)",
    },
  },
};

export function getCulturalVenuePreset(key: CulturalVenuePresetKey): GeneralAdmissionVenuePreset {
  return CULTURAL_VENUE_PRESETS[key];
}

/**
 * Gera os slots de capacidade (vagas de lotação) para espaços sem cadeira marcada.
 * Cada slot é controlado atomicamente pelo motor de reservas/vendas no PostgreSQL,
 * impedindo overbooking mesmo sob alta concorrência, mas apresentado como entrada livre.
 */
export function buildGeneralAdmissionSeats(capacity: number): PresetSeatDef[] {
  const safeCap = Math.max(1, Math.min(5000, Math.floor(capacity)));
  const padWidth = Math.max(3, String(safeCap).length);
  const seats: PresetSeatDef[] = [];
  for (let i = 1; i <= safeCap; i += 1) {
    seats.push({
      seat_number: String(i).padStart(padWidth, "0"),
      side: "center",
      sort_order: i,
      seat_type: "standard",
    });
  }
  return seats;
}

export function isGeneralAdmissionFloor(
  floor: { layout_metadata?: FloorLayoutMetadata | null } | null | undefined
): boolean {
  return floor?.layout_metadata?.seating_mode === "general_admission";
}

export function isGeneralAdmissionVenue(
  floors: Array<{ layout_metadata?: FloorLayoutMetadata | null }> | null | undefined
): boolean {
  if (!floors || floors.length === 0) return false;
  return floors.every((f) => isGeneralAdmissionFloor(f));
}

export function isGeneralAdmissionRowLabel(rowLabel: string | null | undefined): boolean {
  return (rowLabel ?? "").trim().toUpperCase() === GENERAL_ADMISSION_ROW_LABEL;
}

export function formatTicketSeatDisplay(rowLabel: string, seatNumber: string): string {
  if (isGeneralAdmissionRowLabel(rowLabel)) {
    return "Entrada Livre (Ordem de Chegada)";
  }
  return `Fileira ${rowLabel} · Assento ${seatNumber}`;
}

export function countGeneralAdmissionMetrics(floors: MapFloorView[]) {
  const allSeats = floors.flatMap((f) => f.rows.flatMap((r) => r.seats));
  const availableSeats = allSeats.filter((s) => s.status === "available");
  const reservedSeats = allSeats.filter((s) => s.status === "reserved");
  const soldSeats = allSeats.filter((s) => s.status === "sold");
  const blockedSeats = allSeats.filter((s) => s.status === "blocked");
  const unitPriceCents =
    availableSeats[0]?.price_cents ?? allSeats[0]?.price_cents ?? 0;

  return {
    total: allSeats.length,
    available: availableSeats.length,
    reserved: reservedSeats.length,
    sold: soldSeats.length,
    blocked: blockedSeats.length,
    availableSeats,
    blockedSeats,
    unitPriceCents,
  };
}
