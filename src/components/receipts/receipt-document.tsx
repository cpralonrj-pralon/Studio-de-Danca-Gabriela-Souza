"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { SchoolLogo } from "@/components/brand/school-logo";
import {
  formatCents,
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  SALE_STATUS_LABELS,
  SALE_TYPE_LABELS,
} from "@/lib/formatters";
import { downloadReceiptPdf } from "@/lib/pdf/receipt-pdf";
import { generateTicketQrDataUrl } from "@/lib/qrcode";
import type { ReceiptViewData } from "@/lib/queries/sales-types";
import { SendReceiptEmailDialog } from "@/components/receipts/send-receipt-email-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

export function ReceiptDocument({ receipt }: { receipt: ReceiptViewData }) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const payload =
      receipt.items[0]?.qr_payload ??
      JSON.stringify({
        v: 1,
        order: receipt.order_number,
        event_id: receipt.event_id,
      });

    generateTicketQrDataUrl(payload)
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(null));
  }, [receipt]);

  async function handlePdf() {
    setDownloading(true);
    try {
      await downloadReceiptPdf(receipt, qrDataUrl ?? undefined);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="min-h-screen bg-background py-6 px-4">
      <div className="mx-auto max-w-3xl space-y-4">
        {/* Barra de acoes (oculta na impressao) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/vendas">
              <ArrowLeft className="h-4 w-4" />
              Voltar para Vendas
            </Link>
          </Button>

          <div className="flex flex-wrap gap-2">
            <SendReceiptEmailDialog
              saleId={receipt.sale_id}
              orderNumber={receipt.order_number}
              defaultEmail={receipt.buyer_email}
              buttonLabel="Enviar por e-mail"
              buttonVariant="outline"
              buttonSize="sm"
            />
            <Button variant="outline" size="sm" onClick={handlePdf} disabled={downloading}>
              <Download className="h-4 w-4" />
              {downloading ? "Gerando PDF..." : "Salvar em PDF"}
            </Button>
            <Button size="sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Imprimir Comprovante
            </Button>
          </div>
        </div>

        {/* Documento do Comprovante */}
        <article className="print-container rounded-xl border border-border bg-card shadow-sm overflow-hidden">
          <div className="bg-primary px-6 py-5 text-primary-foreground flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <SchoolLogo
                alt={receipt.school_display_name}
                size={44}
                className="border-white/30"
              />
              <div>
                <h1 className="font-serif text-xl font-semibold leading-tight">
                  {receipt.system_name}
                </h1>
                <p className="text-xs text-primary-foreground/85">{receipt.school_display_name}</p>
              </div>
            </div>

            <div className="sm:text-right">
              <p className="text-xs uppercase tracking-wider text-primary-foreground/80">
                Pedido Nº
              </p>
              <p className="text-lg font-bold tracking-wide">{receipt.order_number}</p>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {receipt.status === "cancelled" && (
              <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                <strong>COMPROVANTE CANCELADO</strong> em {formatDateTimeBR(receipt.cancelled_at)}.
                {receipt.cancellation_reason && ` Motivo: ${receipt.cancellation_reason}`}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold uppercase tracking-wide text-foreground">
                  Comprovante de Venda de Ingressos
                </h2>
                <p className="text-xs text-muted-foreground">
                  {SALE_TYPE_LABELS[receipt.sale_type]} · Data da venda:{" "}
                  {formatDateTimeBR(receipt.sold_at)}
                </p>
              </div>
              <Badge variant={receipt.status === "confirmed" ? "success" : "destructive"}>
                {SALE_STATUS_LABELS[receipt.status]}
              </Badge>
            </div>

            <Separator />

            {/* Dados do Espetaculo + Comprador */}
            <div className="grid gap-6 sm:grid-cols-2 text-sm">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Espetáculo
                </p>
                <p className="font-semibold text-base">{receipt.event_name}</p>
                <p className="text-muted-foreground">{receipt.school_display_name}</p>
                <p className="font-medium pt-1">{receipt.venue_name}</p>
                {receipt.venue_address && (
                  <p className="text-xs text-muted-foreground">{receipt.venue_address}</p>
                )}
                <p className="font-medium pt-1">
                  Data: {formatDateBR(receipt.event_date)} às {formatTimeBR(receipt.event_time)}
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Comprador e Pagamento
                </p>
                <p>
                  <span className="text-muted-foreground">Comprador: </span>
                  <span className="font-medium">{receipt.buyer_name || "Não informado"}</span>
                </p>
                {receipt.buyer_phone && (
                  <p>
                    <span className="text-muted-foreground">Telefone: </span>
                    <span>{receipt.buyer_phone}</span>
                  </p>
                )}
                {receipt.buyer_email && (
                  <p>
                    <span className="text-muted-foreground">E-mail: </span>
                    <span>{receipt.buyer_email}</span>
                  </p>
                )}
                <p className="pt-1">
                  <span className="text-muted-foreground">Pagamento: </span>
                  <span className="font-medium">
                    {PAYMENT_METHOD_LABELS[receipt.payment_method]} (
                    {PAYMENT_STATUS_LABELS[receipt.payment_status]})
                  </span>
                </p>
                <p>
                  <span className="text-muted-foreground">Atendimento: </span>
                  <span>{receipt.operator_name}</span>
                </p>
              </div>
            </div>

            <Separator />

            {/* Lista de Assentos */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Assentos ({receipt.items.length})
              </p>
              <div className="overflow-hidden rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">Piso</th>
                      <th className="px-3 py-2 text-left">Setor</th>
                      <th className="px-3 py-2 text-left">Fileira</th>
                      <th className="px-3 py-2 text-left">Assento</th>
                      <th className="px-3 py-2 text-right">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {receipt.items.map((item) => (
                      <tr key={item.sale_item_id}>
                        <td className="px-3 py-2">{item.floor_name}</td>
                        <td className="px-3 py-2">{item.sector_name}</td>
                        <td className="px-3 py-2 font-semibold">{item.row_label}</td>
                        <td className="px-3 py-2 font-semibold">{item.seat_number}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatCents(item.unit_price_cents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Total + Area QR Code preparada */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between pt-2">
              <div className="flex items-center gap-3">
                {qrDataUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrDataUrl}
                    alt={`QR Code do pedido ${receipt.order_number}`}
                    className="h-24 w-24 rounded-md border border-border p-1 bg-white"
                  />
                )}
                <div className="text-xs text-muted-foreground space-y-1 max-w-[240px]">
                  <p className="font-medium text-foreground">Identificador Digital</p>
                  <p>
                    Código preparado para futura validação por QR Code na entrada do teatro.
                  </p>
                  <p className="font-mono text-[11px]">{receipt.order_number}</p>
                </div>
              </div>

              <div className="space-y-1 sm:text-right">
                {receipt.discount_cents > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Subtotal: {formatCents(receipt.subtotal_cents)} · Desconto/Cortesia:{" "}
                    {formatCents(receipt.discount_cents)}
                  </p>
                )}
                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                  Valor Total
                </p>
                <p className="text-2xl font-bold tabular-nums text-primary">
                  {formatCents(receipt.total_cents)}
                </p>
              </div>
            </div>

            {receipt.receipt_footer && (
              <>
                <Separator />
                <p className="text-center text-xs text-muted-foreground">
                  {receipt.receipt_footer}
                </p>
              </>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}
