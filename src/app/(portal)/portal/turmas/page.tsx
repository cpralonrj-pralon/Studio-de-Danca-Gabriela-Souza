import Link from "next/link";
import { CalendarClock, MapPin, User } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getPortalDataBundle } from "@/lib/queries/portal";
import { WEEKDAY_FULL_LABELS } from "@/lib/school/formatters";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

const WEEKDAYS_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Segunda a Domingo

export default async function PortalTurmasPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  const byDay = new Map<number, typeof bundle.upcomingClasses>();
  for (const slot of bundle.upcomingClasses) {
    const list = byDay.get(slot.day_of_week) ?? [];
    list.push(slot);
    byDay.set(slot.day_of_week, list);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0b2454]">
          Turmas e Horários
        </h1>
        <p className="text-sm text-muted-foreground">
          Grade semanal consolidada de todos os alunos vinculados à sua família.
        </p>
      </div>

      {bundle.upcomingClasses.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <CalendarClock className="mx-auto mb-2 h-7 w-7 opacity-50" />
            Nenhum horário de aula encontrado para os alunos vinculados.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {WEEKDAYS_ORDER.map((dow) => {
            const slots = (byDay.get(dow) ?? []).sort((a, b) =>
              a.start_time.localeCompare(b.start_time)
            );
            if (slots.length === 0) return null;

            return (
              <Card key={dow} className="border-blue-100">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base text-[#0b2454]">
                    {WEEKDAY_FULL_LABELS[dow] ?? `Dia ${dow}`}
                  </CardTitle>
                  <CardDescription>{slots.length} aula(s) programada(s)</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {slots.map((slot, idx) => (
                    <div
                      key={`${slot.class_id}-${slot.student_id}-${idx}`}
                      className="rounded-lg border bg-white p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="default">
                          {slot.start_time.slice(0, 5)} – {slot.end_time.slice(0, 5)}
                        </Badge>
                        <Badge variant="outline">{slot.modality_name}</Badge>
                      </div>
                      <p className="font-semibold text-sm text-slate-900">{slot.class_name}</p>
                      <Link
                        href={`/portal/alunos/${slot.student_id}`}
                        className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                      >
                        <User className="h-3 w-3" /> {slot.student_name}
                      </Link>
                      <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
                        {slot.teacher_name ? <span>Prof. {slot.teacher_name}</span> : null}
                        {slot.room ? (
                          <span className="inline-flex items-center gap-0.5">
                            <MapPin className="h-3 w-3" /> Sala {slot.room}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
