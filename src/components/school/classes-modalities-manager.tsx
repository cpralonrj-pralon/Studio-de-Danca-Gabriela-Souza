"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Clock,
  Edit3,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  seedDefaultModalitiesAction,
  upsertClassAction,
  upsertModalityAction,
} from "@/actions/classes.actions";
import { formatCents, formatTimeBR, parseCurrencyInputToCents } from "@/lib/formatters";
import {
  CLASS_STATUS_LABELS,
  WEEKDAY_FULL_LABELS,
  WEEKDAY_SHORT_LABELS,
} from "@/lib/school/formatters";
import type {
  ClassStatus,
  ClassWithDetails,
  ModalityRecord,
  TeacherRecord,
} from "@/types/school";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Textarea } from "@/components/ui/textarea";

const CLASS_STATUSES: ClassStatus[] = ["active", "full", "paused", "archived"];

interface ScheduleDraft {
  day_of_week: number;
  start_time: string;
  end_time: string;
}

export function ClassesAndModalitiesManager({
  modalities,
  classes,
  teachers,
  canManage,
}: {
  modalities: ModalityRecord[];
  classes: ClassWithDetails[];
  teachers: TeacherRecord[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [seeding, setSeeding] = useState(false);

  // Modalidade dialog
  const [modOpen, setModOpen] = useState(false);
  const [editingModId, setEditingModId] = useState<string | null>(null);
  const [savingMod, setSavingMod] = useState(false);
  const [modForm, setModForm] = useState({
    name: "",
    age_range: "",
    enrollmentReais: "120,00",
    monthlyReais: "200,00",
    color: "#6D2842",
    description: "",
    is_active: true,
    display_order: 0,
  });

  // Turma dialog
  const [clsOpen, setClsOpen] = useState(false);
  const [editingClsId, setEditingClsId] = useState<string | null>(null);
  const [savingCls, setSavingCls] = useState(false);
  const [clsForm, setClsForm] = useState({
    name: "",
    modality_id: modalities[0]?.id ?? "",
    teacher_id: "",
    age_range: "",
    room: "Sala 1",
    capacity: 15,
    status: "active" as ClassStatus,
    notes: "",
    schedules: [{ day_of_week: 1, start_time: "18:00", end_time: "19:00" }] as ScheduleDraft[],
  });

  async function handleSeedModalities() {
    setSeeding(true);
    const res = await seedDefaultModalitiesAction();
    setSeeding(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao criar modalidades padrão.");
      return;
    }
    toast.success("Modalidades padrão de dança carregadas!");
    router.refresh();
  }

  function openNewModality() {
    setEditingModId(null);
    setModForm({
      name: "",
      age_range: "",
      enrollmentReais: "120,00",
      monthlyReais: "200,00",
      color: "#6D2842",
      description: "",
      is_active: true,
      display_order: modalities.length + 1,
    });
    setModOpen(true);
  }

  function openEditModality(m: ModalityRecord) {
    setEditingModId(m.id);
    setModForm({
      name: m.name,
      age_range: m.age_range ?? "",
      enrollmentReais: (m.default_enrollment_fee_cents / 100).toFixed(2).replace(".", ","),
      monthlyReais: (m.default_monthly_fee_cents / 100).toFixed(2).replace(".", ","),
      color: m.color,
      description: m.description ?? "",
      is_active: m.is_active,
      display_order: m.display_order,
    });
    setModOpen(true);
  }

  async function handleSaveModality(e: React.FormEvent) {
    e.preventDefault();
    setSavingMod(true);
    const res = await upsertModalityAction(
      {
        name: modForm.name,
        age_range: modForm.age_range || null,
        default_enrollment_fee_cents: parseCurrencyInputToCents(modForm.enrollmentReais),
        default_monthly_fee_cents: parseCurrencyInputToCents(modForm.monthlyReais),
        color: modForm.color,
        description: modForm.description || null,
        is_active: modForm.is_active,
        display_order: modForm.display_order,
      },
      editingModId ?? undefined
    );
    setSavingMod(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar modalidade.");
      return;
    }
    toast.success(editingModId ? "Modalidade atualizada." : "Modalidade cadastrada.");
    setModOpen(false);
    router.refresh();
  }

  function openNewClass() {
    setEditingClsId(null);
    setClsForm({
      name: "",
      modality_id: modalities[0]?.id ?? "",
      teacher_id: "",
      age_range: "",
      room: "Sala 1",
      capacity: 15,
      status: "active",
      notes: "",
      schedules: [{ day_of_week: 1, start_time: "18:00", end_time: "19:00" }],
    });
    setClsOpen(true);
  }

  function openEditClass(c: ClassWithDetails) {
    setEditingClsId(c.id);
    setClsForm({
      name: c.name,
      modality_id: c.modality_id,
      teacher_id: c.teacher_id ?? "",
      age_range: c.age_range ?? "",
      room: c.room ?? "",
      capacity: c.capacity,
      status: c.status,
      notes: c.notes ?? "",
      schedules: c.schedules.map((s) => ({
        day_of_week: s.day_of_week,
        start_time: s.start_time.slice(0, 5),
        end_time: s.end_time.slice(0, 5),
      })),
    });
    setClsOpen(true);
  }

  async function handleSaveClass(e: React.FormEvent) {
    e.preventDefault();
    setSavingCls(true);
    const res = await upsertClassAction(clsForm, editingClsId ?? undefined);
    setSavingCls(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar turma.");
      return;
    }
    toast.success(editingClsId ? "Turma atualizada." : "Turma criada com sucesso.");
    setClsOpen(false);
    router.refresh();
  }

  return (
    <Tabs defaultValue="classes" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="classes">Turmas ({classes.length})</TabsTrigger>
          <TabsTrigger value="modalities">Modalidades ({modalities.length})</TabsTrigger>
        </TabsList>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            {modalities.length === 0 && (
              <Button variant="outline" size="sm" onClick={handleSeedModalities} disabled={seeding}>
                {seeding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Carregar 8 Modalidades Padrão
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={openNewModality}>
              <Plus className="h-4 w-4" />
              Nova Modalidade
            </Button>
            <Button size="sm" onClick={openNewClass} disabled={modalities.length === 0}>
              <Plus className="h-4 w-4" />
              Nova Turma
            </Button>
          </div>
        )}
      </div>

      {/* ABA TURMAS */}
      <TabsContent value="classes">
        <Card>
          <CardContent className="p-0">
            {classes.length === 0 ? (
              <div className="py-14 text-center space-y-2 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">Nenhuma turma cadastrada</p>
                <p className="text-xs">
                  Cadastre ao menos uma modalidade e crie as turmas com dias, horários e capacidade.
                </p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Turma / Modalidade</TableHead>
                    <TableHead>Professor</TableHead>
                    <TableHead>Sala / Faixa</TableHead>
                    <TableHead>Horários</TableHead>
                    <TableHead className="text-right">Ocupação</TableHead>
                    <TableHead>Status</TableHead>
                    {canManage && <TableHead className="text-right">Ações</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {classes.map((c) => {
                    const pct = Math.min(100, Math.round((c.active_students_count / c.capacity) * 100));
                    return (
                      <TableRow key={c.id}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: c.modality_color }}
                            />
                            <div>
                              <p className="font-medium">{c.name}</p>
                              <p className="text-xs text-muted-foreground">{c.modality_name}</p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs">
                          {c.teacher_name ?? <span className="text-muted-foreground">Sem professor</span>}
                        </TableCell>
                        <TableCell className="text-xs">
                          <div>{c.room || "—"}</div>
                          <div className="text-muted-foreground">{c.age_range || ""}</div>
                        </TableCell>
                        <TableCell className="text-xs">
                          {c.schedules.length === 0 ? (
                            <span className="text-muted-foreground">Sem horário</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {c.schedules.map((s) => (
                                <Badge key={s.id} variant="outline" className="gap-1">
                                  <Clock className="h-2.5 w-2.5" />
                                  {WEEKDAY_SHORT_LABELS[s.day_of_week]} {formatTimeBR(s.start_time)}–
                                  {formatTimeBR(s.end_time)}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          <span className="font-semibold">
                            {c.active_students_count} / {c.capacity}
                          </span>
                          <span className="ml-1 text-muted-foreground">({pct}%)</span>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              c.status === "active"
                                ? "success"
                                : c.status === "full"
                                  ? "warning"
                                  : "secondary"
                            }
                          >
                            {CLASS_STATUS_LABELS[c.status]}
                          </Badge>
                        </TableCell>
                        {canManage && (
                          <TableCell className="text-right">
                            <Button variant="outline" size="sm" onClick={() => openEditClass(c)}>
                              <Edit3 className="h-3.5 w-3.5" />
                              Editar
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      {/* ABA MODALIDADES */}
      <TabsContent value="modalities">
        <Card>
          <CardContent className="p-0">
            {modalities.length === 0 ? (
              <div className="py-14 text-center space-y-2 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">Nenhuma modalidade cadastrada</p>
                <p className="text-xs">
                  Use o botão &ldquo;Carregar 8 Modalidades Padrão&rdquo; ou crie manualmente.
                </p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Modalidade</TableHead>
                    <TableHead>Faixa Etária</TableHead>
                    <TableHead className="text-right">Taxa Matrícula Padrão</TableHead>
                    <TableHead className="text-right">Mensalidade Padrão</TableHead>
                    <TableHead>Status</TableHead>
                    {canManage && <TableHead className="text-right">Ações</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {modalities.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3 w-3 rounded-full shrink-0"
                            style={{ backgroundColor: m.color }}
                          />
                          <span className="font-medium">{m.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {m.age_range || "Livre"}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {formatCents(m.default_enrollment_fee_cents)}
                      </TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums">
                        {formatCents(m.default_monthly_fee_cents)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={m.is_active ? "success" : "secondary"}>
                          {m.is_active ? "Ativa" : "Inativa"}
                        </Badge>
                      </TableCell>
                      {canManage && (
                        <TableCell className="text-right">
                          <Button variant="outline" size="sm" onClick={() => openEditModality(m)}>
                            <Edit3 className="h-3.5 w-3.5" />
                            Editar
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      {/* DIALOG MODALIDADE */}
      <Dialog open={modOpen} onOpenChange={setModOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingModId ? "Editar Modalidade" : "Nova Modalidade"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveModality} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Nome *</Label>
                <Input
                  required
                  value={modForm.name}
                  onChange={(e) => setModForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ex.: Ballet Infantil"
                />
              </div>
              <div className="space-y-1">
                <Label>Faixa etária</Label>
                <Input
                  value={modForm.age_range}
                  onChange={(e) => setModForm((f) => ({ ...f, age_range: e.target.value }))}
                  placeholder="Ex.: 6 a 9 anos"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Taxa matrícula (R$)</Label>
                <Input
                  value={modForm.enrollmentReais}
                  onChange={(e) => setModForm((f) => ({ ...f, enrollmentReais: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Mensalidade padrão (R$)</Label>
                <Input
                  value={modForm.monthlyReais}
                  onChange={(e) => setModForm((f) => ({ ...f, monthlyReais: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Cor</Label>
                <Input
                  type="color"
                  value={modForm.color}
                  onChange={(e) => setModForm((f) => ({ ...f, color: e.target.value }))}
                  className="h-9 p-1"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Descrição</Label>
              <Textarea
                value={modForm.description}
                onChange={(e) => setModForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingMod}>
                {savingMod && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG TURMA */}
      <Dialog open={clsOpen} onOpenChange={setClsOpen}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingClsId ? "Editar Turma" : "Nova Turma"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveClass} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Nome da turma *</Label>
                <Input
                  required
                  value={clsForm.name}
                  onChange={(e) => setClsForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ex.: Ballet Baby Manhã A"
                />
              </div>
              <div className="space-y-1">
                <Label>Modalidade *</Label>
                <select
                  required
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={clsForm.modality_id}
                  onChange={(e) => setClsForm((f) => ({ ...f, modality_id: e.target.value }))}
                >
                  <option value="">Selecione...</option>
                  {modalities.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Professor</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={clsForm.teacher_id}
                  onChange={(e) => setClsForm((f) => ({ ...f, teacher_id: e.target.value }))}
                >
                  <option value="">Sem professor</option>
                  {teachers
                    .filter((t) => t.is_active)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.full_name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Sala</Label>
                <Input
                  value={clsForm.room}
                  onChange={(e) => setClsForm((f) => ({ ...f, room: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Capacidade máxima *</Label>
                <Input
                  type="number"
                  min={1}
                  max={200}
                  value={clsForm.capacity}
                  onChange={(e) => setClsForm((f) => ({ ...f, capacity: Number(e.target.value) }))}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Faixa etária</Label>
                <Input
                  value={clsForm.age_range}
                  onChange={(e) => setClsForm((f) => ({ ...f, age_range: e.target.value }))}
                  placeholder="Ex.: 4 a 6 anos"
                />
              </div>
              <div className="space-y-1">
                <Label>Status</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={clsForm.status}
                  onChange={(e) =>
                    setClsForm((f) => ({ ...f, status: e.target.value as ClassStatus }))
                  }
                >
                  {CLASS_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {CLASS_STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Grade de horarios */}
            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold uppercase text-muted-foreground">
                  Dias e Horários da Turma
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setClsForm((f) => ({
                      ...f,
                      schedules: [
                        ...f.schedules,
                        { day_of_week: 3, start_time: "18:00", end_time: "19:00" },
                      ],
                    }))
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar dia
                </Button>
              </div>

              {clsForm.schedules.map((sched, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    className="col-span-5 flex h-9 rounded-md border border-input bg-card px-2 text-xs"
                    value={sched.day_of_week}
                    onChange={(e) => {
                      const next = [...clsForm.schedules];
                      next[idx] = { ...next[idx], day_of_week: Number(e.target.value) };
                      setClsForm((f) => ({ ...f, schedules: next }));
                    }}
                  >
                    {Object.entries(WEEKDAY_FULL_LABELS).map(([day, label]) => (
                      <option key={day} value={day}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <Input
                    type="time"
                    className="col-span-3 text-xs"
                    value={sched.start_time}
                    onChange={(e) => {
                      const next = [...clsForm.schedules];
                      next[idx] = { ...next[idx], start_time: e.target.value };
                      setClsForm((f) => ({ ...f, schedules: next }));
                    }}
                  />
                  <Input
                    type="time"
                    className="col-span-3 text-xs"
                    value={sched.end_time}
                    onChange={(e) => {
                      const next = [...clsForm.schedules];
                      next[idx] = { ...next[idx], end_time: e.target.value };
                      setClsForm((f) => ({ ...f, schedules: next }));
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="col-span-1"
                    onClick={() =>
                      setClsForm((f) => ({
                        ...f,
                        schedules: f.schedules.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              ))}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setClsOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingCls}>
                {savingCls && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar turma
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
