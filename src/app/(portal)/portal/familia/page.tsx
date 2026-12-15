import Link from "next/link";
import { ArrowRight, CalendarClock, GraduationCap, ShieldCheck, Users } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { formatDateBR } from "@/lib/formatters";
import { getPortalDataBundle } from "@/lib/queries/portal";
import { STUDENT_STATUS_LABELS, WEEKDAY_FULL_LABELS } from "@/lib/school/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export default async function PortalFamiliaPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0b2454]">
            Minha Família
          </h1>
          <p className="text-sm text-muted-foreground">
            Todos os alunos vinculados à sua conta, seus vínculos legais/financeiros, turmas e
            matrículas.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/portal/perfil">Meu Perfil & Preferências</Link>
        </Button>
      </div>

      {bundle.students.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Users className="mx-auto mb-2 h-7 w-7 opacity-50" />
            Nenhum aluno vinculado à sua conta até o momento. Entre em contato com a secretaria.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {bundle.students.map((st) => {
            const activeEnrollments = st.enrollments.filter((e) => e.status === "active");
            const modalities = Array.from(
              new Set([
                ...st.classes.map((c) => c.modality_name),
                ...st.enrollments.map((e) => e.modality_name),
              ])
            );

            return (
              <Card key={st.id} className="flex flex-col border-blue-100 shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#0b2454] to-[#1d4ed8] text-sm font-bold text-white shadow-sm">
                        {getInitials(st.full_name)}
                      </div>
                      <div>
                        <CardTitle className="text-lg text-[#0b2454]">{st.full_name}</CardTitle>
                        <CardDescription>
                          {st.birth_date ? `Nascimento: ${formatDateBR(st.birth_date)}` : "Data de nascimento não informada"}
                        </CardDescription>
                      </div>
                    </div>
                    <Badge variant={st.status === "active" ? "success" : "secondary"}>
                      {STUDENT_STATUS_LABELS[st.status as keyof typeof STUDENT_STATUS_LABELS] ??
                        st.status}
                    </Badge>
                  </div>

                  {/* Papéis do vínculo */}
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    <Badge variant="outline" className="text-[11px]">
                      {st.relationship ?? "Responsável"}
                    </Badge>
                    {st.is_legal_guardian && (
                      <Badge variant="secondary" className="gap-1 text-[11px]">
                        <ShieldCheck className="h-3 w-3" /> Responsável Legal
                      </Badge>
                    )}
                    {st.is_financial_guardian && (
                      <Badge variant="default" className="text-[11px]">
                        Responsável Financeiro
                      </Badge>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="flex flex-1 flex-col justify-between space-y-4">
                  <div className="space-y-3 text-xs">
                    <div className="flex flex-wrap gap-1.5">
                      {modalities.length > 0 ? (
                        modalities.map((m) => (
                          <Badge key={m} variant="outline" className="border-blue-200 bg-blue-50/70 text-blue-900">
                            <GraduationCap className="mr-1 h-3 w-3" />
                            {m}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-muted-foreground">Sem modalidade vinculada.</span>
                      )}
                    </div>

                    {activeEnrollments.length > 0 && (
                      <div className="rounded-lg border bg-muted/20 px-3 py-2">
                        <p className="font-semibold text-slate-800">
                          Matrícula(s) ativa(s):{" "}
                          {activeEnrollments.map((e) => e.enrollment_number).join(", ")}
                        </p>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <p className="flex items-center gap-1 font-semibold text-slate-700">
                        <CalendarClock className="h-3.5 w-3.5 text-blue-700" />
                        Turmas e Horários ({st.classes.length})
                      </p>
                      {st.classes.length === 0 ? (
                        <p className="text-muted-foreground">Nenhuma turma ativa no momento.</p>
                      ) : (
                        st.classes.map((cls) => (
                          <div key={cls.id} className="rounded-md border bg-white p-2.5">
                            <p className="font-medium text-slate-900">
                              {cls.name}
                              {cls.teacher_name ? ` · Prof. ${cls.teacher_name}` : ""}
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {cls.schedules.map((sch, idx) => (
                                <Badge key={idx} variant="outline" className="text-[11px]">
                                  {WEEKDAY_FULL_LABELS[sch.day_of_week] ?? `Dia ${sch.day_of_week}`}{" "}
                                  {sch.start_time.slice(0, 5)}–{sch.end_time.slice(0, 5)}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end border-t pt-3">
                    <Button size="sm" asChild>
                      <Link href={`/portal/alunos/${st.id}`}>
                        Ver ficha completa do aluno
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
