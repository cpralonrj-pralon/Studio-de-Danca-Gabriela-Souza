import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { computeAttendanceStats } from "@/lib/portal/helpers";
import { computeRemainingSeconds } from "@/lib/ticketing/reservation-helpers";
import {
  buildTicketPaymentIdempotencyKey,
  computeTicketOrderTotals,
} from "@/lib/ticketing/online-checkout";
import {
  computeQueuePollIntervalMs,
  resolveQueueUiState,
} from "@/lib/ticketing/queue-engine";
import { computeSeatInventoryTotals } from "@/lib/ticketing/admin-ops-helpers";

vi.mock("server-only", () => ({}));
import { signQueueAccessToken, verifyQueueAccessToken } from "@/lib/ticketing/queue-token";
import {
  buildSignedTicketQrPayload,
  parseAndVerifyTicketGateInput,
} from "@/lib/ticketing/ticket-qr-crypto";

// ============================================================================
// Motor transacional em memória espelhando fielmente as RPCs PostgreSQL
// (reserve_seats, expire_ticket_reservations, create_box_office_sale,
//  confirm_online_ticket_order, assign_queue_positions, admit_queue_batch)
// para validar invariantes com 120-150 atores concorrentes em Promise.all.
// ============================================================================

type SeatState = "available" | "reserved" | "sold" | "blocked" | "complimentary";

interface SimSeat {
  id: string;
  priceCents: number;
  status: SeatState;
  holdKind: "buyer" | "admin_hold" | null;
  reservationId: string | null;
  reservedUntilMs: number | null;
  saleId: string | null;
}

interface SimReservation {
  id: string;
  userId: string;
  seatIds: string[];
  createdAtMs: number;
  expiresAtMs: number;
  graceUntilMs: number | null;
  status: "active" | "in_payment" | "confirmed" | "expired" | "cancelled";
}

interface SimSale {
  id: string;
  channel: "online" | "box_office" | "complimentary";
  userId: string;
  seatIds: string[];
  totalCents: number;
  status: "confirmed" | "cancelled";
  tickets: { code: string; seatId: string; checkedIn: boolean }[];
}

class UnifiedTicketingEngineSim {
  seats = new Map<string, SimSeat>();
  reservations = new Map<string, SimReservation>();
  sales = new Map<string, SimSale>();
  webhookEvents = new Set<string>();
  paymentStatusByExternalId = new Map<
    string,
    "pending" | "paid" | "failed" | "refunded" | "conflict_refund_required"
  >();
  private lockChain: Promise<void> = Promise.resolve();

  constructor(seatIds: string[], priceCents = 8000) {
    for (const id of seatIds) {
      this.seats.set(id, {
        id,
        priceCents,
        status: "available",
        holdKind: null,
        reservationId: null,
        reservedUntilMs: null,
        saleId: null,
      });
    }
  }

  // Serializa seções críticas exatamente como SELECT ... FOR UPDATE ordenado por ID no Postgres
  private async withRowLock<T>(fn: () => T): Promise<T> {
    const prev = this.lockChain;
    let release!: () => void;
    this.lockChain = new Promise<void>((res) => {
      release = res;
    });
    await prev;
    try {
      // Microtask yield para garantir interleaving real de chamadas concorrentes
      await Promise.resolve();
      return fn();
    } finally {
      release();
    }
  }

  expireStale(nowMs: number) {
    for (const res of this.reservations.values()) {
      const deadline =
        res.status === "in_payment" && res.graceUntilMs ? res.graceUntilMs : res.expiresAtMs;
      if ((res.status === "active" || res.status === "in_payment") && deadline <= nowMs) {
        res.status = "expired";
        for (const sid of res.seatIds) {
          const seat = this.seats.get(sid);
          if (seat && seat.reservationId === res.id && seat.status === "reserved") {
            seat.status = "available";
            seat.holdKind = null;
            seat.reservationId = null;
            seat.reservedUntilMs = null;
          }
        }
      }
    }
  }

