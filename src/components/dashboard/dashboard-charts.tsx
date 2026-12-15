"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCents, formatDateBR, PAYMENT_METHOD_LABELS } from "@/lib/formatters";
import type { FinancialSummary } from "@/lib/queries/analytics-calculations";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const CHART_COLORS = ["#6D2842", "#B8956A", "#3B5978", "#2E7D6B", "#7E6B8F", "#8C5A3C"];

export function DashboardCharts({ finance }: { finance: FinancialSummary }) {
  const byDayData = finance.by_day.map((d) => ({
    label: formatDateBR(d.day).slice(0, 5),
    vendas: d.sales_count,
    valor: Number((d.revenue_cents / 100).toFixed(2)),
  }));

  const byFloorData = finance.by_floor.map((f) => ({
    name: f.floor_name,
    ingressos: f.tickets_count,
    valor: Number((f.revenue_cents / 100).toFixed(2)),
  }));

  const byPaymentData = finance.by_payment_method.map((p) => ({
    name: PAYMENT_METHOD_LABELS[p.method],
    quantidade: p.count,
    valor: Number((p.amount_cents / 100).toFixed(2)),
    amount_cents: p.amount_cents,
  }));

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Vendas por dia */}
      <Card className="lg:col-span-6">
        <CardHeader>
          <CardTitle>Vendas por Dia</CardTitle>
          <CardDescription>Faturamento diário efetivamente registrado (R$)</CardDescription>
        </CardHeader>
        <CardContent className="h-[270px]">
          {byDayData.length === 0 ? (
            <EmptyChart message="Ainda não há vendas registradas para exibir o gráfico diário." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byDayData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e2db" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  formatter={(value: number, name: string) =>
                    name === "valor"
                      ? [formatCents(Math.round(value * 100)), "Recebido"]
                      : [value, "Pedidos"]
                  }
                />
                <Bar dataKey="valor" fill="#6D2842" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Vendas por piso */}
      <Card className="lg:col-span-6">
        <CardHeader>
          <CardTitle>Vendas por Piso</CardTitle>
          <CardDescription>Ingressos confirmados por ambiente (Plateia / Balcão)</CardDescription>
        </CardHeader>
        <CardContent className="h-[270px]">
          {byFloorData.length === 0 ? (
            <EmptyChart message="Ainda não há ingressos vendidos por piso." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byFloorData} layout="vertical" margin={{ left: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e2db" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                <YAxis type="category" dataKey="name" width={135} tick={{ fontSize: 12 }} />
                <Tooltip formatter={(value: number) => [value, "Ingressos"]} />
                <Bar dataKey="ingressos" fill="#B8956A" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Vendas por forma de pagamento */}
      <Card className="lg:col-span-12">
        <CardHeader>
          <CardTitle>Vendas por Forma de Pagamento</CardTitle>
          <CardDescription>Distribuição real dos pedidos confirmados</CardDescription>
        </CardHeader>
        <CardContent>
          {byPaymentData.length === 0 ? (
            <div className="h-[220px]">
              <EmptyChart message="Nenhuma venda confirmada registrada até o momento." />
            </div>
          ) : (
            <div className="grid gap-6 md:grid-cols-2 items-center">
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={byPaymentData}
                      dataKey="quantidade"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={88}
                      paddingAngle={3}
                    >
                      {byPaymentData.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={CHART_COLORS[idx % CHART_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: number) => [`${value} pedido(s)`, "Quantidade"]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2.5">
                {byPaymentData.map((item, idx) => (
                  <div
                    key={item.name}
                    className="flex items-center justify-between rounded-lg border border-border px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      <span className="font-medium">{item.name}</span>
                    </div>
                    <div className="text-right">
                      <span className="font-semibold tabular-nums">
                        {formatCents(item.amount_cents)}
                      </span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        ({item.quantidade} pedido{item.quantidade === 1 ? "" : "s"})
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
      {message}
    </div>
  );
}
