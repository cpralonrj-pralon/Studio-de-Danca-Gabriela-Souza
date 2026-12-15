import { z } from "zod";

export type QueueUiState =
  | "bypass"
  | "waiting_room"
  | "queued"
  | "almost_your_turn"
  | "admitted"
  | "expired"
  | "sales_closed";

export const QUEUE_UI_STATE_META: Record<
  QueueUiState,
  {
    label: string;
    description: string;
    variant: "secondary" | "outline" | "warning" | "default" | "success" | "destructive";
  }
> = {
  bypass: {
    label: "Acesso direto",
    description: "A fila virtual não está ativa para esta apresentação.",
    variant: "success",
  },
  waiting_room: {
    label: "Aguardando abertura",
    description:
      "Você está na sala de espera. Quando as vendas começarem, o sistema organizará a fila e liberará o acesso gradualmente. Não atualize a página.",
    variant: "default",
  },
  queued: {
    label: "Na fila",
    description:
      "Sua posição está garantida e atualiza automaticamente. Mantenha esta aba aberta.",
    variant: "outline",
  },
  almost_your_turn: {
    label: "Aproximando-se da vez",
    description:
      "Falta pouco! Prepare-se para escolher seus lugares assim que seu acesso for liberado.",
    variant: "warning",
  },
  admitted: {
    label: "Acesso liberado",
    description: "Você já pode escolher seus assentos no mapa do teatro!",
    variant: "success",
  },
  expired: {
    label: "Acesso expirado",
    description:
      "Seu tempo de acesso à bilheteria expirou. Caso ainda haja ingressos, você pode voltar ao final da fila.",
    variant: "destructive",
  },
  sales_closed: {
    label: "Venda encerrada",
    description: "O período de vendas online desta apresentação foi encerrado.",
    variant: "secondary",
  },
};

export interface VirtualQueueStatusPayload {
  queue_enabled: boolean;
  queue_id: string | null;
  event_id: string;
  ui_state: QueueUiState;
  entry_id: string | null;
  admission_id: string | null;
  assigned_position: number | null;
  ahead_count: number | null;
  estimated_wait_minutes: number | null;
  sales_open_at: string | null;
  sales_close_at: string | null;
  admission_expires_at: string | null;
  is_paused: boolean;
  server_now: string;
}

export interface VirtualQueueConfigRecord {
  id: string;
  event_id: string;
  is_enabled: boolean;
  waiting_room_minutes_before: number;
  sales_open_at: string | null;
  sales_close_at: string | null;
  batch_size: number;
  max_concurrent_buyers: number;
  admission_ttl_minutes: number;
  max_tickets_per_purchase: number;
  require_auth: boolean;
  is_paused: boolean;
  lottery_executed_at: string | null;
  lottery_seed_hash: string | null;
  last_batch_number: number;
}

/**
 * Resolve o estado de interface dos 6 estados oficiais da fila (mais bypass quando desativada).
 */
export function resolveQueueUiState(params: {
  queueEnabled: boolean;
  entryStatus: string | null;
  aheadCount: number | null;
  batchSize: number;
  salesOpenAt: string | null;
  salesCloseAt: string | null;
  admissionExpiresAt: string | null;
  nowMs?: number;
}): QueueUiState {
  const {
    queueEnabled,
    entryStatus,
    aheadCount,
    batchSize,
    salesOpenAt,
    salesCloseAt,
    admissionExpiresAt,
    nowMs = Date.now(),
  } = params;

  if (!queueEnabled) return "bypass";

  if (salesCloseAt) {
    const closeMs = new Date(salesCloseAt).getTime();
    if (!Number.isNaN(closeMs) && nowMs >= closeMs) return "sales_closed";
  }

  if (entryStatus === "sales_closed") return "sales_closed";

  // Se o horário oficial de abertura está no futuro (inclusive após reagendamento pelo admin),
  // ninguém pode ficar no mapa antes da abertura — todos aguardam na Sala de Espera!
  if (salesOpenAt) {
    const openMs = new Date(salesOpenAt).getTime();
    if (!Number.isNaN(openMs) && nowMs < openMs) return "waiting_room";
  }

  if (entryStatus === "admitted") {
    if (admissionExpiresAt) {
      const expMs = new Date(admissionExpiresAt).getTime();
      if (!Number.isNaN(expMs) && nowMs >= expMs) return "expired";
    }
    return "admitted";
  }

  if (entryStatus === "expired") return "expired";

  if (entryStatus === "waiting_room") return "waiting_room";

  if (entryStatus === "queued") {
    const threshold = Math.max(5, Math.min(batchSize, 20));
    if (aheadCount !== null && aheadCount <= threshold) {
      return "almost_your_turn";
    }
    return "queued";
  }

  return "queued";
}

/**
 * Estima tempo de espera em minutos baseado na quantidade à frente, tamanho do lote e giro médio.
 */
export function estimateQueueWaitMinutes(params: {
  aheadCount: number | null;
  batchSize: number;
  avgCheckoutMinutes?: number;
}): number | null {
  const { aheadCount, batchSize, avgCheckoutMinutes = 4 } = params;
  if (aheadCount === null) return null;
  if (aheadCount <= 0) return 1;
  const batchesAhead = Math.ceil(aheadCount / Math.max(batchSize, 1));
  return Math.max(1, batchesAhead * avgCheckoutMinutes);
}

/**
 * Calcula o intervalo de polling com jitter para diluir picos de acesso sem sobrecarregar o servidor.
 */
export function computeQueuePollIntervalMs(
  uiState: QueueUiState,
  consecutiveErrors: number = 0
): number {
  const baseMs =
    uiState === "almost_your_turn"
      ? 4_500
      : uiState === "waiting_room"
        ? 8_000
        : uiState === "queued"
          ? 7_000
          : 15_000;

  // Backoff exponencial em caso de falha transitória de rede (máximo 45s)
  const backoffMultiplier = consecutiveErrors > 0 ? Math.min(2 ** consecutiveErrors, 6) : 1;
  return Math.min(baseMs * backoffMultiplier, 45_000);
}

export const configureVirtualQueueSchema = z.object({
  event_id: z.string().uuid("Apresentação inválida."),
  is_enabled: z.boolean(),
  waiting_room_minutes_before: z.coerce.number().int().min(5).max(180),
  sales_open_at: z.string().trim().optional().nullable(),
  sales_close_at: z.string().trim().optional().nullable(),
  batch_size: z.coerce.number().int().min(1).max(500),
  max_concurrent_buyers: z.coerce.number().int().min(1).max(1000),
  admission_ttl_minutes: z.coerce.number().int().min(5).max(90),
  max_tickets_per_purchase: z.coerce.number().int().min(1).max(20),
  require_auth: z.boolean(),
  is_paused: z.boolean().optional().default(false),
});
