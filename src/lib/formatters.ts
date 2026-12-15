import type {
  EventStatus,
  PaymentMethod,
  PaymentStatus,
  SaleStatus,
  SaleType,
  SeatStatus,
  SeatType,
  UserRole,
} from "@/types/domain";

export const APP_TIMEZONE = "America/Sao_Paulo";
export const APP_UTC_OFFSET = "-03:00";

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const saoPauloDateKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatCents(cents: number | null | undefined): string {
  return currencyFormatter.format((cents ?? 0) / 100);
}

export function parseCurrencyInputToCents(raw: string): number {
  const cleaned = raw.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

/**
 * Converte uma data/timestamp para chave YYYY-MM-DD no fuso oficial America/Sao_Paulo.
 * Evita que vendas realizadas após 21h (BRT) sejam contabilizadas no dia seguinte (UTC).
 */
export function toSaoPauloDateKey(dateInput: Date | string): string {
  if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    return dateInput;
  }
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) {
    return typeof dateInput === "string" ? dateInput.slice(0, 10) : "";
  }
  return saoPauloDateKeyFormatter.format(date);
}

/**
 * Retorna os limites ISO com offset explícito de Brasília (-03:00) para filtros SQL precisos.
 */
export function saoPauloDayRangeIso(dateStr: string): { start: string; end: string } {
  return {
    start: `${dateStr}T00:00:00${APP_UTC_OFFSET}`,
    end: `${dateStr}T23:59:59.999${APP_UTC_OFFSET}`,
  };
}

export function formatDateBR(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [year, month, day] = dateStr.split("-");
    return `${day}/${month}/${year}`;
  }
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function formatDateTimeBR(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatTimeBR(timeStr: string | null | undefined): string {
  if (!timeStr) return "—";
  return timeStr.slice(0, 5);
}

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: "Rascunho",
  preparing: "Em preparação",
  open: "Venda aberta",
  closed: "Venda encerrada",
  completed: "Evento realizado",
  cancelled: "Cancelado",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Dinheiro",
  pix: "PIX",
  debit_card: "Cartão de débito",
  credit_card: "Cartão de crédito",
  complimentary: "Cortesia",
  other: "Outro",
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  paid: "Pago",
  pending: "Pendente",
  refunded: "Estornado",
  cancelled: "Cancelado",
};

export const SALE_TYPE_LABELS: Record<SaleType, string> = {
  box_office: "Bilheteria presencial",
  historical: "Venda histórica (física)",
  complimentary: "Cortesia",
  online: "Venda online",
};

export const SALE_STATUS_LABELS: Record<SaleStatus, string> = {
  confirmed: "Confirmada",
  cancelled: "Cancelada",
};

export const SEAT_STATUS_LABELS: Record<SeatStatus, string> = {
  available: "Disponível",
  reserved: "Reservado",
  sold: "Vendido",
  blocked: "Bloqueado",
};

export const SEAT_TYPE_LABELS: Record<SeatType, string> = {
  standard: "Padrão",
  pcd: "Cadeirante (PCD)",
  companion: "Acompanhante de Cadeirante",
  obese: "Obeso / Espaço ampliado",
  restricted_view: "Visão parcial",
};

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  admin: "Administrador",
  secretary: "Secretaria",
  operator: "Operador de bilheteria",
  finance: "Financeiro",
  teacher: "Professor",
  communication: "Comunicação",
  guardian: "Responsável",
};
