import { z } from "zod";
import type { EventStatus, OnlineSaleStage, SeatHoldKind, SeatStatus } from "@/types/domain";

export const ONLINE_SALE_STAGES: OnlineSaleStage[] = [
  "preparing",
  "announced",
  "awaiting_open",
  "waiting_room",
  "open",
  "sold_out",
  "closed",
  "cancelled",
];

export const ONLINE_SALE_STAGE_META: Record<
  OnlineSaleStage,
  {
    label: string;
    description: string;
    variant: "secondary" | "outline" | "warning" | "default" | "success" | "destructive";
    canSelectSeats: boolean;
  }
> = {
  preparing: {
    label: "Em preparação",
    description: "Detalhes e setores estão sendo configurados pela produção.",
    variant: "secondary",
    canSelectSeats: false,
  },
  announced: {
    label: "Divulgação",
    description: "Espetáculo anunciado — confira datas, teatro e valores por setor.",
    variant: "outline",
    canSelectSeats: false,
  },
  awaiting_open: {
    label: "Aguardando abertura",
    description: "As vendas abrirão no dia e horário informados.",
    variant: "warning",
    canSelectSeats: false,
  },
  waiting_room: {
    label: "Sala de espera aberta",
    description: "Entre na sala de espera para participar da organização da fila.",
    variant: "default",
    canSelectSeats: false,
  },
  open: {
    label: "Vendas abertas",
    description: "Escolha seus lugares no mapa interativo do teatro.",
    variant: "success",
    canSelectSeats: true,
  },
  sold_out: {
    label: "Esgotado",
    description: "Todos os lugares desta apresentação foram preenchidos.",
    variant: "destructive",
    canSelectSeats: false,
  },
  closed: {
    label: "Encerrado",
    description: "Período de vendas encerrado para esta apresentação.",
    variant: "secondary",
    canSelectSeats: false,
  },
  cancelled: {
    label: "Cancelado",
    description: "Esta apresentação foi cancelada pela organização.",
    variant: "destructive",
    canSelectSeats: false,
  },
};

export type OnlineSeatVisualState =
  | "available"
  | "selected_by_me"
  | "reserved_by_other"
  | "in_payment"
  | "sold"
  | "blocked"
  | "complimentary"
  | "admin_hold";

export const ONLINE_SEAT_VISUAL_META: Record<
  OnlineSeatVisualState,
  {
    label: string;
    shortCode: string;
    ariaHint: string;
    selectable: boolean;
  }
> = {
  available: {
    label: "Disponível",
    shortCode: "L",
    ariaHint: "Disponível para seleção",
    selectable: true,
  },
  selected_by_me: {
    label: "Selecionado por você",
    shortCode: "✓",
    ariaHint: "Selecionado por você",
    selectable: true,
  },
  reserved_by_other: {
    label: "Reservado por outro comprador",
    shortCode: "R",
    ariaHint: "Temporariamente reservado por outro comprador",
    selectable: false,
  },
  in_payment: {
    label: "Em pagamento",
    shortCode: "P",
    ariaHint: "Em processamento de pagamento por outro comprador",
    selectable: false,
  },
  sold: {
    label: "Vendido",
    shortCode: "×",
    ariaHint: "Assento vendido",
    selectable: false,
  },
  blocked: {
    label: "Bloqueado pela administração",
    shortCode: "B",
    ariaHint: "Bloqueado pela administração",
    selectable: false,
  },
  complimentary: {
    label: "Cortesia",
    shortCode: "C",
    ariaHint: "Reservado como cortesia",
    selectable: false,
  },
  admin_hold: {
    label: "Reserva administrativa",
    shortCode: "A",
    ariaHint: "Reserva administrativa da escola",
    selectable: false,
  },
};

/**
 * Resolve o estado visual acessível (dentre os 8 estados oficiais) de um assento.
 * Considera status persistido no banco + hold_kind + seleção do comprador atual.
 */
