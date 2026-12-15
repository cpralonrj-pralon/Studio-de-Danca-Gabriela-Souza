import { describe, expect, it, vi } from "vitest";
import {
  computeQueuePollIntervalMs,
  configureVirtualQueueSchema,
  estimateQueueWaitMinutes,
  resolveQueueUiState,
} from "@/lib/ticketing/queue-engine";

// Mock server-only para testar assinatura HMAC-SHA256 em ambiente Vitest
vi.mock("server-only", () => ({}));
import { signQueueAccessToken, verifyQueueAccessToken } from "@/lib/ticketing/queue-token";

const EVENT_A = "ee1b22c6-baa8-44e0-b924-7d359f0940ea";
const EVENT_B = "99999999-9999-4999-8999-999999999999";

describe("Fase 4 — Fila Virtual e Sala de Espera (Anti-Fraude HMAC, Estados e Backoff)", () => {
  it("assina e valida tokens de admissão HMAC-SHA256 bloqueando adulteração, replay em outro evento e expiração", () => {
    const nowMs = Date.parse("2026-12-20T18:00:00.000Z");
    const validExp = Math.floor(nowMs / 1000) + 1500; // +25 min

    const token = signQueueAccessToken({
      entryId: "entry-1",
      admissionId: "adm-1",
      eventId: EVENT_A,
      jti: "jti-123",
      exp: validExp,
    });

    // Token válido para o mesmo evento
    const ok = verifyQueueAccessToken(token, EVENT_A, nowMs);
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.payload.admissionId).toBe("adm-1");
    }

    // Rejeita reutilização do token em outro espetáculo (anti-replay)
    const wrongEvent = verifyQueueAccessToken(token, EVENT_B, nowMs);
    expect(wrongEvent.valid).toBe(false);

    // Rejeita adulteração na assinatura/payload
    const tampered = `${token.slice(0, -3)}xxx`;
    expect(verifyQueueAccessToken(tampered, EVENT_A, nowMs).valid).toBe(false);

    // Rejeita token expirado
    const expiredCheck = verifyQueueAccessToken(token, EVENT_A, nowMs + 1600 * 1000);
    expect(expiredCheck.valid).toBe(false);
  });

  it("resolve todos os 6 estados oficiais da fila + bypass quando desativada", () => {
    const nowMs = Date.parse("2026-12-20T18:00:00.000Z");

    expect(
      resolveQueueUiState({
        queueEnabled: false,
        entryStatus: null,
        aheadCount: null,
        batchSize: 25,
        salesOpenAt: null,
        salesCloseAt: null,
        admissionExpiresAt: null,
        nowMs,
      })
    ).toBe("bypass");

    // Antes da abertura → waiting_room
    expect(
      resolveQueueUiState({
        queueEnabled: true,
        entryStatus: "waiting_room",
        aheadCount: null,
        batchSize: 25,
        salesOpenAt: "2026-12-20T18:20:00.000Z",
        salesCloseAt: null,
        admissionExpiresAt: null,
        nowMs,
      })
    ).toBe("waiting_room");

    // Na fila com 80 pessoas à frente → queued
    expect(
      resolveQueueUiState({
        queueEnabled: true,
        entryStatus: "queued",
        aheadCount: 80,
        batchSize: 25,
        salesOpenAt: "2026-12-20T17:00:00.000Z",
        salesCloseAt: null,
        admissionExpiresAt: null,
        nowMs,
      })
    ).toBe("queued");

    // Aproximando-se da vez (<= 20 à frente) → almost_your_turn
    expect(
      resolveQueueUiState({
        queueEnabled: true,
        entryStatus: "queued",
        aheadCount: 12,
        batchSize: 25,
        salesOpenAt: "2026-12-20T17:00:00.000Z",
        salesCloseAt: null,
        admissionExpiresAt: null,
        nowMs,
      })
    ).toBe("almost_your_turn");

    // Admitido dentro da validade → admitted
    expect(
      resolveQueueUiState({
        queueEnabled: true,
        entryStatus: "admitted",
        aheadCount: 0,
        batchSize: 25,
        salesOpenAt: "2026-12-20T17:00:00.000Z",
        salesCloseAt: null,
        admissionExpiresAt: "2026-12-20T18:25:00.000Z",
        nowMs,
      })
    ).toBe("admitted");

    // Admissão vencida → expired
    expect(
      resolveQueueUiState({
        queueEnabled: true,
        entryStatus: "admitted",
        aheadCount: 0,
        batchSize: 25,
        salesOpenAt: "2026-12-20T17:00:00.000Z",
        salesCloseAt: null,
        admissionExpiresAt: "2026-12-20T17:55:00.000Z",
        nowMs,
      })
    ).toBe("expired");

    // Venda encerrada após salesCloseAt → sales_closed
    expect(
      resolveQueueUiState({
        queueEnabled: true,
        entryStatus: "queued",
        aheadCount: 10,
        batchSize: 25,
        salesOpenAt: "2026-12-20T17:00:00.000Z",
        salesCloseAt: "2026-12-20T17:59:00.000Z",
        admissionExpiresAt: null,
        nowMs,
      })
    ).toBe("sales_closed");
  });

  it("calcula estimativa de espera, backoff exponencial e valida configuração da fila", () => {
    expect(estimateQueueWaitMinutes({ aheadCount: 50, batchSize: 25, avgCheckoutMinutes: 4 })).toBe(
      8
    );
    expect(estimateQueueWaitMinutes({ aheadCount: 0, batchSize: 25 })).toBe(1);

    const normalPoll = computeQueuePollIntervalMs("queued", 0);
    const backoffPoll = computeQueuePollIntervalMs("queued", 2);
    expect(backoffPoll).toBeGreaterThan(normalPoll);
    expect(computeQueuePollIntervalMs("queued", 10)).toBeLessThanOrEqual(45_000);

    expect(
      configureVirtualQueueSchema.safeParse({
        event_id: EVENT_A,
        is_enabled: true,
        waiting_room_minutes_before: 30,
        batch_size: 25,
        max_concurrent_buyers: 50,
        admission_ttl_minutes: 25,
        max_tickets_per_purchase: 6,
        require_auth: true,
      }).success
    ).toBe(true);
  });
});
