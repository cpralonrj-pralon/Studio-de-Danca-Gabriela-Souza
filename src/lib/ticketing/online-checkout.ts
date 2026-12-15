import { z } from "zod";
import type { OnlinePaymentEnvironment, OnlinePaymentProvider } from "@/types/online-payments";

export type TicketPaymentMethod = "pix" | "credit_card" | "debit_card";

export type TicketPaymentStatus =
  | "created"
  | "pending"
  | "authorized"
  | "paid"
  | "failed"
  | "expired"
  | "cancelled"
  | "conflict_refund_required"
  | "refunded";

export interface TicketPaymentTransactionRecord {
  id: string;
  school_id: string;
  event_id: string;
  reservation_id: string;
  sale_id: string | null;
  provider: OnlinePaymentProvider;
  environment: OnlinePaymentEnvironment;
  method: TicketPaymentMethod;
  installments: number;
  amount_cents: number;
  status: TicketPaymentStatus;
  pix_qr_code_base64: string | null;
  pix_copy_paste: string | null;
  pix_expires_at: string | null;
  checkout_url: string | null;
  failure_reason: string | null;
  confirmed_at: string | null;
  created_at: string;
}

export interface TicketOrderTotals {
  seatCount: number;
  subtotalCents: number;
  discountCents: number;
  convenienceFeeCents: number;
  totalCents: number;
}

/**
 * Calcula totais do pedido de ingressos EXCLUSIVAMENTE em centavos inteiros (zero float).
 * Executado no servidor a partir dos preços oficiais de ticket_reservation_seats.
 */
export function computeTicketOrderTotals(params: {
  unitPricesCents: number[];
  discountCents?: number;
  convenienceFeeCents?: number;
}): TicketOrderTotals {
  const subtotalCents = params.unitPricesCents.reduce(
    (acc, price) => acc + Math.max(0, Math.trunc(price)),
    0
  );
  const rawDiscount = Math.max(0, Math.trunc(params.discountCents ?? 0));
  const discountCents = Math.min(rawDiscount, subtotalCents);
  const convenienceFeeCents = Math.max(0, Math.trunc(params.convenienceFeeCents ?? 0));
  const totalCents = Math.max(0, subtotalCents - discountCents + convenienceFeeCents);

  return {
    seatCount: params.unitPricesCents.length,
    subtotalCents,
    discountCents,
    convenienceFeeCents,
    totalCents,
  };
}

/**
 * Gera chave de idempotência determinística por reserva + método + valor para impedir
 * cobranças duplicadas em caso de clique duplo ou retentativa de rede.
 */
export function buildTicketPaymentIdempotencyKey(params: {
  reservationId: string;
  method: TicketPaymentMethod;
  amountCents: number;
  installments: number;
}): string {
  return `tkt_${params.reservationId}_${params.method}_${params.installments}_${params.amountCents}`;
}

export const startTicketCheckoutSchema = z.object({
  reservation_id: z.string().uuid("Reserva inválida."),
  method: z.enum(["pix", "credit_card", "debit_card"]),
  installments: z.coerce.number().int().min(1).max(12).default(1),
  buyer_name: z.string().trim().min(2, "Informe o nome completo do comprador.").max(160),
  buyer_email: z.string().trim().email("Informe um e-mail válido.").max(160),
  buyer_phone: z.string().trim().min(8, "Informe um telefone de contato.").max(30),
  buyer_cpf: z.string().trim().max(20).optional().or(z.literal("")),
  holders: z
    .array(
      z.object({
        event_seat_id: z.string().uuid(),
        holder_name: z.string().trim().max(120).optional().or(z.literal("")),
      })
    )
    .optional()
    .default([]),
});
