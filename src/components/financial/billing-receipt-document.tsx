"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Loader2, Mail, Printer } from "lucide-react";
import { toast } from "sonner";
import { sendBillingReceiptEmailAction } from "@/actions/financial.actions";
import { formatCents, formatDateTimeBR } from "@/lib/formatters";
import { BILLING_PAYMENT_METHOD_LABELS } from "@/lib/financial/engine";
import { buildBillingReceiptPdfDocument } from "@/lib/pdf/billing-receipt-pdf";
import { formatCpf } from "@/lib/school/formatters";
import type { BillingReceiptListItem } from "@/types/financial";
import { SchoolLogo } from "@/components/brand/school-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

export function BillingReceiptDocument({ receipt }: { receipt: BillingReceiptListItem }) {
  const snap = receipt.snapshot;
  const isRefund = receipt.kind === "refund";
  const [emailOpen, setEmailOpen] = useState(false);
  const [recipient, setRecipient] = useState(snap.guardian_email ?? "");
  const [sending, setSending] = useState(false);

  function handleDownloadPdf() {
    const doc = buildBillingReceiptPdfDocument(receipt);
    doc.save(`recibo-${receipt.receipt_number}.pdf`);
  }

  async function handleSendEmail(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    const res = await sendBillingReceiptEmailAction({
      receipt_id: receipt.id,
      recipient_email: recipient,
    });
    setSending(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao enviar recibo por e-mail.");
      return;
    }
    toast.success(`Recibo PDF enviado para ${res.data?.recipient}!`);
    setEmailOpen(false);
  }

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/recibos">
            <ArrowLeft className="h-4 w-4" />
            Voltar para Recibos
          </Link>
        </Button>

        <div className="flex flex-wrap gap-2">
          <Dialog open={emailOpen} onOpenChange={setEmailOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                <Mail className="h-4 w-4" />
                Enviar por e-mail
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Enviar Recibo {receipt.receipt_number}</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleSendEmail} className="space-y-3">
                <div className="space-y-1">
                  <Label>E-mail de destino *</Label>
                  <Input
                    type="email"
                    required
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                  />
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setEmailOpen(false)}>
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={sending}>
                    {sending && <Loader2 className="h-4 w-4 animate-spin" />}
                    Enviar PDF
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Button variant="outline" size="sm" onClick={handleDownloadPdf}>
            <Download className="h-4 w-4" />
            Baixar PDF
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Imprimir
          </Button>
        </div>
      </div>

      <article className="print-container rounded-xl border border-border bg-card shadow-sm overflow-hidden">
        <div
          className={`px-6 py-5 text-white flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between ${
            isRefund ? "bg-red-700" : "bg-primary"
          }`}
        >
          <div className="flex items-center gap-3">
            <SchoolLogo
              alt={snap.school_name}
              size={44}
              className="border-white/30"
            />
            <div>
              <h1 className="font-serif text-xl font-semibold">{snap.school_name}</h1>
              {snap.school_document && (
                <p className="text-xs opacity-85">CNPJ/CPF: {snap.school_document}</p>
              )}
            </div>
          </div>
          <div className="sm:text-right">
            <p className="text-xs uppercase opacity-80">
              {isRefund ? "Comprovante de Estorno" : "Recibo de Pagamento"}
            </p>
            <p className="text-lg font-bold font-mono">{receipt.receipt_number}</p>
          </div>
        </div>

        <div className="p-6 space-y-5 text-sm">
          {isRefund && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
              <strong>DOCUMENTO DE ESTORNO</strong> vinculado ao recibo original{" "}
              <strong>{snap.original_receipt_number ?? "—"}</strong>.
              {snap.refund_reason && ` Motivo: ${snap.refund_reason}`}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase text-muted-foreground">
                Responsável Pagador
              </p>
              <p className="font-semibold">{snap.guardian_name}</p>
              {snap.guardian_cpf && (
                <p className="text-xs text-muted-foreground">CPF: {formatCpf(snap.guardian_cpf)}</p>
              )}
              {snap.guardian_email && (
                <p className="text-xs text-muted-foreground">{snap.guardian_email}</p>
              )}
            </div>
            <div className="space-y-1 sm:text-right">
              <p className="text-xs font-semibold uppercase text-muted-foreground">
                Dados da Transação
              </p>
              <p>Forma: {BILLING_PAYMENT_METHOD_LABELS[receipt.payment_method]}</p>
              <p className="text-xs text-muted-foreground">
                Emitido em {formatDateTimeBR(receipt.issued_at)}
              </p>
              <Badge variant={isRefund ? "destructive" : "success"}>
                {isRefund ? "Estornado" : "Quitado"}
              </Badge>
            </div>
          </div>

          <Separator />

          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-xs">
              <thead className="bg-muted/60 uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left">Cobrança</th>
                  <th className="px-3 py-2 text-left">Aluno</th>
                  <th className="px-3 py-2 text-left">Descrição / Comp.</th>
                  <th className="px-3 py-2 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(snap.items ?? []).map((it) => (
                  <tr key={it.charge_id}>
                    <td className="px-3 py-2 font-mono font-medium">{it.charge_number}</td>
                    <td className="px-3 py-2">{it.student_name}</td>
                    <td className="px-3 py-2">
                      {it.description}
                      {it.competence_month ? ` (${it.competence_month})` : ""}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatCents(it.allocated_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-muted-foreground">
              {snap.notes ? `Obs.: ${snap.notes}` : ""}
            </span>
            <div className="text-right">
              <p className="text-xs uppercase text-muted-foreground">
                {isRefund ? "Total Estornado" : "Valor Total Recebido"}
              </p>
              <p
                className={`text-2xl font-bold tabular-nums ${
                  isRefund ? "text-red-700" : "text-primary"
                }`}
              >
                {formatCents(receipt.amount_cents)}
              </p>
            </div>
          </div>

          {receipt.receipt_footer && (
            <>
              <Separator />
              <p className="text-center text-xs text-muted-foreground">{receipt.receipt_footer}</p>
            </>
          )}
        </div>
      </article>
    </div>
  );
}
