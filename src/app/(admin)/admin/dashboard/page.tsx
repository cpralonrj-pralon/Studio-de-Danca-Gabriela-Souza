import Link from "next/link";
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  ClipboardCheck,
  Clock,
  FileCheck2,
  Globe,
  GraduationCap,
  Lock,
  ShoppingBag,
  Ticket,
  Users,
  Wallet,
} from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import {
  getDashboardAndFinanceData,
  type DashboardPeriod,
} from "@/lib/queries/analytics";
import { getSchoolDashboardStats } from "@/lib/queries/school";
import { getSchoolFinancialDashboardData } from "@/lib/queries/financial";
import { getWebsiteDashboardMetrics } from "@/lib/queries/website";
import { formatCents } from "@/lib/formatters";
import { PageHeader } from "@/components/layout/page-header";
import { DashboardCharts } from "@/components/dashboard/dashboard-charts";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const PERIOD_OPTIONS: Array<{ value: DashboardPeriod; label: string }> = [
  { value: "all", label: "Todo o período" },
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "90d", label: "90 dias" },
];

function parsePeriod(raw?: string): DashboardPeriod {
  if (raw === "7d" || raw === "30d" || raw === "90d" || raw === "all") return raw;
  return "all";
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string; period?: string; error?: string }>;
}) {
  const { eventId, period: rawPeriod, error } = await searchParams;
  const period = parsePeriod(rawPeriod);
  const ctx = await requirePermission("dashboard:view");
  const [snapshot, schoolStats, schoolFinance, websiteMetrics] = await Promise.all([
    getDashboardAndFinanceData(ctx.school.id, eventId, period),
    hasPermission(ctx.user.role, "students:view")
      ? getSchoolDashboardStats(ctx.school.id, period)
      : Promise.resolve(null),
    hasPermission(ctx.user.role, "billing:view")
      ? getSchoolFinancialDashboardData(ctx.school.id)
      : Promise.resolve(null),
    hasPermission(ctx.user.role, "website:view")
      ? getWebsiteDashboardMetrics(ctx.school.id)
      : Promise.resolve(null),
  ]);

  function buildFilterHref(next: { eventId?: string; period?: DashboardPeriod }) {
    const params = new URLSearchParams();
    if (next.eventId) params.set("eventId", next.eventId);
    if (next.period && next.period !== "all") params.set("period", next.period);
    const qs = params.toString();
    return `/admin/dashboard${qs ? `?${qs}` : ""}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Central"
        description="Indicadores em tempo real calculados diretamente do PostgreSQL (fuso America/Sao_Paulo)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {hasPermission(ctx.user.role, "box_office:sell") && (
              <Button asChild>
                <Link href="/admin/bilheteria">
                  <Ticket className="h-4 w-4" />
                  Abrir Bilheteria
                </Link>
              </Button>
            )}
          </div>
        }
      />

      {error === "acesso_negado" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Seu perfil não possui permissão para acessar o módulo solicitado.
        </div>
      )}

      {/* Barra de Filtros: Periodo + Espetaculo */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-muted-foreground">Período:</span>
          {PERIOD_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              variant={period === opt.value ? "secondary" : "outline"}
              size="sm"
              asChild
            >
              <Link href={buildFilterHref({ eventId, period: opt.value })}>{opt.label}</Link>
            </Button>
          ))}
        </div>

        {snapshot.events.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-muted-foreground">Espetáculo:</span>
            <Button variant={!eventId ? "secondary" : "outline"} size="sm" asChild>
              <Link href={buildFilterHref({ period })}>Todos</Link>
            </Button>
            {snapshot.events.slice(0, 3).map((ev) => (
              <Button
                key={ev.id}
                variant={eventId === ev.id ? "secondary" : "outline"}
                size="sm"
                asChild
              >
                <Link
                  href={buildFilterHref({ eventId: ev.id, period })}
                  className="max-w-[180px] truncate"
                >
                  {ev.name}
                </Link>
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* Bloco Gestao Escolar (Fase 2) */}
      {schoolStats && schoolStats.available && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Gestão Escolar
            </h2>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/admin/alunos">Ver alunos e matrículas</Link>
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              title="Alunos Ativos"
              value={String(schoolStats.active_students_count)}
              subtitle={`Total cadastrados: ${schoolStats.total_students_count}`}
              icon={<GraduationCap className="h-4 w-4 text-primary" />}
            />
            <KpiCard
              title="Matrículas no Período"
              value={String(schoolStats.new_enrollments_count)}
              subtitle={`Ativas atualmente: ${schoolStats.active_enrollments_count}`}
              icon={<FileCheck2 className="h-4 w-4 text-primary" />}
            />
            <KpiCard
              title="Ocupação das Turmas"
              value={
                schoolStats.total_class_capacity > 0
                  ? `${Math.round((schoolStats.total_class_occupied / schoolStats.total_class_capacity) * 100)}%`
                  : "0%"
              }
              subtitle={`${schoolStats.total_class_occupied} / ${schoolStats.total_class_capacity} vagas em ${schoolStats.classes_count} turma(s)`}
              icon={<BookOpen className="h-4 w-4 text-emerald-700" />}
            />
            <KpiCard
              title="Taxa de Frequência"
              value={
                schoolStats.attendance_rate_percent !== null
                  ? `${schoolStats.attendance_rate_percent}%`
                  : "—"
              }
              subtitle={
                schoolStats.by_modality.length > 0
                  ? `${schoolStats.by_modality.length} modalidade(s) com alunos`
                  : "Sem chamadas no período"
              }
              icon={<ClipboardCheck className="h-4 w-4 text-primary" />}
            />
          </div>

          {schoolStats.by_modality.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs">
              <span className="font-semibold uppercase tracking-wider text-muted-foreground mr-1">
                Alunos por modalidade:
              </span>
              {schoolStats.by_modality.map((m) => (
                <span
                  key={m.modality_id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 font-medium"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: m.color }}
                  />
                  {m.modality_name}: <strong>{m.students_count}</strong>
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Bloco Financeiro Escolar (Fase 3 — separado da Bilheteria) */}
      {schoolFinance && schoolFinance.available && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Financeiro Escolar (Mensalidades, Eventos &amp; Figurinos)
            </h2>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/admin/financeiro">Abrir painel financeiro escolar</Link>
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              title="Mensalidades Recebidas"
              value={formatCents(schoolFinance.summary.total_received_cents)}
              subtitle={`${schoolFinance.summary.paid_charges_count} cobrança(s) quitada(s)`}
              icon={<Wallet className="h-4 w-4 text-emerald-700" />}
            />
            <KpiCard
              title="Cobranças Pendentes"
              value={formatCents(schoolFinance.summary.total_pending_cents)}
              subtitle={`${schoolFinance.summary.pending_charges_count} título(s) no prazo`}
              icon={<Clock className="h-4 w-4 text-amber-700" />}
            />
            <KpiCard
              title="Cobranças Vencidas"
              value={formatCents(schoolFinance.summary.total_overdue_cents)}
              subtitle={`${schoolFinance.summary.overdue_charges_count} título(s) vencido(s)`}
              icon={<AlertTriangle className="h-4 w-4 text-red-700" />}
            />
            <KpiCard
              title="Inadimplência (Pessoas)"
              value={`${schoolFinance.summary.delinquency_rate_percent}%`}
              subtitle={`Pagantes: ${schoolFinance.summary.paying_students_count} · Inadimplentes: ${schoolFinance.summary.delinquent_students_count}`}
              icon={<Users className="h-4 w-4 text-primary" />}
            />
          </div>
        </section>
      )}

      {/* Bloco Website & Captação (Fase 6) */}
      {websiteMetrics && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Website &amp; Captação de Leads
            </h2>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/admin/website">Gerenciar website e leads</Link>
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              title="Leads Captados"
              value={String(websiteMetrics.totalLeads)}
              subtitle={`Pré-matrículas: ${websiteMetrics.preEnrollmentLeads}`}
              icon={<Globe className="h-4 w-4 text-primary" />}
            />
            <KpiCard
              title="Aulas Experimentais"
              value={String(websiteMetrics.trialClassLeads)}
              subtitle="Solicitadas / agendadas pelo site"
              icon={<CalendarDays className="h-4 w-4 text-primary" />}
            />
            <KpiCard
              title="Convertidos em Alunos"
              value={String(websiteMetrics.convertedLeads)}
              subtitle="Matrículas originadas do site"
              icon={<GraduationCap className="h-4 w-4 text-emerald-700" />}
            />
            <KpiCard
              title="Taxa de Conversão"
              value={`${websiteMetrics.conversionRatePercent}%`}
              subtitle="Leads convertidos sobre o total"
              icon={<CheckCircle2 className="h-4 w-4 text-emerald-700" />}
            />
          </div>
        </section>
      )}

      {/* Bloco Bilheteria Digital */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Bilheteria Digital &amp; Espetáculos
            </h2>
          </div>
          {hasPermission(ctx.user.role, "finance:view") && (
            <Button variant="ghost" size="sm" asChild>
              <Link href="/admin/bilheteria/financeiro">Ver financeiro da bilheteria</Link>
            </Button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            title="Espetáculos Cadastrados"
            value={String(snapshot.eventsCount)}
            icon={<CalendarDays className="h-4 w-4 text-primary" />}
          />
          <KpiCard
            title="Ingressos Totais"
            value={String(snapshot.seatCounts.total)}
            subtitle={`Disponíveis: ${snapshot.seatCounts.available}`}
            icon={<Users className="h-4 w-4 text-primary" />}
          />
          <KpiCard
            title="Ingressos Vendidos"
            value={String(snapshot.seatCounts.sold)}
            subtitle={
              snapshot.seatCounts.total > 0
                ? `${Math.round((snapshot.seatCounts.sold / snapshot.seatCounts.total) * 100)}% de ocupação`
                : "Sem assentos vinculados"
            }
            icon={<CheckCircle2 className="h-4 w-4 text-emerald-700" />}
          />
          <KpiCard
            title="Ingressos Bloqueados"
            value={String(snapshot.seatCounts.blocked)}
            subtitle={`Reservados: ${snapshot.seatCounts.reserved}`}
            icon={<Lock className="h-4 w-4 text-red-700" />}
          />

          <KpiCard
            title="Receita de Bilheteria (Recebida)"
            value={formatCents(snapshot.finance.total_received_cents)}
            subtitle={`Bruto: ${formatCents(snapshot.finance.gross_billed_cents)}`}
            icon={<CircleDollarSign className="h-4 w-4 text-primary" />}
          />
          <KpiCard
            title="Vendas Realizadas Hoje"
            value={String(snapshot.finance.today_sales_count)}
            subtitle={formatCents(snapshot.finance.today_received_cents)}
            icon={<ShoppingBag className="h-4 w-4 text-primary" />}
          />
          <KpiCard
            title="Pedidos Confirmados"
            value={String(snapshot.finance.confirmed_sales_count)}
            subtitle={`Cancelados: ${snapshot.finance.cancelled_sales_count}`}
            icon={<Ticket className="h-4 w-4 text-primary" />}
          />
          <KpiCard
            title="Cortesias Emitidas"
            value={String(snapshot.finance.complimentary_count)}
            subtitle={`Ref.: ${formatCents(snapshot.finance.complimentary_reference_cents)}`}
            icon={<Ticket className="h-4 w-4 text-amber-700" />}
          />
        </div>
      </section>

      {/* Graficos Reais */}
      <DashboardCharts finance={snapshot.finance} />
    </div>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  icon,
}: {
  title: string;
  value: string;
  subtitle?: string;
  icon: React.ReactNode;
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
        <p className="text-2xl font-bold tracking-tight tabular-nums">{value}</p>
        {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
      </CardContent>
    </Card>
  );
}