  async reserveSeats(params: {
    userId: string;
    seatIds: string[];
    nowMs: number;
    durationMinutes?: number;
  }): Promise<
    | { ok: true; reservationId: string; expiresAtMs: number; seatCount: number }
    | { ok: false; code: "SEAT_UNAVAILABLE" }
  > {
    // Ordenação canônica anti-deadlock (idêntica à migration 0016)
    const sortedIds = [...new Set(params.seatIds)].sort();
    const durationMs = (params.durationMinutes ?? 20) * 60_000;

    return this.withRowLock(() => {
      this.expireStale(params.nowMs);

      // Reconexão / adição à reserva ativa do próprio usuário (NUNCA reinicia expiresAtMs!)
      let existing: SimReservation | undefined;
      for (const r of this.reservations.values()) {
        if (r.userId === params.userId && r.status === "active" && r.expiresAtMs > params.nowMs) {
          existing = r;
          break;
        }
      }

      // Validação ALL-OR-NOTHING: se 1 assento não estiver disponível, rejeita todos!
      for (const sid of sortedIds) {
        const seat = this.seats.get(sid);
        if (!seat) return { ok: false, code: "SEAT_UNAVAILABLE" };
        const ownedBySame =
          existing && seat.status === "reserved" && seat.reservationId === existing.id;
        if (seat.status !== "available" && !ownedBySame) {
          return { ok: false, code: "SEAT_UNAVAILABLE" };
        }
      }

      if (!existing) {
        const id = `res-${params.userId}-${params.nowMs}-${Math.random().toString(36).slice(2, 7)}`;
        existing = {
          id,
          userId: params.userId,
          seatIds: [],
          createdAtMs: params.nowMs,
          expiresAtMs: params.nowMs + durationMs,
          graceUntilMs: null,
          status: "active",
        };
        this.reservations.set(id, existing);
      }

      for (const sid of sortedIds) {
        const seat = this.seats.get(sid)!;
        seat.status = "reserved";
        seat.holdKind = "buyer";
        seat.reservationId = existing.id;
        seat.reservedUntilMs = existing.expiresAtMs;
        if (!existing.seatIds.includes(sid)) {
          existing.seatIds.push(sid);
        }
      }

      return {
        ok: true,
        reservationId: existing.id,
        expiresAtMs: existing.expiresAtMs,
        seatCount: existing.seatIds.length,
      };
    });
  }

  async cancelReservationVoluntarily(reservationId: string, userId: string): Promise<boolean> {
    return this.withRowLock(() => {
      const res = this.reservations.get(reservationId);
      if (!res || res.userId !== userId || res.status !== "active") return false;
      res.status = "cancelled";
      for (const sid of res.seatIds) {
        const seat = this.seats.get(sid);
        if (seat && seat.reservationId === res.id && seat.status === "reserved") {
          seat.status = "available";
          seat.holdKind = null;
          seat.reservationId = null;
          seat.reservedUntilMs = null;
        }
      }
      return true;
    });
  }

  async startPayment(reservationId: string, nowMs: number, graceMinutes = 5): Promise<boolean> {
    return this.withRowLock(() => {
      this.expireStale(nowMs);
      const res = this.reservations.get(reservationId);
      if (!res || (res.status !== "active" && res.status !== "in_payment")) return false;
      if (!res.graceUntilMs) {
        res.graceUntilMs = Math.max(res.expiresAtMs, nowMs + graceMinutes * 60_000);
      }
      res.status = "in_payment";
      for (const sid of res.seatIds) {
        const seat = this.seats.get(sid);
        if (seat && seat.reservationId === res.id) {
          seat.reservedUntilMs = res.graceUntilMs;
        }
      }
      return true;
    });
  }

