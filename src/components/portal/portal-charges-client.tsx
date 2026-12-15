"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Copy, CreditCard, ExternalLink, QrCode } from "lucide-react";
import { toast } from "sonner";
import { createPortalOnlinePaymentAction } from "@/actions/portal.actions";
import { formatCents, formatDateBR } from "@/lib/formatters";
import type { PortalChargeItem } from "@/lib/queries/portal";
import { CHARGE_STATUS_LABELS } from "@/lib/financial/engine";
import type { ChargeStatus } from "@/types/financial";
import type {
  OnlinePaymentMethod,
  PaymentProviderConfig,
  PaymentTransaction,
} from "@/types/online-payments";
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

function statusVariant(status: string): "success" | "warning" | "destructive" | "secondary" {
  if (status === "paid") return "success";
  if (status === "overdue") return "destructive";
  if (status === "cancelled") return "secondary";
  return "warning";
}

export function PortalChargesClient({
  charges,
  activeProvider,
}: {
  charges: PortalChargeItem[];
  activeProvider: PaymentProviderConfig | null;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "open" | "overdue" | "paid">("all");
  const [payTarget, setPayTarget] = useState<PortalChargeItem | null>(null);
  const [method, setMethod] = useState<OnlinePaymentMethod>("pix");
  const [installments, setInstallments] = useState("1");
  const [busy, setBusy] = useState(false);
  const [generatedTx, setGeneratedTx] = useState<PaymentTransaction | null>(null);

  const filtered = charges.filter((c) => {
    if (filter === "open") return c.status !== "paid" && c.status !== "cancelled";
    if (filter === "overdue") return c.status === "overdue";
    if (filter === "paid") return c.status === "paid";
    return true;
  });

  async function handlePayOnline(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    setBusy(true);
    const res = await createPortalOnlinePaymentAction({
      charge_id: payTarget.id,
      method,
      installments: method === "credit_card" ? Number(installments) || 1 : 1,
    });
    setBusy(false);

    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    toast.success("Dados de pagamento online gerados com sucesso.");
    setPayTarget(null);
    setGeneratedTx(res.data);
    router.refresh();
  }

  function copyText(text: string, label: string) {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copiado!`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "Todas"],
            ["open", "Em aberto"],
            ["overdue", "Em atraso"],
            ["paid", "Pagas"],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            size="sm"
            variant={filter === key ? "default" : "outline"}
            onClick={() => setFilter(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Nenhuma cobrança encontrada neste filtro.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cobrança / Tipo</TableHead>
                  <TableHead>Aluno</TableHead>
                  <TableHead>Vencimento</TableHead>
                  <TableHead className="text-right">Valor / Saldo</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Pagamento</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((c) => {
                  const remaining = Math.max(c.final_amount_cents - c.paid_amount_cents, 0);
                  const payable = c.status !== "paid" && c.status !== "cancelled" && remaining > 0;
                  const existingPendingTx =
                    c.latest_transaction &&
                    ["created", "pending"].includes(c.latest_transaction.status) &&
                    (c.latest_transaction.pix_copy_paste || c.latest_transaction.checkout_url)
                      ? c.latest_transaction
                      : null;

                  return (
                    <TableRow key={c.id}>
                      <TableCell className="text-xs">
                        <p className="font-mono font-semibold">{c.charge_number}</p>
                        <p className="text-muted-foreground">
                          {c.charge_type_name} · {c.description}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs font-medium">{c.student_name}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {formatDateBR(c.due_date)}
                        {c.competence_month && (
                          <p className="text-muted-foreground">Ref. {c.competence_month}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        <p className="font-semibold">{formatCents(c.final_amount_cents)}</p>
                        {payable && remaining !== c.final_amount_cents && (
                          <p className="text-muted-foreground">Saldo: {formatCents(remaining)}</p>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(c.status)}>
                          {CHARGE_STATUS_LABELS[c.status as ChargeStatus] ?? c.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {existingPendingTx && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setGeneratedTx(existingPendingTx)}
                            >
                              <QrCode className="h-3.5 w-3.5" />
                              Ver PIX / Link
                            </Button>
                          )}
                          {payable && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setPayTarget(c);
                                setMethod(activeProvider?.pix_enabled !== false ? "pix" : "credit_card");
                                setInstallments("1");
                              }}
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              Pagar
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

      {/* MODAL PAGAR ONLINE */}
      <Dialog open={Boolean(payTarget)} onOpenChange={(o) => !o && setPayTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pagar Cobrança Online</DialogTitle>
            <DialogDescription>
              {payTarget
                ? `${payTarget.charge_number} — ${payTarget.description} · Saldo: ${formatCents(payTarget.final_amount_cents - payTarget.paid_amount_cents)}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePayOnline} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="portal-pay-method">Forma de pagamento</Label>
              <select
                id="portal-pay-method"
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={method}
                onChange={(e) => setMethod(e.target.value as OnlinePaymentMethod)}
              >
                <option value="pix">PIX (QR Code / Copia e Cola)</option>
                <option value="credit_card">Cartão de Crédito</option>
                <option value="debit_card">Cartão de Débito</option>
              </select>
            </div>
            {method === "credit_card" && (
              <div className="space-y-1.5">
                <Label htmlFor="portal-pay-inst">Parcelas</Label>
                <Input
                  id="portal-pay-inst"
                  type="number"
                  min={1}
                  max={activeProvider?.max_installments ?? 3}
                  value={installments}
                  onChange={(e) => setInstallments(e.target.value)}
                />
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Gerar Pagamento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL QR CODE / LINK */}
      <Dialog open={Boolean(generatedTx)} onOpenChange={(o) => !o && setGeneratedTx(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pagamento Online Gerado</DialogTitle>
            <DialogDescription>
              Após a compensação no banco, o recibo oficial será liberado automaticamente em
              Recibos.
            </DialogDescription>
          </DialogHeader>
          {generatedTx && (
            <div className="space-y-4">
              {generatedTx.pix_qr_code_base64 && (
                <div className="flex justify-center rounded-lg border bg-white p-4">
                  <Image
                    src={`data:image/png;base64,${generatedTx.pix_qr_code_base64}`}
                    alt="QR Code PIX"
                    width={220}
                    height={220}
                    unoptimized
                  />
                </div>
              )}
              {generatedTx.pix_copy_paste && (
                <div className="space-y-1.5">
                  <Label>PIX Copia e Cola</Label>
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={generatedTx.pix_copy_paste}
                      className="font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => copyText(generatedTx.pix_copy_paste ?? "", "Código PIX")}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
              {generatedTx.checkout_url && (
                <Button asChild className="w-full">
                  <a href={generatedTx.checkout_url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4" />
                    Abrir Página Segura de Pagamento
                  </a>
                </Button>
              )}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setGeneratedTx(null)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