export function resolveSeatVisualState(params: {
  status: SeatStatus;
  holdKind?: SeatHoldKind | null;
  reservedUntil?: string | null;
  isSelectedByMe?: boolean;
  isReservedByMe?: boolean;
  isComplimentary?: boolean;
  nowMs?: number;
}): OnlineSeatVisualState {
  const {
    status,
    holdKind,
    reservedUntil,
    isSelectedByMe = false,
    isReservedByMe = false,
    isComplimentary = false,
    nowMs = Date.now(),
  } = params;

  if (status === "sold") {
    if (isComplimentary || holdKind === "complimentary") return "complimentary";
    return "sold";
  }

  if (status === "blocked") {
    if (holdKind === "admin_hold") return "admin_hold";
    return "blocked";
  }

  if (status === "reserved") {
    if (holdKind === "admin_hold") return "admin_hold";

    // Se a reserva expirou no tempo oficial e ainda não houve limpeza assíncrona,
    // a UI exibe como disponível (a confirmação final continua sendo 100% no servidor).
    const expired =
      Boolean(reservedUntil) && !Number.isNaN(new Date(reservedUntil!).getTime())
        ? new Date(reservedUntil!).getTime() <= nowMs
        : false;

    if (expired) {
      return isSelectedByMe ? "selected_by_me" : "available";
    }

    if (isSelectedByMe || isReservedByMe) return "selected_by_me";
    if (holdKind === "in_payment") return "in_payment";
    return "reserved_by_other";
  }

  return isSelectedByMe ? "selected_by_me" : "available";
}

/**
 * Calcula o status efetivo de venda de uma apresentação considerando:
 * cancelamento, encerramento, esgotamento real de assentos, horário de abertura/fechamento
 * e o estágio explícito configurado pelo administrador.
 */
export function resolveEffectiveSaleStage(params: {
  eventStatus: EventStatus | string;
  configuredStage?: OnlineSaleStage | string | null;
  availableSeats: number;
  capacity: number;
  salesOpenAt?: string | null;
  salesCloseAt?: string | null;
  waitingRoomMinutesBefore?: number;
  nowMs?: number;
}): OnlineSaleStage {
  const {
    eventStatus,
    configuredStage,
    availableSeats,
    capacity,
    salesOpenAt,
    salesCloseAt,
    waitingRoomMinutesBefore = 30,
    nowMs = Date.now(),
  } = params;

  if (eventStatus === "cancelled" || configuredStage === "cancelled") return "cancelled";
  if (eventStatus === "closed" || eventStatus === "completed" || configuredStage === "closed") {
    return "closed";
  }

  if (salesCloseAt) {
    const closeMs = new Date(salesCloseAt).getTime();
    if (!Number.isNaN(closeMs) && nowMs >= closeMs) return "closed";
  }

  if (configuredStage === "preparing" || eventStatus === "draft") return "preparing";
  if (configuredStage === "announced") return "announced";
  if (configuredStage === "waiting_room") return "waiting_room";

  if (salesOpenAt) {
    const openMs = new Date(salesOpenAt).getTime();
    if (!Number.isNaN(openMs) && nowMs < openMs) {
      const waitingStartMs = openMs - waitingRoomMinutesBefore * 60_000;
      if (nowMs >= waitingStartMs) return "waiting_room";
      return "awaiting_open";
    }
  }

  if (configuredStage === "awaiting_open") return "awaiting_open";

  if (capacity > 0 && availableSeats <= 0) return "sold_out";
  if (eventStatus === "open" || configuredStage === "open") return "open";

  return "preparing";
}

export interface OnlineSectorPricing {
  sector_id: string;
  sector_name: string;
  sector_color: string;
  floor_name: string;
  price_cents: number;
  available_count: number;
  total_count: number;
}

