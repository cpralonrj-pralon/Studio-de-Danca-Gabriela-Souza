import Link from "next/link";
import { Ban, CircleDollarSign, Gift, Info, ReceiptText, Wallet } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getDashboardAndFinanceData } from "@/lib/queries/analytics";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  formatCents,
  formatDateTimeBR,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
} from "@/lib/formatters";
import type { PaymentMethod, PaymentStatus } from "@/types/domain";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string }>;
}) {
  const { eventId } = await searchParams;
  const ctx = await requirePermission("finance:view");
  const supabase = await createServerSupabaseClient();

  const [snapshot, { data: recentPayments }] = await Promise.all([
    getDashboardAndFinanceData(ctx.school.id, eventId),
    supabase
      .from("payments")
      .select("id, method, amount_cents, status, paid_at, refunded_at, sales!inner(id, order_number, event_id, events!inner(name))")
      .eq("school_id", ctx.school.id)
      .order("paid_at", { ascending: false })
      .limit(50),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const paymentsList = (recentPayments ?? []).filter((p: any) => {
    if (!eventId) return true;
    const s = Array.isArray(p.sales) ? p.sales[0] : p.sales;
    return s?.event_id === eventId;
  });

  const { finance } = snapshot;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financeiro da Bilheteria"
        description="Consolidação exclusiva de ingressos (faturamento bruto, recebidos, estornos e cortesias — separado das mensalidades escolares)."
        actions={
          <div className="flex flex-wrap gap-1.5">
            <Button variant={!eventId ? "secondary" : "outline"} size="sm" asChild>
              <Link href="/admin/bilheteria/financeiro">Todos os espetáculos</Link>
            </Button>
            {snapshot.events.slice(0, 3).map((ev) => (
              <Button
                key={ev.id}
                variant={eventId === ev.id ? "secondary" : "outline"}
                size="sm"
                asChild
              >
                <Link href={`/admin/bilheteria/financeiro?eventId=${ev.id}`}>{ev.name}</Link>
              </Button>
            ))}
          </div>
        }
      />

      <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/50 px-4 py-3 text-xs text-muted-foreground">
        <Info className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
        <p>
          <strong>Nota contábil:</strong> os valores abaixo refletem exclusivamente{" "}
          <strong>faturamento bruto, recebimentos, cancelamentos/estornos e cortesias</strong>{" "}
          registrados no sistema. Este módulo não calcula lucro (pois não inclui despesas do
          teatro, produção ou fornecedores).
        </p>
      </div>

      {/* Resumo Financeiro */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <FinanceCard
          title="Faturamento Bruto"
          value={formatCents(finance.gross_billed_cents)}
          subtitle="Soma nominal das vendas pagas confirmadas"
          icon={<CircleDollarSign className="h-4 w-4 text-primary" />}
        />
        <FinanceCard
          title="Total Recebido"
          value={formatCents(finance.total_received_cents)}
          subtitle={`${finance.confirmed_sales_count} pedido(s) confirmado(s)`}
          icon={<Wallet className="h-4 w-4 text-emerald-700" />}
          valueClass="text-emerald-700"
        />
        <FinanceCard
          title="Total Cancelado / Estornado"
          value={formatCents(finance.total_cancelled_cents)}
          subtitle={`${finance.cancelled_sales_count} pedido(s) cancelado(s)`}
          icon={<Ban className="h-4 w-4 text-red-700" />}
          valueClass="text-red-700"
        />
        <FinanceCard
          title="Total de Cortesias"
          value={`${finance.complimentary_count} ingresso(s)`}
          subtitle={`Valor de ref.: ${formatCents(finance.complimentary_reference_cents)}`}
          icon={<Gift className="h-4 w-4 text-amber-700" />}
        />
      </div>

      {/* Quebra por Forma de Pagamento e por Piso */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recebimentos por Forma de Pagamento</CardTitle>
            <CardDescription>Pedidos confirmados agrupados pelo meio de pagamento</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {finance.by_payment_method.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">
                Nenhum recebimento registrado.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Forma de Pagamento</TableHead>
                    <TableHead className="text-right">Pedidos</TableHead>
                    <TableHead className="text-right">Valor Recebido</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {finance.by_payment_method.map((row) => (
                    <TableRow key={row.method}>
                      <TableCell className="font-medium">
                        {PAYMENT_METHOD_LABELS[row.method]}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{row.count}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCents(row.amount_cents)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Vendas por Piso</CardTitle>
            <CardDescription>Desempenho por ambiente do teatro (Plateia / Balcão)</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {finance.by_floor.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">
                Nenhuma venda por piso registrada.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Piso</TableHead>
                    <TableHead className="text-right">Ingressos</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {finance.by_floor.map((fl) => (
                    <TableRow key={fl.floor_name}>
                      <TableCell className="font-medium">{fl.floor_name}</TableCell>
                      <TableCell className="text-right tabular-nums">{fl.tickets_count}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCents(fl.revenue_cents)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Vendas por Espetaculo */}
      <Card>
        <CardHeader>
          <CardTitle>Vendas por Espetáculo</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {finance.by_event.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground text-center">
              Nenhuma movimentação financeira por espetáculo ainda.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Espetáculo</TableHead>
                  <TableHead className="text-right">Pedidos</TableHead>
                  <TableHead className="text-right">Ingressos Ativos</TableHead>
                  <TableHead className="text-right">Cortesias</TableHead>
                  <TableHead className="text-right">Total Recebido</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {finance.by_event.map((ev) => (
                  <TableRow key={ev.event_id}>
                    <TableCell className="font-medium">{ev.event_name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {ev.confirmed_sales_count}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{ev.tickets_count}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {ev.complimentary_count}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatCents(ev.received_cents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Extrato de Pagamentos e Estornos */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ReceiptText className="h-4 w-4 text-primary" />
            Extrato Recente de Pagamentos e Estornos
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {paymentsList.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground text-center">
              Nenhum pagamento registrado.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pedido</TableHead>
                  <TableHead>Espetáculo</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Forma</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {paymentsList.map((p: any) => {
                  const s = Array.isArray(p.sales) ? p.sales[0] : p.sales;
                  const ev = s ? (Array.isArray(s.events) ? s.events[0] : s.events) : null;
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="font-semibold">
                        <Link href={`/admin/vendas/${s?.id}`} className="hover:underline">
                          {s?.order_number ?? "—"}
                        </Link>
                      </TableCell>
                      <TableCell>{ev?.name ?? "—"}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {formatDateTimeBR(p.paid_at)}
                      </TableCell>
                      <TableCell>{PAYMENT_METHOD_LABELS[p.method as PaymentMethod]}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            p.status === "paid"
                              ? "success"
                              : p.status === "refunded" || p.status === "cancelled"
                                ? "destructive"
                                : "warning"
                          }
                        >
                          {PAYMENT_STATUS_LABELS[p.status as PaymentStatus]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCents(p.amount_cents)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function FinanceCard({
  title,
  value,
  subtitle,
  icon,
  valueClass,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
  valueClass?: string;
}) {
  return (
    <Card>
      <CardContent className="p-5 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-muted-foreground">{title}</p>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-secondary">
            {icon}
          </div>
        </div>
        <p className={`text-2xl font-bold tabular-nums ${valueClass ?? ""}`}>{value}</p>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </CardContent>
    </Card>
  );
}
