"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Clock, User } from "lucide-react";
import type { PublicWebsiteBundle } from "@/lib/queries/website";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const WEEK_COLUMNS = [
  { day: 1, short: "SEG", full: "Segunda" },
  { day: 2, short: "TER", full: "Terça" },
  { day: 3, short: "QUA", full: "Quarta" },
  { day: 4, short: "QUI", full: "Quinta" },
  { day: 5, short: "SEX", full: "Sexta" },
  { day: 6, short: "SÁB", full: "Sábado" },
];

export function PublicScheduleMatrix({
  classes,
}: {
  classes: PublicWebsiteBundle["classes"];
}) {
  const [selectedModality, setSelectedModality] = useState<string>("ALL");

  const modalityOptions = useMemo(() => {
    const names = Array.from(new Set(classes.map((c) => c.modality_name))).sort((a, b) =>
      a.localeCompare(b, "pt-BR")
    );
    return names;
  }, [classes]);

  const filteredClasses = useMemo(() => {
    if (selectedModality === "ALL") return classes;
    return classes.filter((c) => c.modality_name === selectedModality);
  }, [classes, selectedModality]);

  const slotsByDay = useMemo(() => {
    const map = new Map<
      number,
      Array<{
        key: string;
        className: string;
        modalityName: string;
        ageRange: string | null;
        teacherName: string | null;
        room: string | null;
        startTime: string;
        endTime: string;
        spots: number;
      }>
    >();

    for (const col of WEEK_COLUMNS) map.set(col.day, []);

    for (const cls of filteredClasses) {
      const spots = Math.max(cls.capacity - cls.enrolled_count, 0);
      for (const sch of cls.schedules) {
        const list = map.get(sch.day_of_week);
        if (!list) continue;
        list.push({
          key: `${cls.id}-${sch.day_of_week}-${sch.start_time}`,
          className: cls.name,
          modalityName: cls.modality_name,
          ageRange: cls.age_range,
          teacherName: cls.teacher_name,
          room: cls.room,
          startTime: sch.start_time.slice(0, 5),
          endTime: sch.end_time.slice(0, 5),
          spots,
        });
      }
    }

    for (const list of map.values()) {
      list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return map;
  }, [filteredClasses]);

  const hasAnyScheduledSlots = Array.from(slotsByDay.values()).some((list) => list.length > 0);

  return (
    <div className="@container space-y-6">
      {/* Barra de filtros por modalidade */}
      <Card className="border-blue-100 bg-white shadow-sm">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedModality("ALL")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                selectedModality === "ALL"
                  ? "bg-blue-700 text-white shadow-sm"
                  : "bg-blue-50 text-blue-900 hover:bg-blue-100"
              }`}
            >
              Todas ({classes.length})
            </button>
            {modalityOptions.map((mod) => (
              <button
                key={mod}
                type="button"
                onClick={() => setSelectedModality(mod)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  selectedModality === mod
                    ? "bg-blue-700 text-white shadow-sm"
                    : "bg-blue-50 text-blue-900 hover:bg-blue-100"
                }`}
              >
                {mod}
              </button>
            ))}
          </div>

          <Button size="sm" variant="outline" asChild className="border-blue-200 text-blue-800 hover:bg-blue-50">
            <Link href="/site/pre-matricula">Solicitar Pré-matrícula</Link>
          </Button>
        </CardContent>
      </Card>

      {!hasAnyScheduledSlots ? (
        <Card className="border-blue-100 bg-white">
          <CardContent className="py-12 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">
              Grade semanal em atualização para esta seleção.
            </p>
            <p className="text-xs text-slate-500">
              Agende uma aula experimental ou fale com nossa secretaria para consultar novos horários.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2 @4xl:grid-cols-3 @5xl:grid-cols-6">
          {WEEK_COLUMNS.map((col) => {
            const items = slotsByDay.get(col.day) ?? [];
            return (
              <div
                key={col.day}
                className="flex min-w-0 flex-col rounded-xl border border-blue-100 bg-white shadow-xs"
              >
                <div className="rounded-t-xl border-b border-blue-100 bg-gradient-to-r from-[#0f2d6e] to-[#1d4ed8] px-3 py-2.5 text-center">
                  <p className="text-xs font-bold tracking-widest text-white">{col.short}</p>
                  <p className="text-[10px] text-blue-100">{col.full}</p>
                </div>

                <div className="flex-1 space-y-2.5 p-2.5">
                  {items.length === 0 ? (
                    <p className="py-4 text-center text-[11px] text-slate-400">Sem turmas</p>
                  ) : (
                    items.map((slot) => (
                      <div
                        key={slot.key}
                        className="min-w-0 space-y-1.5 rounded-lg border border-blue-100/90 bg-blue-50/40 p-2.5 transition hover:border-blue-300 hover:bg-blue-50/80"
                      >
                        <p className="break-words text-[10px] font-bold uppercase tracking-wider text-blue-700">
                          {slot.modalityName}
                        </p>
                        <p className="break-words text-xs font-semibold leading-snug text-slate-900">
                          {slot.className}
                        </p>
                        {slot.ageRange && (
                          <p className="break-words text-[11px] text-slate-500">{slot.ageRange}</p>
                        )}
                        <div className="flex items-center gap-1 pt-0.5 text-xs font-bold text-[#0f2d6e]">
                          <Clock className="h-3 w-3 shrink-0 text-blue-600" />
                          <span className="whitespace-nowrap">
                            {slot.startTime} – {slot.endTime}
                          </span>
                        </div>
                        {slot.teacherName && (
                          <p className="flex items-center gap-1 break-words text-[11px] text-slate-600">
                            <User className="h-3 w-3 shrink-0 text-blue-500" />
                            <span className="min-w-0 break-words">{slot.teacherName}</span>
                          </p>
                        )}
                        <div className="pt-1">
                          <Badge
                            variant={slot.spots > 0 ? "outline" : "secondary"}
                            className={
                              slot.spots > 0
                                ? "border-blue-200 bg-white text-[10px] text-blue-800"
                                : "text-[10px]"
                            }
                          >
                            {slot.spots > 0 ? `${slot.spots} vaga(s)` : "Lista de espera"}
                          </Badge>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
