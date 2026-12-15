import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarClock,
  CheckSquare,
  GraduationCap,
  ShoppingCart,
  Sparkles,
  Ticket,
  Users,
  Wallet,
} from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { EVENT_STATUS_LABELS, formatCents, formatDateBR, formatTimeBR } from "@/lib/formatters";
import { ATTENDANCE_STATUS_META } from "@/lib/portal/helpers";
import { getPortalDataBundle } from "@/lib/queries/portal";
import { WEEKDAY_FULL_LABELS } from "@/lib/school/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PortalHomePage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  const openCharges = bundle.charges
    .filter((c) => c.status !== "paid" && c.status !== "cancelled")
    .slice(0, 4);

  return (
    <div className="space-y-6">
      {/* Saudação personalizada + atalho para Bilheteria */}
      <div className="flex flex-col gap-4 rounded-2xl border border-blue-100 bg-gradient-to-r from-[#0b2454] to-[#1d4ed8] p-6 text-white shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-wider text-blue-200">
            {ctx.school.name} · Portal do Responsável
          </p>
          <h1 className="font-serif text-2xl font-bold tracking-tight sm:text-3xl">
            Olá, {bundle.guardian?.full_name ?? ctx.user.full_name}
          </h1>
          <p className="text-sm text-blue-100/90">
            Acompanhe sua família, aulas, frequência, mensalidades, comunicados e ingressos dos
            espetáculos em um só lugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            asChild
            className="bg-white text-[#0b2454] hover:bg-blue-50"
          >
            <Link href="/portal/comprar-ingressos">
              <ShoppingCart className="h-4 w-4" />
              Comprar Ingressos
            </Link>
          </Button>
          <Button
            variant="outline"
            asChild
            className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
          >
            <Link href="/portal/familia">
              <Users className="h-4 w-4" />
              Minha Família
            </Link>
          </Button>
        </div>
      </div>

      {!bundle.guardian && (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardContent className="p-4 text-sm text-amber-950">
            Sua conta de acesso ainda não foi vinculada a um cadastro de responsável na secretaria.
            Solicite à secretaria da escola o vínculo do seu e-mail no cadastro de responsáveis.
          </CardContent>
        </Card>
      )}

      {bundle.summary.overdueChargesCount > 0 && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 text-destructive" />
              <div className="text-sm">
                <p className="font-semibold text-destructive">
                  Você possui {bundle.summary.overdueChargesCount} cobrança(s) em atraso (
                  {formatCents(bundle.summary.overdueAmountCents)})
                </p>
                <p className="text-xs text-muted-foreground">
                  Acesse Financeiro / Cobranças para consultar os valores atualizados ou realizar o
                  pagamento online.
                </p>
              </div>
            </div>
            <Button size="sm" variant="destructive" asChild>
              <Link href="/portal/cobrancas">
                Regularizar agora
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* KPIs Consolidados */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <GraduationCap className="h-3.5 w-3.5 text-blue-700" /> Alunos Vinculados
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{bundle.summary.studentsCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {bundle.summary.activeEnrollmentsCount} matrícula(s) ativa(s) ·{" "}
            <Link href="/portal/familia" className="font-medium text-blue-700 hover:underline">
              Ver família →
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <CheckSquare className="h-3.5 w-3.5 text-blue-700" /> Frequência Geral
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {bundle.attendanceStats.attendanceRatePercent !== null
                ? `${bundle.attendanceStats.attendanceRatePercent}%`
                : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {bundle.attendanceStats.present} presença(s) em {bundle.attendanceStats.effectiveLessons}{" "}
            aula(s) ·{" "}
            <Link href="/portal/frequencia" className="font-medium text-blue-700 hover:underline">
              Detalhes →
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-blue-700" /> Financeiro em Aberto
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatCents(bundle.summary.openAmountCents)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {bundle.summary.openChargesCount} cobrança(s) ·{" "}
            <Link href="/portal/financeiro" className="font-medium text-blue-700 hover:underline">
              Abrir financeiro →
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Ticket className="h-3.5 w-3.5 text-blue-700" /> Espetáculos & Ingressos
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {bundle.summary.ticketsCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {bundle.summary.upcomingEventsCount} espetáculo(s) ativo(s) ·{" "}
            <Link
              href="/portal/meus-ingressos"
              className="font-medium text-blue-700 hover:underline"
            >
              Meus ingressos →
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Linha Principal: Próximas Aulas + Próximos Espetáculos */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarClock className="h-4 w-4 text-blue-700" />
                Próximas Aulas da Semana
              </CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/portal/turmas">Grade completa</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {bundle.upcomingClasses.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nenhuma turma com horário cadastrado para seus alunos ainda.
              </p>
            ) : (
              <div className="space-y-2">
                {bundle.upcomingClasses.slice(0, 5).map((slot, idx) => (
                  <div
                    key={`${slot.class_id}-${slot.day_of_week}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {slot.student_name} · {slot.modality_name}
                      </p>
                      <p className="text-muted-foreground">
                        {slot.class_name}
                        {slot.teacher_name ? ` · Prof. ${slot.teacher_name}` : ""}
                        {slot.room ? ` · Sala ${slot.room}` : ""}
                      </p>
                    </div>
                    <Badge variant={slot.days_until === 0 ? "default" : "outline"}>
                      {slot.days_until === 0
                        ? "Hoje"
                        : WEEKDAY_FULL_LABELS[slot.day_of_week] ?? `Dia ${slot.day_of_week}`}{" "}
                      · {slot.start_time.slice(0, 5)}–{slot.end_time.slice(0, 5)}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-blue-700" />
                Próximos Espetáculos
              </CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/portal/espetaculos">Ver todos</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {bundle.events.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nenhum espetáculo publicado no momento.
              </p>
            ) : (
              <div className="space-y-2.5">
                {bundle.events.slice(0, 3).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-sm text-[#0b2454]">{ev.name}</p>
                        <Badge variant={ev.status === "open" ? "success" : "secondary"}>
                          {EVENT_STATUS_LABELS[ev.status as keyof typeof EVENT_STATUS_LABELS] ??
                            ev.status}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground">
                        {formatDateBR(ev.event_date)} às {formatTimeBR(ev.event_time)} ·{" "}
                        {ev.venue_name}
                      </p>
                      <p className="text-blue-700 font-medium">
                        {ev.available_seats} lugar(es) disponível(is)
                        {ev.min_price_cents !== null
                          ? ` · A partir de ${formatCents(ev.min_price_cents)}`
                          : ""}
                      </p>
                    </div>
                    <Button size="sm" asChild>
                      <Link href={`/portal/comprar-ingressos?evento=${ev.id}`}>
                        Comprar
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Segunda Linha: Frequência Recente + Próximas Cobranças / Últimos Ingressos */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <CheckSquare className="h-4 w-4 text-blue-700" />
                Frequência Recente
              </CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/portal/frequencia">Ver histórico</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {bundle.attendance.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nenhum registro de presença lançado até o momento.
              </p>
            ) : (
              <div className="space-y-2">
                {bundle.attendance.slice(0, 5).map((item) => {
                  const meta = ATTENDANCE_STATUS_META[item.status];
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border bg-white p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold">{item.student_name}</p>
                        <p className="text-muted-foreground">
                          {item.class_name} · {formatDateBR(item.lesson_date)}
                        </p>
                      </div>
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Wallet className="h-4 w-4 text-blue-700" />
                Mensalidades & Cobranças Próximas
              </CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/portal/cobrancas">Ver todas</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {openCharges.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nenhuma mensalidade ou cobrança em aberto no momento.
              </p>
            ) : (
              <div className="space-y-2">
                {openCharges.map((c) => {
                  const remaining = Math.max(c.final_amount_cents - c.paid_amount_cents, 0);
                  return (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 rounded-lg border bg-white p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold">{c.description}</p>
                        <p className="text-muted-foreground">
                          {c.student_name} · Venc. {formatDateBR(c.due_date)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold tabular-nums">{formatCents(remaining)}</p>
                        <Badge variant={c.status === "overdue" ? "destructive" : "outline"}>
                          {c.status === "overdue" ? "Em atraso" : "Em aberto"}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Últimos Ingressos + Comunicados */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Ticket className="h-4 w-4 text-blue-700" />
                Últimos Ingressos Adquiridos
              </CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/portal/meus-ingressos">Meus ingressos</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {bundle.ticketOrders.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Você ainda não possui ingressos adquiridos vinculados à sua conta.
              </p>
            ) : (
              <div className="space-y-2">
                {bundle.ticketOrders.slice(0, 3).map((ord) => (
                  <div
                    key={ord.id}
                    className="flex items-center justify-between gap-2 rounded-lg border bg-white p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold">
                        <span className="font-mono">{ord.order_number}</span> · {ord.event_title}
                      </p>
                      <p className="text-muted-foreground">
                        {ord.items.length} ingresso(s) · {formatCents(ord.total_cents)}
                      </p>
                    </div>
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/comprovantes/${ord.id}`} target="_blank">
                        Comprovante
                      </Link>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bell className="h-4 w-4 text-blue-700" />
                Comunicados Importantes
              </CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/portal/comunicados">Ver todos</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {bundle.notifications.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nenhum comunicado recebido recentemente.
              </p>
            ) : (
              <div className="space-y-2">
                {bundle.notifications.slice(0, 3).map((n) => (
                  <div
                    key={n.id}
                    className="flex items-start justify-between gap-3 rounded-lg border bg-white p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold">{n.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-muted-foreground">{n.body}</p>
                    </div>
                    <Badge variant="outline" className="shrink-0">
                      {n.guardian_id ? "Pessoal" : "Geral"}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