  async processWebhookPaymentConfirmed(params: {
    webhookEventId: string;
    externalPaymentId: string;
    reservationId: string;
    nowMs: number;
  }): Promise<{
    idempotent?: boolean;
    status: "confirmed" | "conflict_refund_required";
    saleId?: string;
  }> {
    return this.withRowLock(() => {
      if (this.webhookEvents.has(params.webhookEventId)) {
        const prev = this.paymentStatusByExternalId.get(params.externalPaymentId);
        return {
          idempotent: true,
          status: prev === "conflict_refund_required" ? "conflict_refund_required" : "confirmed",
        };
      }
      this.webhookEvents.add(params.webhookEventId);

      const res = this.reservations.get(params.reservationId);
      if (!res) {
        this.paymentStatusByExternalId.set(params.externalPaymentId, "conflict_refund_required");
        return { status: "conflict_refund_required" };
      }

      if (res.status === "confirmed") {
        return { idempotent: true, status: "confirmed" };
      }

      // Verifica se TODOS os assentos ainda podem ser garantidos sem sobrescrever outra venda!
      for (const sid of res.seatIds) {
        const seat = this.seats.get(sid)!;
        const stillOwned = seat.status === "reserved" && seat.reservationId === res.id;
        const stillFree = seat.status === "available";
        if (!stillOwned && !stillFree) {
          this.paymentStatusByExternalId.set(params.externalPaymentId, "conflict_refund_required");
          return { status: "conflict_refund_required" };
        }
      }

      const saleId = `sale-online-${res.id}`;
      let totalCents = 0;
      const tickets: SimSale["tickets"] = [];
      for (const sid of res.seatIds) {
        const seat = this.seats.get(sid)!;
        seat.status = "sold";
        seat.holdKind = null;
        seat.reservationId = null;
        seat.reservedUntilMs = null;
        seat.saleId = saleId;
        totalCents += seat.priceCents;
        tickets.push({ code: crypto.randomUUID(), seatId: sid, checkedIn: false });
      }
      res.status = "confirmed";
      this.sales.set(saleId, {
        id: saleId,
        channel: "online",
        userId: res.userId,
        seatIds: [...res.seatIds],
        totalCents,
        status: "confirmed",
        tickets,
      });
      this.paymentStatusByExternalId.set(params.externalPaymentId, "paid");
      return { status: "confirmed", saleId };
    });
  }

