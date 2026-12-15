import Link from "next/link";
import { CheckSquare } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { formatDateBR } from "@/lib/formatters";
import { ATTENDANCE_STATUS_META } from "@/lib/portal/helpers";
import { getPortalDataBundle } from "@/lib/queries/portal";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PortalFrequenciaPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);
  const { attendanceStats } = bundle;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0b2454]">
          Frequência Escolar
        </h1>
        <p className="text-sm text-muted-foreground">
          Acompanhe presenças, ausências, faltas justificadas e aulas canceladas dos seus alunos.
        </p>
      </div>

      {/* KPIs de Frequência */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Taxa de Presença</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-[#0b2454]">
              {attendanceStats.attendanceRatePercent !== null
                ? `${attendanceStats.attendanceRatePercent}%`
                : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Base: {attendanceStats.effectiveLessons} aula(s) realizada(s)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Presenças</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-emerald-700">
              {attendanceStats.present}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Aulas comparecidas</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Ausências</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-destructive">
              {attendanceStats.absent}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Faltas não justificadas</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Justificadas / Canceladas</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-blue-700">
              {attendanceStats.justified} / {attendanceStats.classCancelled}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Faltas justificadas · Aulas canceladas
          </CardContent>
        </Card>
      </div>

      {/* Histórico */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Histórico de Chamadas</CardTitle>
          <CardDescription>
            Últimos {bundle.attendance.length} registros de frequência dos alunos vinculados.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {bundle.attendance.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              <CheckSquare className="mx-auto mb-2 h-7 w-7 opacity-50" />
              Ainda não há chamadas registradas pelos professores.
            </div>
          ) : (
            <div className="space-y-2">
              {bundle.attendance.map((item) => {
                const meta = ATTENDANCE_STATUS_META[item.status];
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        <Link
                          href={`/portal/alunos/${item.student_id}`}
                          className="text-blue-700 hover:underline"
                        >
                          {item.student_name}
                        </Link>{" "}
                        · {item.class_name} ({item.modality_name})
                      </p>
                      <p className="text-muted-foreground">
                        Data: {formatDateBR(item.lesson_date)}
                        {item.notes ? ` · Obs.: ${item.notes}` : ""}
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
    </div>
  );
}
