import Link from "next/link";
import { ArrowRight, CalendarClock, GraduationCap, ShieldCheck } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { formatCents, formatDateBR } from "@/lib/formatters";
import { getPortalDataBundle } from "@/lib/queries/portal";
import { STUDENT_STATUS_LABELS, WEEKDAY_FULL_LABELS } from "@/lib/school/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PortalAlunosPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0b2454]">
            Meus Alunos
          </h1>
          <p className="text-sm text-muted-foreground">
            Somente alunos com vínculo autorizado à sua conta são exibidos neste portal. Clique em
            um aluno para abrir a ficha completa.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/portal/familia">Visão Minha Família</Link>
        </Button>
      </div>

      {bundle.students.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <GraduationCap className="mx-auto mb-2 h-6 w-6 opacity-50" />
            Nenhum aluno vinculado encontrado.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {bundle.students.map((st) => (
            <Card key={st.id} className="border-blue-100">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg text-[#0b2454]">{st.full_name}</CardTitle>
                    <CardDescription>
                      {st.birth_date ? `Nascimento: ${formatDateBR(st.birth_date)} · ` : ""}
                      Vínculo: {st.relationship ?? "Responsável"}
                      {st.is_legal_guardian ? " · Responsável Legal" : ""}
                      {st.is_financial_guardian ? " · Responsável Financeiro" : ""}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={st.status === "active" ? "success" : "secondary"}>
                      {STUDENT_STATUS_LABELS[st.status as keyof typeof STUDENT_STATUS_LABELS] ??
                        st.status}
                    </Badge>
                    <Button size="sm" asChild>
                      <Link href={`/portal/alunos/${st.id}`}>
                        Abrir ficha
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <CalendarClock className="h-3.5 w-3.5" /> Turmas e Horários Ativos
                  </h3>
                  {st.classes.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Nenhuma turma ativa no momento.</p>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2">
                      {st.classes.map((cls) => (
                        <div key={cls.id} className="space-y-1 rounded-md border bg-white p-3 text-xs">
                          <p className="text-sm font-semibold">{cls.name}</p>
                          <p className="text-muted-foreground">
                            {cls.modality_name}
                            {cls.teacher_name ? ` · Prof. ${cls.teacher_name}` : ""}
                            {cls.room ? ` · Sala ${cls.room}` : ""}
                          </p>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {cls.schedules.map((sch, idx) => (
                              <Badge key={idx} variant="outline">
                                {WEEKDAY_FULL_LABELS[sch.day_of_week] ?? `Dia ${sch.day_of_week}`}{" "}
                                {sch.start_time.slice(0, 5)}–{sch.end_time.slice(0, 5)}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {st.enrollments.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Matrículas
                    </h3>
                    <div className="space-y-1.5">
                      {st.enrollments.map((enr) => (
                        <div
                          key={enr.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border bg-white px-3 py-2 text-xs"
                        >
                          <span>
                            <strong className="font-mono">{enr.enrollment_number}</strong> ·{" "}
                            {enr.modality_name}
                          </span>
                          {st.is_financial_guardian ? (
                            <span className="text-muted-foreground">
                              Mensalidade: {formatCents(enr.monthly_fee_cents)} · Venc. dia{" "}
                              {enr.due_day}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <ShieldCheck className="h-3 w-3" /> Valores restritos ao responsável
                              financeiro
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