export interface OnlinePerformanceCatalogItem {
  id: string;
  show_id: string | null;
  show_title: string | null;
  name: string;
  performance_label: string | null;
  description: string | null;
  cover_image_url: string | null;
  age_rating: string | null;
  important_info: string | null;
  event_date: string;
  event_time: string;
  venue_id: string;
  venue_name: string;
  venue_address: string | null;
  status: EventStatus;
  configured_stage: OnlineSaleStage;
  effective_stage: OnlineSaleStage;
  online_sales_enabled: boolean;
  sales_open_at: string | null;
  sales_close_at: string | null;
  max_tickets_per_order: number;
  reservation_duration_minutes: number;
  capacity: number;
  available_seats: number;
  reserved_seats: number;
  sold_seats: number;
  blocked_seats: number;
  min_price_cents: number | null;
  max_price_cents: number | null;
  sectors: OnlineSectorPricing[];
}

export interface OnlineShowGroup {
  group_key: string;
  show_id: string | null;
  title: string;
  description: string | null;
  cover_image_url: string | null;
  age_rating: string | null;
  important_info: string | null;
  venue_name: string;
  performances: OnlinePerformanceCatalogItem[];
  total_available_seats: number;
  min_price_cents: number | null;
  max_price_cents: number | null;
  primary_stage: OnlineSaleStage;
}

/**
 * Agrupa múltiplas apresentações pertencentes ao mesmo espetáculo (show_id),
 * mantendo espetáculos independentes como grupos próprios.
 */
export function groupPerformancesByShow(
  performances: OnlinePerformanceCatalogItem[]
): OnlineShowGroup[] {
  const map = new Map<string, OnlinePerformanceCatalogItem[]>();

  for (const perf of performances) {
    const key = perf.show_id ? `show:${perf.show_id}` : `event:${perf.id}`;
    const list = map.get(key) ?? [];
    list.push(perf);
    map.set(key, list);
  }

  const stagePriority: Record<OnlineSaleStage, number> = {
    open: 1,
    waiting_room: 2,
    awaiting_open: 3,
    announced: 4,
    preparing: 5,
    sold_out: 6,
    closed: 7,
    cancelled: 8,
  };

  return Array.from(map.entries()).map(([groupKey, list]) => {
    const sorted = [...list].sort((a, b) =>
      `${a.event_date} ${a.event_time}`.localeCompare(`${b.event_date} ${b.event_time}`)
    );
    const first = sorted[0];
    const totalAvailable = sorted.reduce((acc, p) => acc + p.available_seats, 0);
    const prices = sorted
      .flatMap((p) => [p.min_price_cents, p.max_price_cents])
      .filter((v): v is number => v !== null && v > 0);
    const primaryStage = [...sorted]
      .sort((a, b) => stagePriority[a.effective_stage] - stagePriority[b.effective_stage])[0]
      .effective_stage;

    return {
      group_key: groupKey,
      show_id: first.show_id,
      title: first.show_title ?? first.name,
      description: first.description,
      cover_image_url: first.cover_image_url,
      age_rating: first.age_rating,
      important_info: first.important_info,
      venue_name: first.venue_name,
      performances: sorted,
      total_available_seats: totalAvailable,
      min_price_cents: prices.length > 0 ? Math.min(...prices) : null,
      max_price_cents: prices.length > 0 ? Math.max(...prices) : null,
      primary_stage: primaryStage,
    };
  });
}

export const updateEventOnlineSettingsSchema = z.object({
  event_id: z.string().uuid("Apresentação inválida."),
  show_title: z.string().trim().max(160).optional().or(z.literal("")),
  performance_label: z.string().trim().max(120).optional().or(z.literal("")),
  cover_image_url: z.string().trim().max(600).optional().or(z.literal("")),
  age_rating: z.string().trim().max(40).optional().or(z.literal("")),
  important_info: z.string().trim().max(2000).optional().or(z.literal("")),
  online_sales_enabled: z.boolean(),
  public_sale_stage: z.enum([
    "preparing",
    "announced",
    "awaiting_open",
    "waiting_room",
    "open",
    "sold_out",
    "closed",
    "cancelled",
  ]),
  max_tickets_per_order: z.coerce.number().int().min(1).max(20),
  reservation_duration_minutes: z.coerce.number().int().min(5).max(60),
});
