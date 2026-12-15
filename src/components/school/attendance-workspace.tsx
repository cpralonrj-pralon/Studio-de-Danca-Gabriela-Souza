"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, Info, Loader2, Save, Slash } from "lucide-react";
import { toast } from "sonner";
import { saveClassAttendanceAction } from "@/actions/attendance.actions";
import { formatDateBR } from "@/lib/formatters";
import { ATTENDANCE_STATUS_LABELS } from "@/lib/school/formatters";
import type { AttendanceStatus, ClassWithDetails } from "@/types/school";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const STATUSES: AttendanceStatus[] = ["present", "absent", "justified", "class_cancelled"];

export function AttendanceWorkspace({
  classes,
  activeClassId,
  attendanceDate,
  roster,
  existingMap,
  reportRows,
  canManage,
}: {
  classes: ClassWithDetails[];
  activeClassId?: string;
  attendanceDate: string;
  roster: Array<{ student_id: string; full_name: string }>;
  existingMap: Record<string, { status: string; notes: string | null }>;
  reportRows: Array<{
    id: string;
    class_id: string;
    class_name: string;
    teacher_name: string;
    student_id: string;
    student_name: string;
    attendance_date: string;
    status: AttendanceStatus;
    notes: string | null;
  }>;
  canManage: boolean;
}) {
  const router = useRouter();
  const [selectedClass, setSelectedClass] = useState(activeClassId ?? "");
  const [selectedDate, setSelectedDate] = useState(attendanceDate);
  const [saving, setSaving] = useState(false);

  const [entries, setEntries] = useState<
    Record<string, { status: AttendanceStatus; notes: string }>
  >(() =>
    Object.fromEntries(
      roster.map((st) => [
        st.student_id,
        {
          status: (existingMap[st.student_id]?.status as AttendanceStatus) ?? "present",
          notes: existingMap[st.student_id]?.notes ?? "",
        },
      ])
    )
  );

  // Filtros do relatorio
  const [reportClassFilter, setReportClassFilter] = useState("");
  const [reportTeacherFilter, setReportTeacherFilter] = useState("");

  function navigateSheet(nextClass: string, nextDate: string) {
    setSelectedClass(nextClass);
    setSelectedDate(nextDate);
    const params = new URLSearchParams();
    if (nextClass) params.set("classId", nextClass);
    if (nextDate) params.set("date", nextDate);
    router.push(`/admin/frequencia?${params.toString()}`);
  }

  function markAll(status: AttendanceStatus) {
    setEntries((prev) => {
      const next = { ...prev };
      for (const st of roster) {
        next[st.student_id] = { ...(next[st.student_id] ?? { notes: "" }), status };
      }
      return next;
    });
  }

  async function handleSave() {
    if (!selectedClass || roster.length === 0) return;
    setSaving(true);
    const res = await saveClassAttendanceAction({
      class_id: selectedClass,
      attendance_date: selectedDate,
      records: roster.map((st) => ({
        student_id: st.student_id,
        status: entries[st.student_id]?.status ?? "present",
        notes: entries[st.student_id]?.notes || null,
      })),
    });
    setSaving(false);

    if (!res.success) {
      toast.error(res.error ?? "Erro ao registrar chamada.");
      return;
    }
    toast.success(`Frequência salva para ${res.data?.savedCount ?? roster.length} aluno(s)!`);
    router.refresh();
  }

  // Agregacao do relatorio por aluno
  const filteredReport = reportRows.filter((r) => {
    if (reportClassFilter && r.class_id !== reportClassFilter) return false;
    if (reportTeacherFilter && r.teacher_name !== reportTeacherFilter) return false;
    return true;
  });

  const teacherOptions = Array.from(new Set(reportRows.map((r) => r.teacher_name)));
  const summaryByStudent = new Map<
    string,
    {
      student_name: string;
      class_name: string;
      present: number;
      absent: number;
      justified: number;
      cancelled: number;
    }
  >();

  for (const r of filteredReport) {
    const key = `${r.student_id}:${r.class_id}`;
    const prev = summaryByStudent.get(key) ?? {
      student_name: r.student_name,
      class_name: r.class_name,
      present: 0,
      absent: 0,
      justified: 0,
      cancelled: 0,
    };
    if (r.status === "present") prev.present += 1;
    else if (r.status === "absent") prev.absent += 1;
    else if (r.status === "justified") prev.justified += 1;
    else prev.cancelled += 1;
    summaryByStudent.set(key, prev);
  }

  const studentSummaries = Array.from(summaryByStudent.values()).sort((a, b) =>
    a.student_name.localeCompare(b.student_name, "pt-BR")
  );

  return (
    <Tabs defaultValue="sheet" className="space-y-4">
      <TabsList>
        <TabsTrigger value="sheet">Chamada da Turma</TabsTrigger>
        <TabsTrigger value="report">Relatórios de Frequência ({reportRows.length})</TabsTrigger>
      </TabsList>

      {/* ABA CHAMADA */}
      <TabsContent value="sheet" className="space-y-4">
        <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
          <Info className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
          <span>
            O registro de faltas ou aulas canceladas tem caráter pedagógico e{" "}
            <strong>nunca altera cobranças de mensalidade automaticamente</strong>.
          </span>
        </div>

        <Card>
          <CardContent className="p-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="grid gap-3 sm:grid-cols-2 flex-1 max-w-2xl">
              <div className="space-y-1">
                <Label className="text-xs">Turma</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={selectedClass}
                  onChange={(e) => navigateSheet(e.target.value, selectedDate)}
                >
                  {classes.length === 0 && <option value="">Nenhuma turma disponível</option>}
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {c.modality_name} ({c.active_students_count} alunos)
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Data da Aula</Label>
                <Input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => navigateSheet(selectedClass, e.target.value)}
                />
              </div>
            </div>

            {canManage && roster.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => markAll("present")}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Todos presentes
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => markAll("class_cancelled")}
                >
                  <Slash className="h-3.5 w-3.5" />
                  Aula cancelada
                </Button>
                <Button size="sm" onClick={handleSave} disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Salvar Chamada
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              Lista de Presença — {formatDateBR(selectedDate)}
            </CardTitle>
            <CardDescription>{roster.length} aluno(s) ativo(s) nesta turma</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {roster.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Nenhum aluno ativo matriculado nesta turma.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Aluno</TableHead>
                    <TableHead>Presença</TableHead>
                    <TableHead>Observação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roster.map((st) => {
                    const current = entries[st.student_id] ?? { status: "present", notes: "" };
                    return (
                      <TableRow key={st.student_id}>
                        <TableCell className="font-medium">{st.full_name}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            {STATUSES.map((s) => (
                              <button
                                key={s}
                                type="button"
                                disabled={!canManage}
                                onClick={() =>
                                  setEntries((prev) => ({
                                    ...prev,
                                    [st.student_id]: { ...current, status: s },
                                  }))
                                }
                                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                                  current.status === s
                                    ? s === "present"
                                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                                      : s === "absent"
                                        ? "border-red-600 bg-red-50 text-red-800"
                                        : s === "justified"
                                          ? "border-amber-600 bg-amber-50 text-amber-800"
                                          : "border-stone-500 bg-stone-100 text-stone-800"
                                    : "border-input bg-card text-muted-foreground hover:bg-secondary"
                                }`}
                              >
                                {ATTENDANCE_STATUS_LABELS[s]}
                              </button>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Input
                            disabled={!canManage}
                            value={current.notes}
                            onChange={(e) =>
                              setEntries((prev) => ({
                                ...prev,
                                [st.student_id]: { ...current, notes: e.target.value },
                              }))
                            }
                            placeholder="Opcional..."
                            className="h-8 text-xs max-w-xs"
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      {/* ABA RELATORIOS */}
      <TabsContent value="report" className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <select
            className="flex h-9 rounded-md border border-input bg-card px-2.5 text-sm"
            value={reportClassFilter}
            onChange={(e) => setReportClassFilter(e.target.value)}
          >
            <option value="">Todas as turmas</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            className="flex h-9 rounded-md border border-input bg-card px-2.5 text-sm"
            value={reportTeacherFilter}
            onChange={(e) => setReportTeacherFilter(e.target.value)}
          >
            <option value="">Todos os professores</option>
            {teacherOptions.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Consolidado por Aluno e Turma</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {studentSummaries.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Nenhum registro de frequência encontrado.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Aluno</TableHead>
                    <TableHead>Turma</TableHead>
                    <TableHead className="text-right">Presenças</TableHead>
                    <TableHead className="text-right">Faltas</TableHead>
                    <TableHead className="text-right">Justificadas</TableHead>
                    <TableHead className="text-right">Taxa</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {studentSummaries.map((row, i) => {
                    const totalValid = row.present + row.absent + row.justified;
                    const rate = totalValid > 0 ? Math.round((row.present / totalValid) * 100) : 0;
                    return (
                      <TableRow key={`${row.student_name}-${row.class_name}-${i}`}>
                        <TableCell className="font-medium">{row.student_name}</TableCell>
                        <TableCell className="text-xs">{row.class_name}</TableCell>
                        <TableCell className="text-right text-emerald-700 font-semibold tabular-nums">
                          {row.present}
                        </TableCell>
                        <TableCell className="text-right text-red-700 font-semibold tabular-nums">
                          {row.absent}
                        </TableCell>
                        <TableCell className="text-right text-amber-700 tabular-nums">
                          {row.justified}
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant={rate >= 75 ? "success" : "warning"}>{rate}%</Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