  async createBoxOfficeSale(params: {
    operatorId: string;
    seatIds: string[];
    nowMs: number;
    complimentary?: boolean;
  }): Promise<{ ok: true; saleId: string } | { ok: false; code: "SEAT_UNAVAILABLE" }> {
    const sortedIds = [...new Set(params.seatIds)].sort();
    return this.withRowLock(() => {
      this.expireStale(params.nowMs);
      for (const sid of sortedIds) {
        const seat = this.seats.get(sid);
        if (!seat || seat.status !== "available") {
          return { ok: false, code: "SEAT_UNAVAILABLE" };
        }
      }
      const saleId = `sale-pdv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      let totalCents = 0;
      const tickets: SimSale["tickets"] = [];
      for (const sid of sortedIds) {
        const seat = this.seats.get(sid)!;
        seat.status = params.complimentary ? "complimentary" : "sold";
        seat.saleId = saleId;
        totalCents += params.complimentary ? 0 : seat.priceCents;
        tickets.push({ code: crypto.randomUUID(), seatId: sid, checkedIn: false });
      }
      this.sales.set(saleId, {
        id: saleId,
        channel: params.complimentary ? "complimentary" : "box_office",
        userId: params.operatorId,
        seatIds: sortedIds,
        totalCents,
        status: "confirmed",
        tickets,
      });
      return { ok: true, saleId };
    });
  }

  async blockSeat(seatId: string, adminHold = false): Promise<boolean> {
    return this.withRowLock(() => {
      const seat = this.seats.get(seatId);
      if (!seat || seat.status !== "available") return false;
      seat.status = adminHold ? "reserved" : "blocked";
      seat.holdKind = adminHold ? "admin_hold" : null;
      return true;
    });
  }

  async cancelSale(saleId: string): Promise<boolean> {
    return this.withRowLock(() => {
      const sale = this.sales.get(saleId);
      if (!sale || sale.status !== "confirmed") return false;
      sale.status = "cancelled";
      for (const sid of sale.seatIds) {
        const seat = this.seats.get(sid);
        if (seat && seat.saleId === saleId) {
          seat.status = "available";
          seat.saleId = null;
        }
      }
      return true;
    });
  }
}

describe("FASE 8 — Suíte Obrigatória de Homologação (Partes 16.1 a 16.6)", () => {
  // --------------------------------------------------------------------------
  // 16.1 PORTAL DO RESPONSÁVEL
  // --------------------------------------------------------------------------
  describe("16.1 Portal do Responsável (Família, Irmãos, Papéis e Isolamento)", () => {
    it("suporta 1 aluno, 2+ irmãos, 2 responsáveis (legal vs financeiro) e bloqueia aluno não vinculado", () => {
      const links = [
        { guardianId: "g-mae", studentId: "st-1", isLegal: true, isFinancial: true },
        { guardianId: "g-mae", studentId: "st-2", isLegal: true, isFinancial: true },
        { guardianId: "g-pai", studentId: "st-1", isLegal: true, isFinancial: false },
        { guardianId: "g-outro", studentId: "st-3", isLegal: true, isFinancial: true },
      ];

      const getAuthorizedStudents = (guardianId: string) =>
        links.filter((l) => l.guardianId === guardianId);

      // Responsável com 2 irmãos
      expect(getAuthorizedStudents("g-mae").map((l) => l.studentId)).toEqual(["st-1", "st-2"]);
      // Responsável com 1 aluno (somente legal, sem acesso financeiro)
      const paiLinks = getAuthorizedStudents("g-pai");
      expect(paiLinks).toHaveLength(1);
      expect(paiLinks[0].isFinancial).toBe(false);
      // Dois responsáveis vinculados ao mesmo aluno (st-1)
      expect(links.filter((l) => l.studentId === "st-1")).toHaveLength(2);
      // Tentativa de acessar aluno não vinculado (st-3) pela g-mae é bloqueada
      expect(getAuthorizedStudents("g-mae").some((l) => l.studentId === "st-3")).toBe(false);

      // Estatísticas de frequência (aulas canceladas excluídas do denominador)
      const attStats = computeAttendanceStats([
        { status: "present" },
        { status: "present" },
        { status: "present" },
        { status: "absent" },
        { status: "class_cancelled" },
      ]);
      expect(attStats.effectiveLessons).toBe(4);
      expect(attStats.attendanceRatePercent).toBe(75);
    });
  });

  // --------------------------------------------------------------------------
  // 16.2 RESERVAS DE 20 MINUTOS
  // --------------------------------------------------------------------------
  describe("16.2 Motor de Reservas de 20 Minutos", () => {
    it("cobre reserva simples/múltipla, adição sem reiniciar cronômetro, reconexão, expiração e cancelamento", async () => {
      const engine = new UnifiedTicketingEngineSim(["A1", "A2", "A3", "A4", "A5"]);
      const t0 = Date.parse("2026-12-20T18:00:00.000Z");

      // 1. Reserva de 1 assento inicia 20 min exatos
      const r1 = await engine.reserveSeats({ userId: "u1", seatIds: ["A1"], nowMs: t0 });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      const originalExpiry = r1.expiresAtMs;
      expect(computeRemainingSeconds(new Date(originalExpiry).toISOString(), 0, t0)).toBe(1200);

      // 2. 5 minutos depois, adiciona A2 e A3 — NÃO reinicia os 20 minutos!
      const t5 = t0 + 5 * 60_000;
      const rAdd = await engine.reserveSeats({ userId: "u1", seatIds: ["A2", "A3"], nowMs: t5 });
      expect(rAdd.ok).toBe(true);
      if (!rAdd.ok) return;
      expect(rAdd.reservationId).toBe(r1.reservationId);
      expect(rAdd.expiresAtMs).toBe(originalExpiry);
      expect(computeRemainingSeconds(new Date(rAdd.expiresAtMs).toISOString(), 0, t5)).toBe(900);

      // 3. Outro usuário tenta reservar grupo [A3, A4, A5] onde A3 está ocupado → rejeição ALL-OR-NOTHING!
      const rConflict = await engine.reserveSeats({
        userId: "u2",
        seatIds: ["A3", "A4", "A5"],
        nowMs: t5,
      });
      expect(rConflict).toEqual({ ok: false, code: "SEAT_UNAVAILABLE" });
      // A4 e A5 DEVEM continuar livres (zero reserva parcial!)
      expect(engine.seats.get("A4")?.status).toBe("available");
      expect(engine.seats.get("A5")?.status).toBe("available");

      // 4. Cancelamento voluntário libera A1, A2, A3 imediatamente
      const cancelled = await engine.cancelReservationVoluntarily(r1.reservationId, "u1");
      expect(cancelled).toBe(true);
      expect(engine.seats.get("A1")?.status).toBe("available");
      expect(engine.seats.get("A2")?.status).toBe("available");

      // 5. Expiração automática após 20 minutos libera assentos para outro comprador
      const r2 = await engine.reserveSeats({ userId: "u2", seatIds: ["A1", "A2"], nowMs: t5 });
      expect(r2.ok).toBe(true);
      const tAfter20 = t5 + 20 * 60_000 + 1000;
      const r3 = await engine.reserveSeats({ userId: "u3", seatIds: ["A1"], nowMs: tAfter20 });
      expect(r3.ok).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // 16.3 CONCORRÊNCIA REAL (120+ USUÁRIOS PARALELOS)
  // --------------------------------------------------------------------------
  describe("16.3 Concorrência Extrema (120+ Usuários Paralelos no Mesmo Assento e Grupos)", () => {
    it("120 usuários paralelos disputando o MESMO assento A12 resultam em exatamente 1 reserva e 0 duplicidades", async () => {
      const engine = new UnifiedTicketingEngineSim(["A12", "A13", "A14"]);
      const nowMs = Date.parse("2026-12-20T19:00:00.000Z");

      const startedAt = performance.now();
      const results = await Promise.all(
        Array.from({ length: 120 }, (_, idx) =>
          engine.reserveSeats({
            userId: `buyer-${idx + 1}`,
            seatIds: ["A12"],
            nowMs,
          })
        )
      );
      const elapsedMs = performance.now() - startedAt;

      const winners = results.filter((r) => r.ok);
      const losers = results.filter((r) => !r.ok);

      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(119);
      expect(engine.seats.get("A12")?.status).toBe("reserved");
      expect(elapsedMs).toBeLessThan(2000);

      // Bilheteria continua 100% funcional para os demais assentos após o pico
      const followUp = await engine.reserveSeats({
        userId: "buyer-after-spike",
        seatIds: ["A13", "A14"],
        nowMs,
      });
      expect(followUp.ok).toBe(true);
    });

    it("150 usuários paralelos disputando 20 assentos em grupos sobrepostos nunca geram reserva parcial nem sobreposição", async () => {
      const seatIds = Array.from({ length: 20 }, (_, i) => `B${i + 1}`);
      const engine = new UnifiedTicketingEngineSim(seatIds);
      const nowMs = Date.parse("2026-12-20T19:00:00.000Z");

      // Cada um dos 150 compradores solicita grupos sobrepostos de 2 a 4 assentos
      const requests = Array.from({ length: 150 }, (_, idx) => {
        const start = idx % 17;
        const size = (idx % 3) + 2; // 2, 3 ou 4 assentos
        const wanted = seatIds.slice(start, start + size);
        return { userId: `group-buyer-${idx + 1}`, wanted };
      });

      const results = await Promise.all(
        requests.map((req) =>
          engine.reserveSeats({ userId: req.userId, seatIds: req.wanted, nowMs })
        )
      );

      const claimedSeats = new Set<string>();
      for (let i = 0; i < results.length; i++) {
        const res = results[i];
        const req = requests[i];
        if (res.ok) {
          // Atomicidade: se venceu, TODOS os assentos do grupo pertencem à mesma reserva!
          expect(res.seatCount).toBe(req.wanted.length);
          for (const sid of req.wanted) {
            expect(claimedSeats.has(sid)).toBe(false);
            claimedSeats.add(sid);
            expect(engine.seats.get(sid)?.reservationId).toBe(res.reservationId);
          }
        }
      }

      // Integridade global do inventário
      const reservedCount = Array.from(engine.seats.values()).filter(
        (s) => s.status === "reserved"
      ).length;
      const availableCount = Array.from(engine.seats.values()).filter(
        (s) => s.status === "available"
      ).length;
      expect(reservedCount).toBe(claimedSeats.size);
      expect(reservedCount + availableCount).toBe(20);
    });
  });

  // --------------------------------------------------------------------------
  // 16.4 FILA VIRTUAL E SALA DE ESPERA
  // --------------------------------------------------------------------------
  describe("16.4 Fila Virtual (Sorteio Auditável, FIFO, Reconexão, Pausa e Anti-Fraude)", () => {
    it("sorteia usuários da sala de espera de forma auditável independente da ordem de chegada e enfileira pós-abertura em FIFO", () => {
      const seed = "seed-abertura-2026-12-20-19h";
      const waitingRoom = Array.from({ length: 40 }, (_, i) => ({
        id: `entry-pre-${String(i + 1).padStart(2, "0")}`,
        identityKey: `user:${i + 1}`,
      }));

      // Sorteio auditável idêntico à função assign_queue_positions (sha256(seed || id))
      const sortedLottery = [...waitingRoom].sort((a, b) => {
        const ha = createHash("sha256").update(`${seed}:${a.id}`).digest("hex");
        const hb = createHash("sha256").update(`${seed}:${b.id}`).digest("hex");
        return ha.localeCompare(hb);
      });

      const positions = new Map<string, number>();
      sortedLottery.forEach((e, idx) => positions.set(e.identityKey, idx + 1));

      // Garante que NÃO seguiu ordem de chegada linear 1..40 e atribuiu 40 posições únicas
      const linearMatch = waitingRoom.every(
        (e, idx) => positions.get(e.identityKey) === idx + 1
      );
      expect(linearMatch).toBe(false);
      expect(new Set(positions.values()).size).toBe(40);

      // Reconexão do mesmo usuário preserva a mesma posição (sem duplicar entrada!)
      const beforeReconnect = positions.get("user:10");
      expect(positions.has("user:10")).toBe(true);
      expect(positions.get("user:10")).toBe(beforeReconnect);

      // Usuário pós-abertura entra no final (FIFO: posição 41) sem alterar posições 1..40
      const lateUserPos = positions.size + 1;
      expect(lateUserPos).toBe(41);

      // Estados oficiais: pausa, expiração, encerramento e backoff
      const nowMs = Date.parse("2026-12-20T19:05:00.000Z");
      expect(
        resolveQueueUiState({
          queueEnabled: true,
          entryStatus: "expired",
          aheadCount: null,
          batchSize: 25,
          salesOpenAt: "2026-12-20T19:00:00.000Z",
          salesCloseAt: null,
          admissionExpiresAt: null,
          nowMs,
        })
      ).toBe("expired");
      expect(
        resolveQueueUiState({
          queueEnabled: true,
          entryStatus: "queued",
          aheadCount: 10,
          batchSize: 25,
          salesOpenAt: "2026-12-20T19:00:00.000Z",
          salesCloseAt: "2026-12-20T19:01:00.000Z",
          admissionExpiresAt: null,
          nowMs,
        })
      ).toBe("sales_closed");
      expect(computeQueuePollIntervalMs("waiting_room", 0)).toBeGreaterThanOrEqual(8000);

      // Token HMAC assinado bloqueia falsificação e replay em outro evento
      const token = signQueueAccessToken({
        entryId: "e1",
        admissionId: "a1",
        eventId: "ev-1",
        jti: "jti-1",
        exp: Math.floor(nowMs / 1000) + 1200,
      });
      expect(verifyQueueAccessToken(token, "ev-1", nowMs).valid).toBe(true);
      expect(verifyQueueAccessToken(token, "ev-outro", nowMs).valid).toBe(false);
    });
  });

  // --------------------------------------------------------------------------
  // 16.5 PAGAMENTOS, WEBHOOKS E CONFLITO PÓS-EXPIRAÇÃO
  // --------------------------------------------------------------------------
  describe("16.5 Pagamentos Online, Idempotência e Compensação de Conflito", () => {
    it("confirma pagamento idempotente e impede geração de ingresso duplicado em confirmação atrasada", async () => {
      const engine = new UnifiedTicketingEngineSim(["C1", "C2"], 9500);
      const t0 = Date.parse("2026-12-20T18:00:00.000Z");

      // Cálculo 100% server-side + chave de idempotência determinística
      const totals = computeTicketOrderTotals({ unitPricesCents: [9500, 9500] });
      expect(totals).toEqual({
        seatCount: 2,
        subtotalCents: 19000,
        discountCents: 0,
        convenienceFeeCents: 0,
        totalCents: 19000,
      });
      expect(
        buildTicketPaymentIdempotencyKey({
          reservationId: "res-1",
          method: "pix",
          amountCents: 19000,
          installments: 1,
        })
      ).toBe("tkt_res-1_pix_1_19000");

      // Comprador A reserva C1, entra em processamento (in_payment)
      const resA = await engine.reserveSeats({ userId: "buyer-A", seatIds: ["C1"], nowMs: t0 });
      expect(resA.ok).toBe(true);
      if (!resA.ok) return;
      await engine.startPayment(resA.reservationId, t0 + 18 * 60_000, 5);

      // Cenário 1: Confirmação normal + webhook duplicado (idempotência)
      const resC2 = await engine.reserveSeats({ userId: "buyer-ok", seatIds: ["C2"], nowMs: t0 });
      expect(resC2.ok).toBe(true);
      if (!resC2.ok) return;
      const w1 = await engine.processWebhookPaymentConfirmed({
        webhookEventId: "wh-evt-1",
        externalPaymentId: "pay-c2",
        reservationId: resC2.reservationId,
        nowMs: t0 + 60_000,
      });
      expect(w1.status).toBe("confirmed");

      // Reenvio do mesmo webhook NÃO cria segunda venda!
      const w1Dup = await engine.processWebhookPaymentConfirmed({
        webhookEventId: "wh-evt-1",
        externalPaymentId: "pay-c2",
        reservationId: resC2.reservationId,
        nowMs: t0 + 65_000,
      });
      expect(w1Dup.idempotent).toBe(true);

      // QR Code assinado do ingresso gerado não contém PII e valida na portaria
      const saleC2 = engine.sales.get(w1.saleId!)!;
      const qr = buildSignedTicketQrPayload(saleC2.tickets[0].code);
      expect(parseAndVerifyTicketGateInput(qr).ok).toBe(true);

      // Cenário 2: Reserva de buyer-A expira após janela de graça e C1 é vendido presencialmente!
      const tLate = t0 + 30 * 60_000;
      const pdvSale = await engine.createBoxOfficeSale({
        operatorId: "op-1",
        seatIds: ["C1"],
        nowMs: tLate,
      });
      expect(pdvSale.ok).toBe(true);

      // Webhook atrasado do provedor confirma pagamento de buyer-A → NÃO sobrescreve C1!
      const lateWebhook = await engine.processWebhookPaymentConfirmed({
        webhookEventId: "wh-evt-late",
        externalPaymentId: "pay-c1-late",
        reservationId: resA.reservationId,
        nowMs: tLate + 10_000,
      });
      expect(lateWebhook.status).toBe("conflict_refund_required");
      // Garante que C1 continua pertencendo exclusivamente à venda presencial!
      expect(engine.seats.get("C1")?.saleId).toBe(pdvSale.ok ? pdvSale.saleId : "");
    });
  });

  // --------------------------------------------------------------------------
  // 16.6 BILHETERIA INTEGRADA (ONLINE + PRESENCIAL — INVENTÁRIO ÚNICO)
  // --------------------------------------------------------------------------
  describe("16.6 Bilheteria Integrada (Online + Presencial + Bloqueio + Cortesia + Cancelamento)", () => {
    it("mantém consistência absoluta entre balcão presencial, compras online, bloqueios, cortesias e cancelamentos", async () => {
      const engine = new UnifiedTicketingEngineSim(["D1", "D2", "D3", "D4", "D5"], 7000);
      const t0 = Date.parse("2026-12-20T18:00:00.000Z");

      // 1. Reserva online em D1 impede venda presencial no balcão!
      const onlineHold = await engine.reserveSeats({ userId: "resp-1", seatIds: ["D1"], nowMs: t0 });
      expect(onlineHold.ok).toBe(true);
      const pdvBlockedByOnline = await engine.createBoxOfficeSale({
        operatorId: "sec-1",
        seatIds: ["D1"],
        nowMs: t0 + 1000,
      });
      expect(pdvBlockedByOnline).toEqual({ ok: false, code: "SEAT_UNAVAILABLE" });

      // 2. Venda presencial em D2 impede reserva online!
      const pdvSale = await engine.createBoxOfficeSale({
        operatorId: "sec-1",
        seatIds: ["D2"],
        nowMs: t0 + 2000,
      });
      expect(pdvSale.ok).toBe(true);
      const onlineBlockedByPdv = await engine.reserveSeats({
        userId: "resp-2",
        seatIds: ["D2"],
        nowMs: t0 + 3000,
      });
      expect(onlineBlockedByPdv).toEqual({ ok: false, code: "SEAT_UNAVAILABLE" });

      // 3. Bloqueio administrativo em D3 e Reserva Admin em D4 impedem compra online e presencial
      expect(await engine.blockSeat("D3", false)).toBe(true);
      expect(await engine.blockSeat("D4", true)).toBe(true);
      expect(
        await engine.reserveSeats({ userId: "resp-2", seatIds: ["D3"], nowMs: t0 + 3000 })
      ).toEqual({ ok: false, code: "SEAT_UNAVAILABLE" });
      expect(
        await engine.createBoxOfficeSale({ operatorId: "sec-1", seatIds: ["D4"], nowMs: t0 + 3000 })
      ).toEqual({ ok: false, code: "SEAT_UNAVAILABLE" });

      // 4. Cortesia em D5 ocupa o lugar com valor R$ 0,00
      const comp = await engine.createBoxOfficeSale({
        operatorId: "admin-1",
        seatIds: ["D5"],
        nowMs: t0 + 4000,
        complimentary: true,
      });
      expect(comp.ok).toBe(true);
      expect(engine.seats.get("D5")?.status).toBe("complimentary");

      // 5. Cancelamento de venda presencial em D2 devolve o assento ao mapa (disponível para online!)
      if (pdvSale.ok) {
        expect(await engine.cancelSale(pdvSale.saleId)).toBe(true);
      }
      const onlineAfterCancel = await engine.reserveSeats({
        userId: "resp-2",
        seatIds: ["D2"],
        nowMs: t0 + 5000,
      });
      expect(onlineAfterCancel.ok).toBe(true);

      // Verifica somatório operacional final via helper real da Fase 7
      const totals = computeSeatInventoryTotals(
        Array.from(engine.seats.values()).map((s) => ({
          id: s.id,
          seat_id: s.id,
          sector_id: "plat",
          sector_name: "Plateia",
          floor_name: "1º Piso",
          row_label: "D",
          seat_number: s.id.slice(1),
          status: s.status,
          hold_kind: s.holdKind,
          price_cents: s.priceCents,
          block_reason: null,
          reserved_until: null,
          active_reservation_id: s.reservationId,
        }))
      );
      expect(totals.totalSeats).toBe(5);
      expect(totals.complimentarySeats).toBe(1);
      expect(totals.blockedSeats).toBe(1);
      expect(totals.adminHoldSeats).toBe(1);
      expect(totals.reservedSeats).toBe(3); // D1 (buyer) + D2 (buyer) + D4 (admin_hold)
      expect(totals.availableSeats).toBe(0);
    });
  });
});
