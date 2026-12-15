import { describe, expect, it } from "vitest";
import {
  buildGeneralAdmissionSeats,
  CULTURAL_VENUE_PRESETS,
  formatTicketSeatDisplay,
  GENERAL_ADMISSION_ROW_LABEL,
  isGeneralAdmissionFloor,
  isGeneralAdmissionVenue,
} from "@/lib/venue-presets/lonas-culturais";
import { formatSeatCodeList } from "@/lib/ticketing/reservation-helpers";

describe("Lonas Culturais sem cadeira marcada (Entrada Livre)", () => {
  it("define corretamente Espaço Cultural Arlindo Cruz (120) e Areninha Cultural Hermeto Pascoal (320)", () => {
    const arlindo = CULTURAL_VENUE_PRESETS.arlindo_cruz;
    const hermeto = CULTURAL_VENUE_PRESETS.hermeto_pascoal;

    expect(arlindo.name).toBe("Espaço Cultural Arlindo Cruz");
    expect(arlindo.capacity).toBe(120);
    expect(arlindo.layoutMetadata.seating_mode).toBe("general_admission");

    expect(hermeto.name).toBe("Areninha Cultural Hermeto Pascoal");
    expect(hermeto.capacity).toBe(320);
    expect(hermeto.layoutMetadata.seating_mode).toBe("general_admission");
  });

  it("gera os slots de lotação sem cadeira marcada com contagem exata e ordenação sequencial", () => {
    const arlindoSeats = buildGeneralAdmissionSeats(120);
    expect(arlindoSeats).toHaveLength(120);
    expect(arlindoSeats[0]?.seat_number).toBe("001");
    expect(arlindoSeats[119]?.seat_number).toBe("120");

    const hermetoSeats = buildGeneralAdmissionSeats(320);
    expect(hermetoSeats).toHaveLength(320);
    expect(hermetoSeats[0]?.seat_number).toBe("001");
    expect(hermetoSeats[319]?.seat_number).toBe("320");
  });

  it("identifica pisos de entrada livre e formata rótulos sem confundir com cadeiras marcadas", () => {
    const gaFloor = { layout_metadata: { seating_mode: "general_admission" as const } };
    const numberedFloor = { layout_metadata: { row_label_position: "center" as const } };

    expect(isGeneralAdmissionFloor(gaFloor)).toBe(true);
    expect(isGeneralAdmissionFloor(numberedFloor)).toBe(false);
    expect(isGeneralAdmissionVenue([gaFloor])).toBe(true);
    expect(isGeneralAdmissionVenue([numberedFloor])).toBe(false);
    expect(isGeneralAdmissionVenue([gaFloor, numberedFloor])).toBe(false);

    expect(formatTicketSeatDisplay(GENERAL_ADMISSION_ROW_LABEL, "001")).toBe(
      "Entrada Livre (Ordem de Chegada)"
    );
    expect(formatTicketSeatDisplay("A", "12")).toBe("Fileira A · Assento 12");

    expect(
      formatSeatCodeList([
        { row_label: "LIVRE", seat_number: "001" },
        { row_label: "LIVRE", seat_number: "002" },
        { row_label: "LIVRE", seat_number: "003" },
      ])
    ).toBe("3 ingressos (Entrada Livre — Ordem de Chegada)");

    expect(
      formatSeatCodeList([
        { row_label: "A", seat_number: "12" },
        { row_label: "A", seat_number: "13" },
      ])
    ).toBe("A12 e A13");
  });
});
