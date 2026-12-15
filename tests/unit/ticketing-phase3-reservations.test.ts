import { describe, expect, it } from "vitest";
import {
  computeRemainingSeconds,
  computeServerClockOffsetMs,
  formatCountdownMMSS,
  formatSeatCodeList,
  mapReservationRpcError,
  releaseReservationSchema,
  removeReservedSeatSchema,
  reserveSeatsInputSchema,
  SEAT_CONFLICT_USER_MESSAGE,
} from "@/lib/ticketing/reservation-helpers";

const EVENT_ID = "ee1b22c6-baa8-44e0-b924-7d359f0940ea";
const SEAT_1 = "11111111-1111-4111-8111-111111111111";
const SEAT_2 = "22222222-2222-4222-8222-222222222222";
const RES_ID = "33333333-3333-4333-8333-333333333333";

describe("Fase 3 — Motor de Reservas de 20 Minutos (Cronômetro Server-Side e Concorrência)", () => {
  it("mantém o cronômetro de 20 minutos sincronizado com o relógio do servidor mesmo se o relógio local do PC estiver atrasado", () => {
    const serverNowIso = "2026-12-20T18:00:00.000Z";
    const expiresAtIso = "2026-12-20T18:20:00.000Z";

    // Simula computador do usuário atrasado em 1 hora tentando ganhar tempo artificialmente
    const skewedClientNowMs = Date.parse("2026-12-20T17:00:00.000Z");
    const offsetMs = computeServerClockOffsetMs(serverNowIso, skewedClientNowMs);
    expect(offsetMs).toBe(3_600_000);

    // 18 segundos depois no relógio local
    const laterClientMs = skewedClientNowMs + 18_000;
    const remaining = computeRemainingSeconds(expiresAtIso, offsetMs, laterClientMs);
    expect(remaining).toBe(1182);
    expect(formatCountdownMMSS(remaining)).toBe("19:42");

    // Após 20 minutos + 1 segundo, expira exatamente em 00:00
    const afterExpiryClientMs = skewedClientNowMs + 20 * 60_000 + 1000;
    const expiredSecs = computeRemainingSeconds(expiresAtIso, offsetMs, afterExpiryClientMs);
    expect(expiredSecs).toBe(0);
    expect(formatCountdownMMSS(expiredSecs)).toBe("00:00");
  });

  it("formata lista legível de assentos reservados para o banner do cronômetro", () => {
    expect(formatSeatCodeList([])).toBe("");
    expect(formatSeatCodeList([{ row_label: "A", seat_number: "12" }])).toBe("A12");
    expect(
      formatSeatCodeList([
        { row_label: "A", seat_number: "12" },
        { row_label: "A", seat_number: "13" },
      ])
    ).toBe("A12 e A13");
    expect(
      formatSeatCodeList([
        { row_label: "A", seat_number: "12" },
        { row_label: "A", seat_number: "13" },
        { row_label: "A", seat_number: "14" },
      ])
    ).toBe("A12, A13 e A14");
  });

  it("traduz conflito SEAT_UNAVAILABLE para a mensagem exata exigida e trata demais exceções RPC", () => {
    const conflict = mapReservationRpcError(
      "SEAT_UNAVAILABLE: Assento A-12 já está indisponível (status: reserved)."
    );
    expect(conflict.code).toBe("SEAT_UNAVAILABLE");
    expect(conflict.message).toBe(SEAT_CONFLICT_USER_MESSAGE);

    const limit = mapReservationRpcError(
      "TICKET_LIMIT_EXCEEDED: Limite máximo de 6 ingresso(s) por compra."
    );
    expect(limit.code).toBe("TICKET_LIMIT_EXCEEDED");
    expect(limit.message).toContain("6 ingresso(s)");

    const expired = mapReservationRpcError("RESERVATION_EXPIRED: O tempo expirou.");
    expect(expired.code).toBe("RESERVATION_EXPIRED");
  });

  it("valida schemas de reserva atômica, remoção de assento e cancelamento voluntário", () => {
    expect(
      reserveSeatsInputSchema.safeParse({
        event_id: EVENT_ID,
        event_seat_ids: [SEAT_1, SEAT_2],
        reservation_id: RES_ID,
      }).success
    ).toBe(true);

    // Rejeita lista vazia
    expect(
      reserveSeatsInputSchema.safeParse({
        event_id: EVENT_ID,
        event_seat_ids: [],
      }).success
    ).toBe(false);

    expect(
      removeReservedSeatSchema.safeParse({
        reservation_id: RES_ID,
        event_seat_id: SEAT_1,
      }).success
    ).toBe(true);

    expect(
      releaseReservationSchema.safeParse({
        reservation_id: RES_ID,
        reason: "user_cancelled",
      }).success
    ).toBe(true);
  });
});
