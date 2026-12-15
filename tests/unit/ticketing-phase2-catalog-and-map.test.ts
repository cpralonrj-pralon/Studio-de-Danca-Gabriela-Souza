import { describe, expect, it } from "vitest";
import {
  groupPerformancesByShow,
  ONLINE_SALE_STAGE_META,
  ONLINE_SEAT_VISUAL_META,
  resolveEffectiveSaleStage,
  resolveSeatVisualState,
  updateEventOnlineSettingsSchema,
  type OnlinePerformanceCatalogItem,
} from "@/lib/ticketing/online-catalog";

describe("Fase 2 — Bilheteria Online (Catálogo, Múltiplas Apresentações e Mapa de 8 Estados)", () => {
  it("resolve todos os 8 estados visuais acessíveis de assento corretamente", () => {
    const nowMs = Date.parse("2026-12-20T15:00:00.000Z");
    const future = "2026-12-20T15:20:00.000Z";
    const past = "2026-12-20T14:55:00.000Z";

    // 1. Disponível
    expect(resolveSeatVisualState({ status: "available", nowMs })).toBe("available");
    // 2. Selecionado pelo comprador
    expect(
      resolveSeatVisualState({ status: "available", isSelectedByMe: true, nowMs })
    ).toBe("selected_by_me");
    // 3. Reservado por outro comprador
    expect(
      resolveSeatVisualState({
        status: "reserved",
        holdKind: "online_reservation",
        reservedUntil: future,
        nowMs,
      })
    ).toBe("reserved_by_other");
    // 4. Em pagamento
    expect(
      resolveSeatVisualState({
        status: "reserved",
        holdKind: "in_payment",
        reservedUntil: future,
        nowMs,
      })
    ).toBe("in_payment");
    // 5. Vendido
    expect(resolveSeatVisualState({ status: "sold", nowMs })).toBe("sold");
    // 6. Bloqueado pela administração
    expect(resolveSeatVisualState({ status: "blocked", holdKind: "blocked", nowMs })).toBe(
      "blocked"
    );
    // 7. Cortesia
    expect(resolveSeatVisualState({ status: "sold", holdKind: "complimentary", nowMs })).toBe(
      "complimentary"
    );
    // 8. Reserva administrativa
    expect(resolveSeatVisualState({ status: "reserved", holdKind: "admin_hold", nowMs })).toBe(
      "admin_hold"
    );

    // Reserva expirada volta a aparecer como disponível
    expect(
      resolveSeatVisualState({
        status: "reserved",
        holdKind: "online_reservation",
        reservedUntil: past,
        nowMs,
      })
    ).toBe("available");

    // Somente available e selected_by_me permitem seleção
    expect(ONLINE_SEAT_VISUAL_META.available.selectable).toBe(true);
    expect(ONLINE_SEAT_VISUAL_META.selected_by_me.selectable).toBe(true);
    expect(ONLINE_SEAT_VISUAL_META.reserved_by_other.selectable).toBe(false);
    expect(ONLINE_SEAT_VISUAL_META.in_payment.selectable).toBe(false);
    expect(ONLINE_SEAT_VISUAL_META.sold.selectable).toBe(false);
    expect(ONLINE_SEAT_VISUAL_META.complimentary.selectable).toBe(false);
    expect(ONLINE_SEAT_VISUAL_META.admin_hold.selectable).toBe(false);
  });

  it("calcula automaticamente todos os 8 estágios de venda (incluindo sala de espera e esgotado)", () => {
    const nowMs = Date.parse("2026-12-15T12:00:00.000Z");

    expect(
      resolveEffectiveSaleStage({
        eventStatus: "preparing",
        configuredStage: "preparing",
        availableSeats: 532,
        capacity: 532,
        nowMs,
      })
    ).toBe("preparing");

    expect(
      resolveEffectiveSaleStage({
        eventStatus: "preparing",
        configuredStage: "announced",
        availableSeats: 532,
        capacity: 532,
        nowMs,
      })
    ).toBe("announced");

    // 2 horas antes da abertura → Aguardando abertura
    expect(
      resolveEffectiveSaleStage({
        eventStatus: "open",
        configuredStage: "open",
        availableSeats: 532,
        capacity: 532,
        salesOpenAt: "2026-12-15T14:00:00.000Z",
        nowMs,
      })
    ).toBe("awaiting_open");

    // 15 minutos antes da abertura (dentro da janela de 30 min) → Sala de espera aberta
    expect(
      resolveEffectiveSaleStage({
        eventStatus: "open",
        configuredStage: "open",
        availableSeats: 532,
        capacity: 532,
        salesOpenAt: "2026-12-15T12:15:00.000Z",
        waitingRoomMinutesBefore: 30,
        nowMs,
      })
    ).toBe("waiting_room");

    // Vendas abertas com lugares disponíveis
    expect(
      resolveEffectiveSaleStage({
        eventStatus: "open",
        configuredStage: "open",
        availableSeats: 487,
        capacity: 532,
        nowMs,
      })
    ).toBe("open");

    // Esgotado automaticamente quando availableSeats = 0
    expect(
      resolveEffectiveSaleStage({
        eventStatus: "open",
        configuredStage: "open",
        availableSeats: 0,
        capacity: 532,
        nowMs,
      })
    ).toBe("sold_out");

    // Encerrado após salesCloseAt
    expect(
      resolveEffectiveSaleStage({
        eventStatus: "open",
        configuredStage: "open",
        availableSeats: 100,
        capacity: 532,
        salesCloseAt: "2026-12-15T11:00:00.000Z",
        nowMs,
      })
    ).toBe("closed");

    // Cancelado sempre tem prioridade máxima
    expect(
      resolveEffectiveSaleStage({
        eventStatus: "cancelled",
        configuredStage: "open",
        availableSeats: 532,
        capacity: 532,
        nowMs,
      })
    ).toBe("cancelled");

    expect(ONLINE_SALE_STAGE_META.open.canSelectSeats).toBe(true);
    expect(ONLINE_SALE_STAGE_META.sold_out.canSelectSeats).toBe(false);
  });

  it("agrupa múltiplas apresentações de um mesmo espetáculo preservando inventários independentes", () => {
    const basePerf: Omit<
      OnlinePerformanceCatalogItem,
      "id" | "event_date" | "event_time" | "performance_label" | "available_seats" | "min_price_cents"
    > = {
      show_id: "show-quebra-nozes",
      show_title: "O Quebra-Nozes 2026",
      name: "O Quebra-Nozes",
      description: "Espetáculo anual no Teatro Bangu Shopping.",
      cover_image_url: null,
      age_rating: "Livre",
      important_info: null,
      venue_id: "venue-bangu",
      venue_name: "Teatro Bangu Shopping",
      venue_address: "Rua Fonseca, 240",
      status: "open",
      configured_stage: "open",
      effective_stage: "open",
      online_sales_enabled: true,
      sales_open_at: null,
      sales_close_at: null,
      max_tickets_per_order: 6,
      reservation_duration_minutes: 20,
      capacity: 532,
      reserved_seats: 0,
      sold_seats: 45,
      blocked_seats: 0,
      max_price_cents: 10000,
      sectors: [],
    };

    const groups = groupPerformancesByShow([
      {
        ...basePerf,
        id: "ev-2",
        event_date: "2026-12-21",
        event_time: "19:00:00",
        performance_label: "Sessão Domingo 19h",
        available_seats: 500,
        min_price_cents: 6000,
      },
      {
        ...basePerf,
        id: "ev-1",
        event_date: "2026-12-20",
        event_time: "19:00:00",
        performance_label: "Sessão Sábado 19h",
        available_seats: 487,
        min_price_cents: 6000,
      },
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe("O Quebra-Nozes 2026");
    expect(groups[0].performances).toHaveLength(2);
    expect(groups[0].performances[0].id).toBe("ev-1"); // ordenado cronologicamente
    expect(groups[0].total_available_seats).toBe(987);
  });

  it("valida schema de configuração online da apresentação", () => {
    const ok = updateEventOnlineSettingsSchema.safeParse({
      event_id: "ee1b22c6-baa8-44e0-b924-7d359f0940ea",
      show_title: "O Quebra-Nozes 2026",
      performance_label: "Sessão Sábado 19h",
      online_sales_enabled: true,
      public_sale_stage: "open",
      max_tickets_per_order: 6,
      reservation_duration_minutes: 20,
    });
    expect(ok.success).toBe(true);

    const invalidLimit = updateEventOnlineSettingsSchema.safeParse({
      event_id: "ee1b22c6-baa8-44e0-b924-7d359f0940ea",
      online_sales_enabled: true,
      public_sale_stage: "open",
      max_tickets_per_order: 50,
      reservation_duration_minutes: 20,
    });
    expect(invalidLimit.success).toBe(false);
  });
});
