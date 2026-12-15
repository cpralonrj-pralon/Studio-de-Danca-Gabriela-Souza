import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  CheckSquare,
  FolderLock,
  GraduationCap,
  Lock,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { PortalChangeRequestForm } from "@/components/portal/portal-change-request-form";
import { PortalDocumentsClient } from "@/components/portal/portal-documents-client";
import { requirePermission } from "@/lib/auth/session";
import { formatCents, formatDateBR, formatTimeBR } from "@/lib/formatters";
import { ATTENDANCE_STATUS_META } from "@/lib/portal/helpers";
import { getPortalStudentDetail } from "@/lib/queries/portal";
import {
  ENROLLMENT_STATUS_LABELS,
  STUDENT_STATUS_LABELS,
  WEEKDAY_FULL_LABELS,
} from "@/lib/school/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PortalStudentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requirePermission("portal:view");
  const { id } = await params;

  // Autorização estrita por relacionamento no servidor + RLS (nunca confia no ID da URL)
  const detail = await getPortalStudentDetail(ctx.user.id, ctx.school.id, id);
  if (!detail) {
    notFound();
  }

  const {
    student,
    attendance,
    attendanceStats,
    charges,
    documents,
    notifications,
    events,
    changeRequests,
  } = detail;

  return (
    <div className="space-y-6">
      {/* Cabeçalho do Aluno */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" asChild className="-ml-2 mb-1 text-xs">
            <Link href="/portal/familia">
              <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Minha Família
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0b2454]">
              {student.full_name}
            </h1>
            <Badge variant={student.status === "active" ? "success" : "secondary"}>
              {STUDENT_STATUS_LABELS[student.status as keyof typeof STUDENT_STATUS_LABELS] ??
                student.status}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Vínculo: {student.relationship ?? "Responsável"}
            {student.is_legal_guardian ? " · Responsável Legal" : ""}
            {student.is_financial_guardian ? " · Responsável Financeiro" : ""}
          </p>
        </div>

        <Button size="sm" asChild>
          <Link href="/portal/comprar-ingressos">Comprar Ingressos de Espetáculos</Link>
        </Button>
      </div>

      {/* 1. Dados Cadastrais Autorizados */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-blue-700" />
            Dados Cadastrais Autorizados
          </CardTitle>
          <CardDescription>
            Informações protegidas pela LGPD visíveis apenas aos responsáveis vinculados.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-muted-foreground">Nome completo</p>
              <p className="font-medium text-slate-900">{student.full_name}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Data de nascimento</p>
              <p className="font-medium text-slate-900">
                {student.birth_date ? formatDateBR(student.birth_date) : "Não informada"}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Data de ingresso</p>
              <p className="font-medium text-slate-900">
                {student.joined_at ? formatDateBR(student.joined_at) : "—"}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Telefone de contato</p>
              <p className="font-medium text-slate-900">{student.phone ?? "Não informado"}</p>
            </div>
            <div>
              <p className="text-muted-foreground">E-mail de contato</p>
              <p className="font-medium text-slate-900">{student.email ?? "Não informado"}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Endereço</p>
              <p className="font-medium text-slate-900">{student.address ?? "Não informado"}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Matrículas & Turmas / Horários */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <GraduationCap className="h-4 w-4 text-blue-700" />
              Matrículas & Cursos ({student.enrollments.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {student.enrollments.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhuma matrícula cadastrada.</p>
            ) : (
              student.enrollments.map((enr) => (
                <div key={enr.id} className="rounded-lg border bg-white p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">
                      <span className="font-mono">{enr.enrollment_number}</span> · {enr.modality_name}
                    </p>
                    <Badge variant={enr.status === "active" ? "success" : "secondary"}>
                      {ENROLLMENT_STATUS_LABELS[
                        enr.status as keyof typeof ENROLLMENT_STATUS_LABELS
                      ] ?? enr.status}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    {enr.start_date ? `Início: ${formatDateBR(enr.start_date)}` : ""}
                    {student.is_financial_guardian
                      ? ` · Mensalidade: ${formatCents(enr.monthly_fee_cents)} (dia ${enr.due_day})`
                      : ""}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4 text-blue-700" />
              Turmas, Professores e Horários ({student.classes.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {student.classes.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhuma turma ativa.</p>
            ) : (
              student.classes.map((cls) => (
                <div key={cls.id} className="rounded-lg border bg-white p-3 text-xs space-y-1">
                  <p className="font-semibold text-sm">{cls.name}</p>
                  <p className="text-muted-foreground">
                    {cls.modality_name}
                    {cls.teacher_name ? ` · Prof. ${cls.teacher_name}` : ""}
                    {cls.room ? ` · Sala ${cls.room}` : ""}
                  </p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {cls.schedules.map((sch, idx) => (
                      <Badge key={idx} variant="outline">
                        {WEEKDAY_FULL_LABELS[sch.day_of_week] ?? `Dia ${sch.day_of_week}`}{" "}
                        {sch.start_time.slice(0, 5)}–{sch.end_time.slice(0, 5)}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* 3. Frequência Individual */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <CheckSquare className="h-4 w-4 text-blue-700" />
                Frequência do Aluno
              </CardTitle>
              <CardDescription>
                {attendanceStats.effectiveLessons > 0
                  ? `${attendanceStats.attendanceRatePercent}% de presença (${attendanceStats.present} presenças, ${attendanceStats.absent} faltas, ${attendanceStats.justified} justificadas)`
                  : "Nenhuma aula registrada na chamada até o momento."}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/portal/frequencia">Ver frequência da família</Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {attendance.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              Sem registros de frequência ainda.
            </p>
          ) : (
            <div className="space-y-2">
              {attendance.slice(0, 10).map((a) => {
                const meta = ATTENDANCE_STATUS_META[a.status];
                return (
                  <div
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-2.5 text-xs"
                  >
                    <div>
                      <p className="font-medium">
                        {formatDateBR(a.lesson_date)} · {a.class_name} ({a.modality_name})
                      </p>
                      {a.notes && <p className="text-muted-foreground">{a.notes}</p>}
                    </div>
                    <Badge variant={meta.variant}>{meta.label}</Badge>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 4. Situação Financeira Autorizada */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Wallet className="h-4 w-4 text-blue-700" />
              Situação Financeira
            </CardTitle>
            {student.is_financial_guardian && (
              <Button variant="ghost" size="sm" asChild>
                <Link href="/portal/cobrancas">Abrir cobranças</Link>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {!student.is_financial_guardian ? (
            <div className="flex items-center gap-2 rounded-lg border border-dashed bg-muted/20 p-4 text-xs text-muted-foreground">
              <Lock className="h-4 w-4 shrink-0" />
              Seu vínculo com este aluno é apenas de responsável legal/acompanhamento. Os valores e
              cobranças são exibidos somente ao responsável financeiro autorizado.
            </div>
          ) : charges.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhuma cobrança registrada para este aluno até o momento.
            </p>
          ) : (
            <div className="space-y-2">
              {charges.slice(0, 8).map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold">
                      <span className="font-mono">{c.charge_number}</span> · {c.description}
                    </p>
                    <p className="text-muted-foreground">
                      {c.charge_type_name} · Venc. {formatDateBR(c.due_date)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold tabular-nums">{formatCents(c.final_amount_cents)}</p>
                    <Badge
                      variant={
                        c.status === "paid"
                          ? "success"
                          : c.status === "overdue"
                            ? "destructive"
                            : "outline"
                      }
                    >
                      {c.status === "paid"
                        ? "Pago"
                        : c.status === "overdue"
                          ? "Em atraso"
                          : "Em aberto"}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 5. Documentos, Comunicados e Espetáculos */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <FolderLock className="h-4 w-4 text-blue-700" />
              Documentos do Aluno ({documents.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <PortalDocumentsClient documents={documents} />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bell className="h-4 w-4 text-blue-700" />
                Comunicados ({notifications.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {notifications.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhum comunicado vinculado.</p>
              ) : (
                notifications.slice(0, 4).map((n) => (
                  <div key={n.id} className="rounded-lg border bg-white p-2.5 text-xs">
                    <p className="font-semibold">{n.title}</p>
                    <p className="text-muted-foreground line-clamp-2">{n.body}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-blue-700" />
                Espetáculos da Escola ({events.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {events.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhum espetáculo programado.</p>
              ) : (
                events.slice(0, 3).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-lg border bg-white p-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold">{ev.name}</p>
                      <p className="text-muted-foreground">
                        {formatDateBR(ev.event_date)} às {formatTimeBR(ev.event_time)} ·{" "}
                        {ev.venue_name}
                      </p>
                    </div>
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/portal/comprar-ingressos?evento=${ev.id}`}>Ingressos</Link>
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* 6. Solicitação de Alteração Cadastral (submetida à aprovação da secretaria) */}
      <PortalChangeRequestForm
        targetType="student"
        studentId={student.id}
        targetLabel={student.full_name}
        existingRequests={changeRequests}
      />
    </div>
  );
}
