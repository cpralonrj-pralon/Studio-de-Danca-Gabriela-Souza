import Link from "next/link";
import { Printer } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getBillingReceiptsList } from "@/lib/queries/financial";
import { formatCents, formatDateTimeBR } from "@/lib/formatters";
import { BILLING_PAYMENT_METHOD_LABELS } from "@/lib/financial/engine";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function BillingReceiptsPage() {
  const ctx = await requirePermission("billing:view");
  const res = await getBillingReceiptsList(ctx.school.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recibos Financeiros"
        description="Histórico imutável de recibos de pagamento e comprovantes de estorno em PDF."
      />

      {res.schemaMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0008_financial_billing.sql</code> no
          Supabase SQL Editor para ativar este módulo.
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {res.items.length === 0 ? (
            <p className="py-14 text-center text-sm text-muted-foreground">
              Nenhum recibo emitido ainda.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Número</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead>Forma</TableHead>
                  <TableHead>Emitido em</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="text-right">Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {res.items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs font-semibold">
                      {r.receipt_number}
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.kind === "refund" ? "destructive" : "success"}>
                        {r.kind === "refund" ? "Estorno" : "Pagamento"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{r.snapshot.guardian_name}</TableCell>
                    <TableCell className="text-xs">
                      {BILLING_PAYMENT_METHOD_LABELS[r.payment_method]}
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {formatDateTimeBR(r.issued_at)}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-xs">
                      {formatCents(r.amount_cents)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/admin/recibos/${r.id}`}>
                          <Printer className="h-3.5 w-3.5" />
                          Ver / PDF
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
