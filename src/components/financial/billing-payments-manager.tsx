"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Printer, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { refundBillingPaymentAction } from "@/actions/financial.actions";
import { formatCents, formatDateTimeBR, parseCurrencyInputToCents } from "@/lib/formatters";
import {
  BILLING_PAYMENT_METHOD_LABELS,
  BILLING_PAYMENT_STATUS_LABELS,
} from "@/lib/financial/engine";
import type { BillingPaymentListItem } from "@/types/financial";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function BillingPaymentsManager({
  payments,
  canManage,
}: {
  payments: BillingPaymentListItem[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [refundTarget, setRefundTarget] = useState<BillingPaymentListItem | null>(null);
  const [refundReais, setRefundReais] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [busy, setBusy] = useState(false);

  function openRefund(p: BillingPaymentListItem) {
    const remaining = Math.max(p.amount_cents - p.refunded_amount_cents, 0);
    setRefundTarget(p);
    setRefundReais((remaining / 100).toFixed(2).replace(".", ","));
    setRefundReason("");
  }

  async function handleRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTarget) return;
    setBusy(true);
    const res = await refundBillingPaymentAction({
      billing_payment_id: refundTarget.id,
      amount_cents: parseCurrencyInputToCents(refundReais),
      reason: refundReason,
    });
    setBusy(false);

    if (!res.success || !res.data) {
      toast.error(res.error ?? "Erro ao estornar pagamento.");
      return;
    }

    toast.success(
      `Estorno de ${formatCents(res.data.amount_cents)} concluído! Comprovante ${res.data.refund_receipt_number} emitido (recibo original preservado).`
    );
    setRefundTarget(null);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-0">
          {payments.length === 0 ? (
            <p className="py-14 text-center text-sm text-muted-foreground">
              Nenhum recebimento escolar registrado ainda. Faça baixas em{" "}
              <Link href="/admin/cobrancas" className="underline text-foreground font-medium">
                Cobranças
              </Link>
              .
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data / Recibo</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead>Cobranças Alocadas</TableHead>
                  <TableHead>Forma / Operador</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => {
                  const refundable = p.amount_cents - p.refunded_amount_cents;
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="text-xs whitespace-nowrap">
                        <div className="font-mono font-semibold">{p.receipt_number ?? "—"}</div>
                        <div className="text-muted-foreground">{formatDateTimeBR(p.paid_at)}</div>
                      </TableCell>
                      <TableCell className="text-xs font-medium">{p.guardian_name}</TableCell>
                      <TableCell className="text-xs">
                        <div className="space-y-0.5">
                          {p.allocations.map((al) => (
                            <div key={`${p.id}-${al.charge_id}`}>
                              <span className="font-mono">{al.charge_number}</span> ·{" "}
                              {al.student_name} ({formatCents(al.allocated_cents)})
                            </div>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div>{BILLING_PAYMENT_METHOD_LABELS[p.method]}</div>
                        <div className="text-muted-foreground">{p.operator_name}</div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            p.status === "confirmed"
                              ? "success"
                              : p.status === "refunded" || p.status === "cancelled"
                                ? "destructive"
                                : "warning"
                          }
                        >
                          {BILLING_PAYMENT_STATUS_LABELS[p.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        <div className="font-semibold text-emerald-700">
                          {formatCents(p.amount_cents)}
                        </div>
                        {p.refunded_amount_cents > 0 && (
                          <div className="text-red-700">
                            Estornado: {formatCents(p.refunded_amount_cents)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {p.receipt_id && (
                            <Button variant="outline" size="sm" asChild>
                              <Link href={`/admin/recibos/${p.receipt_id}`}>
                                <Printer className="h-3.5 w-3.5" />
                                Recibo
                              </Link>
                            </Button>
                          )}
                          {canManage && refundable > 0 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openRefund(p)}
                              className="text-destructive hover:text-destructive"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Estornar
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(refundTarget)} onOpenChange={(o) => !o && setRefundTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Estornar Pagamento {refundTarget?.receipt_number}</DialogTitle>
            <DialogDescription>
              O recibo original nunca é apagado. O sistema reverte o saldo nas cobranças e emite um
              comprovante de estorno vinculado.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRefund} className="space-y-3">
            <div className="space-y-1">
              <Label>Valor a estornar (R$) *</Label>
              <Input
                required
                value={refundReais}
                onChange={(e) => setRefundReais(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Motivo do estorno *</Label>
              <Input
                required
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Ex.: Pagamento registrado em duplicidade"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRefundTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" variant="destructive" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirmar Estorno
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
