"use client";

import { useState } from "react";
import { Download, Eye } from "lucide-react";
import { formatCents, formatDateTimeBR } from "@/lib/formatters";
import { generateBillingReceiptPdfBuffer } from "@/lib/pdf/billing-receipt-pdf";
import { BILLING_PAYMENT_METHOD_LABELS } from "@/lib/financial/engine";
import type { BillingReceiptListItem } from "@/types/financial";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function PortalReceiptsClient({ receipts }: { receipts: BillingReceiptListItem[] }) {
  const [viewing, setViewing] = useState<BillingReceiptListItem | null>(null);

  function handleDownloadPdf(receipt: BillingReceiptListItem) {
    const buffer = generateBillingReceiptPdfBuffer(receipt);
    const bytes = new Uint8Array(buffer);
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `recibo-${receipt.receipt_number}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <Card>
        <CardContent className="p-0">
          {receipts.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Nenhum recibo emitido ainda.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Número</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Data de Emissão</TableHead>
                  <TableHead>Forma</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {receipts.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs font-semibold">
                      {r.receipt_number}
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.kind === "refund" ? "destructive" : "success"}>
                        {r.kind === "refund" ? "Estorno" : "Pagamento"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTimeBR(r.issued_at)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {BILLING_PAYMENT_METHOD_LABELS[r.payment_method] ?? r.payment_method}
                    </TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums">
                      {formatCents(r.amount_cents)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setViewing(r)}>
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleDownloadPdf(r)}>
                          <Download className="h-3.5 w-3.5" />
                          PDF
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(viewing)} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Recibo {viewing?.receipt_number}</DialogTitle>
          </DialogHeader>
          {viewing && (
            <div className="space-y-3 text-xs">
              <div className="rounded-md border p-3 space-y-1">
                <p className="font-semibold text-sm">{viewing.snapshot.school_name}</p>
                {viewing.snapshot.school_document && (
                  <p className="text-muted-foreground">
                    CNPJ/CPF: {viewing.snapshot.school_document}
                  </p>
                )}
                <p>
                  Pagador: <strong>{viewing.snapshot.guardian_name}</strong>
                </p>
                <p>
                  Valor: <strong>{formatCents(viewing.amount_cents)}</strong> · Forma:{" "}
                  {BILLING_PAYMENT_METHOD_LABELS[viewing.payment_method] ?? viewing.payment_method}
                </p>
                <p>Emitido em: {formatDateTimeBR(viewing.issued_at)}</p>
              </div>
              {Array.isArray(viewing.snapshot.items) && viewing.snapshot.items.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold">Itens quitados:</p>
                  {viewing.snapshot.items.map((item, idx) => (
                    <div
                      key={`${item.charge_id}-${idx}`}
                      className="flex justify-between rounded border px-2.5 py-1.5"
                    >
                      <span>
                        {item.charge_number} · {item.student_name} — {item.description}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatCents(item.allocated_cents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex justify-end">
                <Button size="sm" onClick={() => handleDownloadPdf(viewing)}>
                  <Download className="h-4 w-4" />
                  Baixar PDF
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
