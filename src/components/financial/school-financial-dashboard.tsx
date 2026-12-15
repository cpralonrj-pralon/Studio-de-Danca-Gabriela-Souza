"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  Info,
  Loader2,
  RefreshCw,
  Users,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { refreshOverdueChargesAction } from "@/actions/financial.actions";
import { formatCents, formatDateBR } from "@/lib/formatters";
import { BILLING_PAYMENT_METHOD_LABELS } from "@/lib/financial/engine";
import type {
  SchoolFinancialSummary,
  StudentFinancialPersonSummary,
} from "@/types/financial";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

const CHART_COLORS = ["#6D2842", "#2E7D6B", "#B8956A", "#3B5978", "#7E6B8F", "#8C5A3C"];

type DrilldownKind = "active" | "paying" | "delinquent" | "pending";

export function SchoolFinancialDashboard({
  summary,
  competenceMonth,
  canManage,
}: {
  summary: SchoolFinancialSummary;
  competenceMonth: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [drilldown, setDrilldown] = useState<DrilldownKind | null>(null);

  async function handleRefreshOverdue() {
    setRefreshing(true);
    const res = await refreshOverdueChargesAction();
    setRefreshing(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao atualizar atrasos.");
      return;
    }
    toast.success(`Atrasos, multas e juros recalculados (${res.data?.updated ?? 0} cobrança(s) atualizada(s)).`);
    router.refresh();
  }

  const drilldownConfig: Record<
    DrilldownKind,
    { title: string; subtitle: string; list: StudentFinancialPersonSummary[] }
  > = {
    active: {
      title: "Alunos Ativos",
      subtitle: "Alunos distintos com matrícula ativa na data atual.",
      list: summary.active_students_list,
    },
    paying: {
      title: "Alunos Pagantes",
      subtitle: "Alunos distintos com cobranças exigíveis totalmente quitadas no período.",
      list: summary.paying_students_list,
    },
    delinquent: {
      title: "Alunos Inadimplentes",
      subtitle: "Alunos distintos com ao menos uma cobrança vencida com saldo em aberto.",
      list: summary.delinquent_students_list,
    },
    pending: {
      title: "Alunos Pendentes",
      subtitle: "Alunos distintos com cobrança emitida a vencer/pendente (sem atraso).",
      list: summary.pending_students_list,
    },
  };

  const competenceChart = summary.by_competence.map((c) => ({
    competence: c.competence,
    previsto: Number((c.expected_cents / 100).toFixed(2)),
    recebido: Number((c.received_cents / 100).toFixed(2)),
    inadimplencia: c.delinquency_rate_percent,
  }));

  const modalityChart = summary.by_modality.map((m) => ({
    name: m.modality_name,
    recebido: Number((m.received_cents / 100).toFixed(2)),
    previsto: Number((m.expected_cents / 100).toFixed(2)),
  }));

  const typeChart = summary.by_charge_type.map((t) => ({
    name: t.type_name,
    valor: Number((t.received_cents / 100).toFixed(2)),
    expected: t.expected_cents,
    received: t.received_cents,
    count: t.count,
  }));

  return (
    <div className="space-y-6">
      {/* Filtro de competencia + acoes */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Competência:</span>
          <input
            type="month"
            value={competenceMonth}
            onChange={(e) => {
              const v = e.target.value;
              router.push(v ? `/admin/financeiro?competence=${v}` : "/admin/financeiro");
            }}
            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
          />
          {competenceMonth && (
            <Button variant="ghost" size="sm" asChild>
              <Link href="/admin/financeiro">Todo o período</Link>
            </Button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {canManage && (
            <Button variant="outline" size="sm" onClick={handleRefreshOverdue} disabled={refreshing}>
              {refreshing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Atualizar atrasos e juros
            </Button>
          )}
          <Button size="sm" asChild>
            <Link href="/admin/cobrancas">Gerenciar Cobranças</Link>
          </Button>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
        <Info className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
        <p>
          <strong>Separação contábil ativa:</strong> este painel consolida exclusivamente{" "}
          <strong>mensalidades, taxas de matrícula, eventos escolares e figurinos</strong>. As
          receitas de ingressos ficam isoladas em{" "}
          <Link href="/admin/bilheteria/financeiro" className="underline font-medium text-foreground">
            Financeiro da Bilheteria
          </Link>
          .
        </p>
      </div>

      {/* BLOCO 1: VALORES E COBRANCAS */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Indicadores de Cobranças e Valores
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <MetricCard
            title="Cobranças Geradas"
            value={formatCents(summary.total_generated_cents)}
            subtitle={`${summary.generated_charges_count} cobrança(s)`}
            icon={<CircleDollarSign className="h-4 w-4 text-primary" />}
          />
          <MetricCard
            title="Valores Recebidos"
            value={formatCents(summary.total_received_cents)}
            subtitle={`${summary.paid_charges_count} quitada(s) · Estornos: ${formatCents(summary.total_refunded_cents)}`}
            valueClass="text-emerald-700"
            icon={<Wallet className="h-4 w-4 text-emerald-700" />}
          />
          <MetricCard
            title="Valores a Receber"
            value={formatCents(summary.total_receivable_cents)}
            subtitle={`${summary.pending_charges_count + summary.overdue_charges_count} em aberto`}
            icon={<Clock className="h-4 w-4 text-primary" />}
          />
          <MetricCard
            title="Valores Pendentes"
            value={formatCents(summary.total_pending_cents)}
            subtitle={`${summary.pending_charges_count} cobrança(s) no prazo`}
            valueClass="text-amber-700"
            icon={<Clock className="h-4 w-4 text-amber-700" />}
          />
          <MetricCard
            title="Valores Vencidos"
            value={formatCents(summary.total_overdue_cents)}
            subtitle={`${summary.overdue_charges_count} cobrança(s) vencida(s)`}
            valueClass="text-red-700"
            icon={<AlertTriangle className="h-4 w-4 text-red-700" />}
          />
        </div>
      </section>

      {/* BLOCO 2: CONTAGEM DE ALUNOS (CADA ALUNO CONTADO 1 VEZ — CLICAVEL) */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Indicadores de Alunos (Contagem Única por Pessoa — Clique para Detalhar)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <MetricCard
            title="Alunos Ativos"
            value={String(summary.active_students_count)}
            subtitle="Com matrícula ativa"
            icon={<Users className="h-4 w-4 text-primary" />}
            onClick={() => setDrilldown("active")}
          />
          <MetricCard
            title="Alunos Pagantes"
            value={String(summary.paying_students_count)}
            subtitle="Cobranças exigíveis quitadas"
            valueClass="text-emerald-700"
            icon={<CheckCircle2 className="h-4 w-4 text-emerald-700" />}
            onClick={() => setDrilldown("paying")}
          />
          <MetricCard
            title="Alunos Pendentes"
            value={String(summary.pending_students_count)}
            subtitle="Em aberto sem atraso"
            valueClass="text-amber-700"
            icon={<Clock className="h-4 w-4 text-amber-700" />}
            onClick={() => setDrilldown("pending")}
          />
          <MetricCard
            title="Alunos Inadimplentes"
            value={String(summary.delinquent_students_count)}
            subtitle=">= 1 cobrança vencida"
            valueClass="text-red-700"
            icon={<AlertTriangle className="h-4 w-4 text-red-700" />}
            onClick={() => setDrilldown("delinquent")}
          />
          <MetricCard
            title="% Inadimplência"
            value={`${summary.delinquency_rate_percent}%`}
            subtitle="Inadimplentes / base de alunos"
            valueClass={summary.delinquency_rate_percent > 15 ? "text-red-700" : "text-foreground"}
            icon={<AlertTriangle className="h-4 w-4 text-primary" />}
          />
        </div>
      </section>

      {/* GRAFICOS ANALITICOS */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Previsto vs Recebido por Competência</CardTitle>
            <CardDescription>Comparação mensal em reais (R$)</CardDescription>
          </CardHeader>
          <CardContent className="h-[270px]">
            {competenceChart.length === 0 ? (
              <EmptyChart msg="Gere mensalidades ou cobranças para visualizar a evolução." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={competenceChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e2db" />
                  <XAxis dataKey="competence" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip
                    formatter={(val: number, name: string) => [
                      formatCents(Math.round(val * 100)),
                      name === "previsto" ? "Previsto" : "Recebido",
                    ]}
                  />
                  <Legend />
                  <Bar dataKey="previsto" name="Previsto" fill="#B8956A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="recebido" name="Recebido" fill="#6D2842" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Evolução da Inadimplência (%)</CardTitle>
            <CardDescription>Percentual vencido sobre o previsto por mês</CardDescription>
          </CardHeader>
          <CardContent className="h-[270px]">
            {competenceChart.length === 0 ? (
              <EmptyChart msg="Sem dados de competência registrados." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={competenceChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e2db" />
                  <XAxis dataKey="competence" tick={{ fontSize: 12 }} />
                  <YAxis unit="%" tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(val: number) => [`${val}%`, "Inadimplência"]} />
                  <Line
                    type="monotone"
                    dataKey="inadimplencia"
                    stroke="#C83232"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle>Receita por Modalidade</CardTitle>
            <CardDescription>Recebido vs previsto por modalidade de dança</CardDescription>
          </CardHeader>
          <CardContent className="h-[260px]">
            {modalityChart.length === 0 ? (
              <EmptyChart msg="Nenhuma receita por modalidade ainda." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={modalityChart} layout="vertical" margin={{ left: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e2db" />
                  <XAxis type="number" tick={{ fontSize: 12 }} />
                  <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(val: number) => [formatCents(Math.round(val * 100)), "Recebido"]} />
                  <Bar dataKey="recebido" fill="#2E7D6B" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle>Receita por Tipo de Cobrança e Forma de Pagamento</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 items-center">
            <div className="h-[220px]">
              {typeChart.length === 0 ? (
                <EmptyChart msg="Sem cobranças registradas." />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={typeChart}
                      dataKey="count"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {typeChart.map((entry, idx) => (
                        <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: number) => [`${val} cobrança(s)`, "Quantidade"]} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>

            <div className="space-y-2 text-xs">
              <p className="font-semibold uppercase text-muted-foreground">Por forma recebida</p>
              {summary.by_payment_method.length === 0 ? (
                <p className="text-muted-foreground">Nenhum recebimento confirmado.</p>
              ) : (
                summary.by_payment_method.map((pm) => (
                  <div
                    key={pm.method}
                    className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5"
                  >
                    <span>{BILLING_PAYMENT_METHOD_LABELS[pm.method]}</span>
                    <span className="font-semibold tabular-nums">
                      {formatCents(pm.amount_cents)} ({pm.count})
                    </span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* MODAL DRILL-DOWN DE PESSOAS */}
      <Dialog open={Boolean(drilldown)} onOpenChange={(o) => !o && setDrilldown(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[82vh] overflow-y-auto">
          {drilldown && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {drilldownConfig[drilldown].title} ({drilldownConfig[drilldown].list.length})
                </DialogTitle>
                <DialogDescription>{drilldownConfig[drilldown].subtitle}</DialogDescription>
              </DialogHeader>
              {drilldownConfig[drilldown].list.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Nenhum aluno nesta categoria.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Aluno</TableHead>
                      <TableHead>Resp. Financeiro</TableHead>
                      <TableHead className="text-right">Vencido</TableHead>
                      <TableHead className="text-right">Pendente</TableHead>
                      <TableHead className="text-right">Pago</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {drilldownConfig[drilldown].list.map((p) => (
                      <TableRow key={p.student_id}>
                        <TableCell className="font-medium text-xs">
                          <Link
                            href={`/admin/alunos/${p.student_id}`}
                            className="hover:underline"
                          >
                            {p.student_name}
                          </Link>
                          {p.oldest_overdue_date && (
                            <p className="text-[11px] text-red-700">
                              Atraso desde {formatDateBR(p.oldest_overdue_date)}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          <div>{p.guardian_name}</div>
                          <div>{p.guardian_whatsapp || p.guardian_email || ""}</div>
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {p.overdue_amount_cents > 0 ? (
                            <Badge variant="destructive">
                              {formatCents(p.overdue_amount_cents)} ({p.overdue_charges_count})
                            </Badge>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {p.pending_amount_cents > 0 ? formatCents(p.pending_amount_cents) : "—"}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums text-emerald-700 font-medium">
                          {formatCents(p.paid_amount_cents)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MetricCard({
  title,
  value,
  subtitle,
  icon,
  valueClass,
  onClick,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
  valueClass?: string;
  onClick?: () => void;
}) {
  return (
    <Card
      onClick={onClick}
      className={onClick ? "cursor-pointer transition-colors hover:border-primary/60" : undefined}
    >
      <CardContent className="p-4 space-y-1.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-muted-foreground">{title}</p>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-secondary">
            {icon}
          </div>
        </div>
        <p className={`text-xl font-bold tabular-nums ${valueClass ?? ""}`}>{value}</p>
        <p className="text-[11px] text-muted-foreground">{subtitle}</p>
      </CardContent>
    </Card>
  );
}

function EmptyChart({ msg }: { msg: string }) {
  return (
    <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
      {msg}
    </div>
  );
}
