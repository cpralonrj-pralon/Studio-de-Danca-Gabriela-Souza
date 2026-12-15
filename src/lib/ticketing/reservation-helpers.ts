import { z } from "zod";

export interface ReservedSeatSnapshot {
  event_seat_id: string;
  unit_price_cents: number;
  seat_number: string;
  row_label: string;
  sector_name: string;
  floor_name: string;
}

export interface ActiveTicketReservation {
  reservation_id: string;
  event_id: string;
  status: "active" | "in_payment" | "confirmed" | "expired" | "cancelled";
  created_at: string;
  expires_at: string;
  server_now: string;
  total_cents: number;
  seats: ReservedSeatSnapshot[];
}

export const SEAT_CONFLICT_USER_MESSAGE =
  "Este assento acabou de ser reservado por outra pessoa. Escolha outro lugar disponível.";

/**
 * Calcula o deslocamento entre o relógio oficial do servidor PostgreSQL e o navegador.
 * Impede que alterações no relógio local do usuário estendam ou distorçam os 20 minutos.
 */
export function computeServerClockOffsetMs(
  serverNowIso: string,
  clientNowMs: number = Date.now()
): number {
  const serverMs = new Date(serverNowIso).getTime();
  if (Number.isNaN(serverMs)) return 0;
  return serverMs - clientNowMs;
}

/**
 * Calcula segundos restantes de uma reserva usando a expiração oficial do servidor
 * e o offset calculado na resposta do backend.
 */
export function computeRemainingSeconds(
  expiresAtIso: string,
  serverClockOffsetMs: number = 0,
  clientNowMs: number = Date.now()
): number {
  const expiresMs = new Date(expiresAtIso).getTime();
  if (Number.isNaN(expiresMs)) return 0;
  const adjustedNowMs = clientNowMs + serverClockOffsetMs;
  return Math.max(0, Math.ceil((expiresMs - adjustedNowMs) / 1000));
}

/**
 * Formata segundos em MM:SS (ex.: 1182 -> "19:42").
 */
export function formatCountdownMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Formata lista amigável de códigos de assentos (ex.: "A12, A13 e A14")
 * ou texto de entrada livre para lonas culturais sem cadeira marcada.
 */
export function formatSeatCodeList(
  seats: Array<{ row_label: string; seat_number: string }>
): string {
  if (seats.length === 0) return "";
  const allGeneralAdmission = seats.every(
    (s) => (s.row_label ?? "").trim().toUpperCase() === "LIVRE"
  );
  if (allGeneralAdmission) {
    return `${seats.length} ${seats.length === 1 ? "ingresso" : "ingressos"} (Entrada Livre — Ordem de Chegada)`;
  }
  const codes = seats.map((s) => `${s.row_label}${s.seat_number}`);
  if (codes.length === 1) return codes[0];
  if (codes.length === 2) return `${codes[0]} e ${codes[1]}`;
  return `${codes.slice(0, -1).join(", ")} e ${codes[codes.length - 1]}`;
}

/**
 * Traduz códigos de exceção das RPCs transacionais PostgreSQL para mensagens claras ao comprador.
 */
export function mapReservationRpcError(rawMessage: string): {
  code: string;
  message: string;
} {
  const msg = rawMessage ?? "";
  if (msg.includes("SEAT_UNAVAILABLE")) {
    return { code: "SEAT_UNAVAILABLE", message: SEAT_CONFLICT_USER_MESSAGE };
  }
  if (msg.includes("TICKET_LIMIT_EXCEEDED")) {
    const clean = msg.split("TICKET_LIMIT_EXCEEDED:")[1]?.trim();
    return {
      code: "TICKET_LIMIT_EXCEEDED",
      message: clean || "Limite máximo de ingressos por compra atingido nesta apresentação.",
    };
  }
  if (msg.includes("RESERVATION_EXPIRED")) {
    return {
      code: "RESERVATION_EXPIRED",
      message: "O tempo de 20 minutos da sua reserva expirou. Inicie uma nova seleção.",
    };
  }
  if (msg.includes("EVENT_NOT_OPEN")) {
    return {
      code: "EVENT_NOT_OPEN",
      message: "As vendas online não estão abertas para esta apresentação no momento.",
    };
  }
  if (msg.includes("EVENT_CLOSED")) {
    return {
      code: "EVENT_CLOSED",
      message: "O período de vendas desta apresentação já foi encerrado.",
    };
  }
  if (msg.includes("Could not find the function") || msg.includes("does not exist")) {
    return {
      code: "MIGRATION_REQUIRED",
      message:
        "Motor de reservas aguardando aplicação da migration 0016_ticket_reservation_engine.sql no Supabase.",
    };
  }
  return {
    code: "RESERVATION_ERROR",
    message: msg || "Não foi possível confirmar a reserva no servidor. Tente novamente.",
  };
}

export const reserveSeatsInputSchema = z.object({
  event_id: z.string().uuid("Apresentação inválida."),
  event_seat_ids: z
    .array(z.string().uuid("Assento inválido."))
    .min(1, "Selecione ao menos um assento.")
    .max(20, "Quantidade de assentos acima do limite."),
  reservation_id: z.string().uuid().optional().nullable(),
  idempotency_key: z.string().trim().max(120).optional().nullable(),
});

export const removeReservedSeatSchema = z.object({
  reservation_id: z.string().uuid("Reserva inválida."),
  event_seat_id: z.string().uuid("Assento inválido."),
});

export const releaseReservationSchema = z.object({
  reservation_id: z.string().uuid("Reserva inválida."),
  reason: z.string().trim().max(120).optional().default("user_cancelled"),
});
