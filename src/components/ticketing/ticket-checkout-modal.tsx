"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  QrCode,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { toast } from "sonner";
import {
  checkTicketPaymentStatusAction,
  startTicketOnlineCheckoutAction,
} from "@/actions/ticket-checkout.actions";
import { formatCents, formatDateBR, formatTimeBR } from "@/lib/formatters";
import type { OnlinePerformanceCatalogItem } from "@/lib/ticketing/online-catalog";
import type {
  TicketPaymentMethod,
  TicketPaymentTransactionRecord,
} from "@/lib/ticketing/online-checkout";
import {
  formatCountdownMMSS,
  type ActiveTicketReservation,
} from "@/lib/ticketing/reservation-helpers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface CheckoutBuyerDefaults {
  name: string;
  email: string;
  phone: string;
  cpf: string;
}

export function TicketCheckoutModal({
  open,
  onOpenChange,
  performance,
  reservation,
  remainingSeconds,
  buyerDefaults,
  onlineProviderSummary,
  onPaymentConfirmed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  performance: OnlinePerformanceCatalogItem;
  reservation: ActiveTicketReservation;
  remainingSeconds: number;
  buyerDefaults: CheckoutBuyerDefaults;
  onlineProviderSummary: {
    active: boolean;
    pixEnabled: boolean;
    creditCardEnabled: boolean;
    maxInstallments: number;
  };
  onPaymentConfirmed: (saleId: string | null) => void;
}) {
  const [buyerName, setBuyerName] = useState(buyerDefaults.name);
  const [buyerEmail, setBuyerEmail] = useState(buyerDefaults.email);
  const [buyerPhone, setBuyerPhone] = useState(buyerDefaults.phone);
  const [buyerCpf, setBuyerCpf] = useState(buyerDefaults.cpf);
  const [holderBySeat, setHolderBySeat] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<TicketPaymentMethod>(
    onlineProviderSummary.pixEnabled ? "pix" : "credit_card"
  );
  const [installments, setInstallments] = useState<number>(1);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tx, setTx] = useState<TicketPaymentTransactionRecord | null>(null);
  const [confirmedSaleId, setConfirmedSaleId] = useState<string | null>(null);

  // Polling de confirmação enquanto aguarda pagamento PIX/Cartão no provedor
  useEffect(() => {
    if (!open || !tx || tx.status === "paid" || tx.status === "failed" || tx.status === "conflict_refund_required") {
      return;
    }

    const interval = setInterval(async () => {
      const check = await checkTicketPaymentStatusAction(tx.id);
      if (!check.ok) return;

      if (check.data.status === "paid") {
        setTx((prev) => (prev ? { ...prev, status: "paid", sale_id: check.data.sale_id } : prev));
        setConfirmedSaleId(check.data.sale_id);
        toast.success("Pagamento confirmado! Seus ingressos digitais foram emitidos.");
        onPaymentConfirmed(check.data.sale_id);
      } else if (
        check.data.status === "failed" ||
        check.data.status === "cancelled" ||
        check.data.status === "expired" ||
        check.data.status === "conflict_refund_required"
      ) {
        setTx((prev) =>
          prev
            ? {
                ...prev,
                status: check.data.status as TicketPaymentTransactionRecord["status"],
                failure_reason: check.data.failure_reason,
              }
            : prev
        );
        setErrorMsg(
          check.data.failure_reason ??
            "Pagamento não confirmado. Verifique os dados ou tente novamente."
        );
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [open, tx, onPaymentConfirmed]);

  async function handleStartPayment(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const holders = reservation.seats.map((s) => ({
        event_seat_id: s.event_seat_id,
        holder_name: (holderBySeat[s.event_seat_id] ?? "").trim(),
      }));

      const res = await startTicketOnlineCheckoutAction({
        reservation_id: reservation.reservation_id,
        method,
        installments: method === "credit_card" ? installments : 1,
        buyer_name: buyerName,
        buyer_email: buyerEmail,
        buyer_phone: buyerPhone,
        buyer_cpf: buyerCpf,
        holders,
      });

      if (!res.ok) {
        setErrorMsg(res.error);
        toast.error(res.error);
        return;
      }

      setTx(res.data.transaction);
      if (res.data.transaction.status === "paid") {
        setConfirmedSaleId(res.data.transaction.sale_id);
        onPaymentConfirmed(res.data.transaction.sale_id);
      } else {
        toast.success(
          method === "pix"
            ? "PIX gerado! Escaneie o QR Code ou copie o código para concluir."
            : "Link seguro de cartão gerado!"
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="font-serif text-xl text-[#0b2454]">
              Revisão do Pedido & Pagamento Online
            </DialogTitle>
            <Badge variant="outline" className="gap-1 font-mono tabular-nums text-[#1d4ed8]">
              <Clock className="h-3.5 w-3.5" />
              {formatCountdownMMSS(remainingSeconds)}
            </Badge>
          </div>
          <DialogDescription className="text-xs">
            {performance.show_title ?? performance.name} · {formatDateBR(performance.event_date)} às{" "}
            {formatTimeBR(performance.event_time)} · {performance.venue_name}
          </DialogDescription>
        </DialogHeader>

        {/* Estado 3: Pedido confirmado pelo webhook/servidor */}
        {confirmedSaleId || tx?.status === "paid" ? (
          <div className="space-y-4 py-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <div className="space-y-1">
              <h3 className="font-serif text-xl font-bold text-[#0b2454]">
                Compra Confirmada!
              </h3>
              <p className="text-sm text-muted-foreground">
                Seus {reservation.seats.length} ingresso(s) digitais foram emitidos e vinculados à
                sua conta no Portal do Responsável.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href="/portal/meus-ingressos">
                  <Ticket className="h-4 w-4" /> Ver Meus Ingressos & QR Code
                </Link>
              </Button>
              {confirmedSaleId && (
                <Button variant="outline" asChild>
                  <Link href={`/comprovantes/${confirmedSaleId}`} target="_blank">
                    Abrir Comprovante
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              )}
            </div>
          </div>
        ) : tx ? (
          /* Estado 2: Aguardando pagamento PIX ou Cartão no provedor */
          <div className="space-y-4">
            {errorMsg && (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {tx.method === "pix" ? (
              <div className="space-y-4 rounded-xl border border-blue-100 bg-blue-50/40 p-5 text-center">
                <p className="text-sm font-semibold text-[#0b2454]">
                  Pague {formatCents(tx.amount_cents)} via PIX
                </p>
                {tx.pix_qr_code_base64 && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`data:image/png;base64,${tx.pix_qr_code_base64}`}
                    alt="QR Code PIX"
                    className="mx-auto h-52 w-52 rounded-lg border bg-white p-2 shadow-xs"
                  />
                )}
                {tx.pix_copy_paste && (
                  <div className="space-y-2 text-left">
                    <Label className="text-xs">PIX Copia e Cola</Label>
                    <div className="flex gap-2">
                      <Input value={tx.pix_copy_paste} readOnly className="font-mono text-xs" />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          void navigator.clipboard.writeText(tx.pix_copy_paste ?? "");
                          toast.success("Código PIX copiado!");
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" /> Copiar
                      </Button>
                    </div>
                  </div>
                )}
                <p className="inline-flex items-center gap-2 text-xs text-blue-800">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Aguardando confirmação automática do banco via webhook seguro...
                </p>
              </div>
            ) : (
              <div className="space-y-4 rounded-xl border border-blue-100 bg-blue-50/40 p-5 text-center">
                <CreditCard className="mx-auto h-10 w-10 text-[#1d4ed8]" />
                <p className="text-sm font-semibold text-[#0b2454]">
                  Checkout Seguro de Cartão — {formatCents(tx.amount_cents)}
                </p>
                {tx.checkout_url && (
                  <Button asChild>
                    <a href={tx.checkout_url} target="_blank" rel="noopener noreferrer">
                      Abrir página segura de pagamento
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </Button>
                )}
                <p className="inline-flex items-center gap-2 text-xs text-blue-800">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Esta tela atualizará automaticamente após confirmação pelo servidor.
                </p>
              </div>
            )}
          </div>
        ) : (
          /* Estado 1: Revisão dos assentos, portadores, dados do comprador e escolha do meio de pagamento */
          <form onSubmit={handleStartPayment} className="space-y-5 text-xs">
            {/* Itens do Carrinho + Portador opcional */}
            <div className="space-y-2">
              <h4 className="font-semibold uppercase tracking-wide text-muted-foreground">
                Assentos Reservados ({reservation.seats.length})
              </h4>
              <div className="space-y-2">
                {reservation.seats.map((s) => (
                  <div
                    key={s.event_seat_id}
                    className="grid gap-2 rounded-lg border border-blue-100 bg-blue-50/30 p-3 sm:grid-cols-2 sm:items-center"
                  >
                    <div>
                      <p className="font-semibold text-[#0b2454]">
                        Fileira {s.row_label} · Assento {s.seat_number}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {s.floor_name} · {s.sector_name} ·{" "}
                        <strong className="text-[#1d4ed8]">{formatCents(s.unit_price_cents)}</strong>
                      </p>
                    </div>
                    <Input
                      value={holderBySeat[s.event_seat_id] ?? ""}
                      onChange={(e) =>
                        setHolderBySeat((prev) => ({
                          ...prev,
                          [s.event_seat_id]: e.target.value,
                        }))
                      }
                      placeholder="Nome do portador (opcional)"
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Dados do Comprador */}
            <div className="space-y-2.5">
              <h4 className="font-semibold uppercase tracking-wide text-muted-foreground">
                Dados do Comprador
              </h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Nome completo *</Label>
                  <Input
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label>E-mail para envio dos ingressos *</Label>
                  <Input
                    type="email"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label>Telefone / WhatsApp *</Label>
                  <Input
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label>CPF (exigido pelo gateway PIX/Cartão)</Label>
                  <Input
                    value={buyerCpf}
                    onChange={(e) => setBuyerCpf(e.target.value)}
                    placeholder="000.000.000-00"
                  />
                </div>
              </div>
            </div>

            {/* Escolha do meio de pagamento */}
            <div className="space-y-2.5">
              <h4 className="font-semibold uppercase tracking-wide text-muted-foreground">
                Forma de Pagamento
              </h4>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setMethod("pix")}
                  className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                    method === "pix"
                      ? "border-[#1d4ed8] bg-blue-50 text-[#0b2454]"
                      : "border-border bg-white hover:border-blue-200"
                  }`}
                >
                  <QrCode className="h-5 w-5 text-[#1d4ed8]" />
                  <div>
                    <p className="font-semibold">PIX Instantâneo</p>
                    <p className="text-[11px] text-muted-foreground">QR Code e Copia e Cola</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setMethod("credit_card")}
                  className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                    method === "credit_card"
                      ? "border-[#1d4ed8] bg-blue-50 text-[#0b2454]"
                      : "border-border bg-white hover:border-blue-200"
                  }`}
                >
                  <CreditCard className="h-5 w-5 text-[#1d4ed8]" />
                  <div>
                    <p className="font-semibold">Cartão de Crédito</p>
                    <p className="text-[11px] text-muted-foreground">
                      Até {onlineProviderSummary.maxInstallments}x no checkout seguro
                    </p>
                  </div>
                </button>
              </div>

              {method === "credit_card" && onlineProviderSummary.maxInstallments > 1 && (
                <div className="max-w-xs space-y-1">
                  <Label>Parcelamento</Label>
                  <select
                    value={installments}
                    onChange={(e) => setInstallments(Number(e.target.value))}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs"
                  >
                    {Array.from({ length: onlineProviderSummary.maxInstallments }, (_, i) => i + 1).map(
                      (n) => (
                        <option key={n} value={n}>
                          {n}x de {formatCents(Math.round(reservation.total_cents / n))}
                        </option>
                      )
                    )}
                  </select>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
              <div>
                <p className="text-[11px] text-muted-foreground">Total oficial calculado no servidor</p>
                <p className="text-xl font-extrabold text-[#0b2454] tabular-nums">
                  {formatCents(reservation.total_cents)}
                </p>
              </div>
              <Button type="submit" disabled={submitting}>
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                {method === "pix" ? "Gerar PIX Seguro" : "Ir para Pagamento com Cartão"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
