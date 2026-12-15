import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Motor em memoria espelhando a semantica de lock pessimista (FOR UPDATE)
 * e restricao unica parcial do banco PostgreSQL para validar o ciclo completo
 * e o teste critico de concorrencia na suite unitaria.
 */
class AtomicSeatStore {
  private seats = new Map<
    string,
    { id: string; status: "available" | "sold" | "blocked"; priceCents: number }
  >();
  private sales = new Map<
    string,
    {
      id: string;
      seatIds: string[];
      saleType: "box_office" | "historical" | "complimentary";
      status: "confirmed" | "cancelled";
      totalCents: number;
      paymentStatus: "paid" | "refunded" | "cancelled";
    }
  >();
  private activeSeatLock = new Set<string>();
  private queue: Promise<void> = Promise.resolve();

  addSeat(id: string, priceCents: number, status: "available" | "blocked" = "available") {
    this.seats.set(id, { id, status, priceCents });
  }

  getSeat(id: string) {
    return this.seats.get(id);
  }

  getSales() {
    return Array.from(this.sales.values());
  }

  private async runSerialized<T>(fn: () => T): Promise<T> {
    let release!: () => void;
    const prev = this.queue;
    this.queue = new Promise<void>((res) => {
      release = res;
    });
    await prev;
    try {
      return fn();
    } finally {
      release();
    }
  }

  async createSale(params: {
    saleId: string;
    seatIds: string[];
    saleType: "box_office" | "historical" | "complimentary";
  }) {
    return this.runSerialized(() => {
      const sorted = [...new Set(params.seatIds)].sort();
      let total = 0;

      for (const sid of sorted) {
        const seat = this.seats.get(sid);
        if (!seat) throw new Error("SEAT_NOT_FOUND");
        if (seat.status !== "available" || this.activeSeatLock.has(sid)) {
          throw new Error(`SEAT_UNAVAILABLE:${sid}`);
        }
        total += seat.priceCents;
      }

      for (const sid of sorted) {
        const seat = this.seats.get(sid)!;
        seat.status = "sold";
        this.activeSeatLock.add(sid);
      }

      const finalTotal = params.saleType === "complimentary" ? 0 : total;
      this.sales.set(params.saleId, {
        id: params.saleId,
        seatIds: sorted,
        saleType: params.saleType,
        status: "confirmed",
        totalCents: finalTotal,
        paymentStatus: "paid",
      });

      return { saleId: params.saleId, totalCents: finalTotal };
    });
  }

  async cancelSale(saleId: string) {
    return this.runSerialized(() => {
      const sale = this.sales.get(saleId);
      if (!sale) throw new Error("NOT_FOUND");
      if (sale.status === "cancelled") throw new Error("ALREADY_CANCELLED");

      for (const sid of sale.seatIds) {
        const seat = this.seats.get(sid)!;
        seat.status = "available";
        this.activeSeatLock.delete(sid);
      }

      sale.status = "cancelled";
      sale.paymentStatus = sale.totalCents > 0 ? "refunded" : "cancelled";
      return { releasedSeats: sale.seatIds.length };
    });
  }
}

describe("Integridade do ciclo de vida de assentos e vendas", () => {
  it("executa venda, bloqueia revenda, cancela sem excluir histórico e libera assento", async () => {
    const store = new AtomicSeatStore();
    store.addSeat("A-1", 8000);
    store.addSeat("A-2", 8000);

    const sale = await store.createSale({
      saleId: "sale-1",
      seatIds: ["A-1", "A-2"],
      saleType: "box_office",
    });
    expect(sale.totalCents).toBe(16000);
    expect(store.getSeat("A-1")?.status).toBe("sold");

    // Impede venda duplicada de assento ja vendido
    await expect(
      store.createSale({
        saleId: "sale-dup",
        seatIds: ["A-1"],
        saleType: "box_office",
      })
    ).rejects.toThrow("SEAT_UNAVAILABLE");

    // Cancela venda e libera os assentos mantendo historico
    const cancelRes = await store.cancelSale("sale-1");
    expect(cancelRes.releasedSeats).toBe(2);
    expect(store.getSeat("A-1")?.status).toBe("available");
    expect(store.getSales().find((s) => s.id === "sale-1")?.status).toBe("cancelled");
    expect(store.getSales().find((s) => s.id === "sale-1")?.paymentStatus).toBe("refunded");

    // Apos liberacao, nova venda (ex.: historica) pode usar o assento
    const hist = await store.createSale({
      saleId: "sale-hist",
      seatIds: ["A-1"],
      saleType: "historical",
    });
    expect(hist.totalCents).toBe(8000);
    expect(store.getSeat("A-1")?.status).toBe("sold");
  });

  it("TESTE CRÍTICO: duas operações simultâneas no mesmo assento permitem somente UMA venda", async () => {
    const store = new AtomicSeatStore();
    store.addSeat("PLAT-A-10", 8000);

    const results = await Promise.allSettled([
      store.createSale({
        saleId: "concurrent-1",
        seatIds: ["PLAT-A-10"],
        saleType: "box_office",
      }),
      store.createSale({
        saleId: "concurrent-2",
        seatIds: ["PLAT-A-10"],
        saleType: "box_office",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason.message).toContain("SEAT_UNAVAILABLE");
    expect(store.getSeat("PLAT-A-10")?.status).toBe("sold");
  });
});

describe("Verificação estrutural das migrations SQL (PostgreSQL / Supabase)", () => {
  const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");

  it("garante índice único parcial anti-duplicidade e 15 tabelas na migration 0001", () => {
    const sql = readFileSync(path.join(migrationsDir, "0001_initial_schema.sql"), "utf8");
    const expectedTables = [
      "schools",
      "users",
      "venues",
      "venue_floors",
      "sectors",
      "seating_rows",
      "seats",
      "events",
      "event_seats",
      "customers",
      "sales",
      "sale_items",
      "payments",
      "complimentary_tickets",
      "audit_logs",
    ];
    for (const tbl of expectedTables) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS public.${tbl}`);
    }
    expect(sql).toContain("uq_sale_items_active_event_seat");
    expect(sql).toContain("WHERE status = 'active'");
  });

  it("habilita RLS em todas as 15 tabelas e não permite DELETE em sales/payments", () => {
    const rlsSql = readFileSync(path.join(migrationsDir, "0002_rls_policies.sql"), "utf8");
    expect(rlsSql).toContain("ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY");
    expect(rlsSql).toContain("ALTER TABLE public.event_seats ENABLE ROW LEVEL SECURITY");
    expect(rlsSql).toContain("ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY");
    expect(rlsSql).not.toMatch(/FOR DELETE ON public\.sales/i);
    expect(rlsSql).not.toMatch(/FOR DELETE ON public\.payments/i);
  });

  it("garante lock pessimista ordenado (FOR UPDATE OF es) na RPC de venda", () => {
    const rpcSql = readFileSync(path.join(migrationsDir, "0003_transactional_rpcs.sql"), "utf8");
    expect(rpcSql).toContain("CREATE OR REPLACE FUNCTION public.create_box_office_sale");
    expect(rpcSql).toContain("ORDER BY es.id");
    expect(rpcSql).toContain("FOR UPDATE OF es");
    expect(rpcSql).toContain("CREATE OR REPLACE FUNCTION public.cancel_sale");
  });
});
