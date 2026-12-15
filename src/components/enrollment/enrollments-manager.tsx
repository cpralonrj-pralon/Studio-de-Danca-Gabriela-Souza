"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  CircleDollarSign,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import {
  changeEnrollmentStatusAction,
  createEnrollmentAction,
  transferEnrollmentClassAction,
  updateEnrollmentFinancialAction,
} from "@/actions/enrollments.actions";
import {
  formatCents,
  formatDateBR,
  formatDateTimeBR,
  parseCurrencyInputToCents,
} from "@/lib/formatters";
import {
  calculateEffectiveMonthlyFeeCents,
  ENROLLMENT_HISTORY_ACTION_LABELS,
  ENROLLMENT_STATUS_LABELS,
} from "@/lib/school/formatters";
import type {
  ClassWithDetails,
  EnrollmentHistoryRecord,
  EnrollmentListItem,
  EnrollmentStatus,
  GuardianRecord,
  ModalityRecord,
} from "@/types/school";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

export function EnrollmentsManager({
  enrollments,
  historyByEnrollment,
  students,
  guardians,
  modalities,
  classes,
  canManage,
}: {
  enrollments: EnrollmentListItem[];
  historyByEnrollment: Record<string, EnrollmentHistoryRecord[]>;
  students: Array<{ id: string; full_name: string }>;
  guardians: GuardianRecord[];
  modalities: ModalityRecord[];
  classes: ClassWithDetails[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Nova matricula
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createForm, setCreateForm] = useState({
    student_id: students[0]?.id ?? "",
    financial_guardian_id: guardians[0]?.id ?? "",
    modality_id: modalities[0]?.id ?? "",
    class_id: "",
    start_date: new Date().toISOString().slice(0, 10),
    enrollmentFeeReais: modalities[0]
      ? (modalities[0].default_enrollment_fee_cents / 100).toFixed(2).replace(".", ",")
      : "120,00",
    monthlyFeeReais: modalities[0]
      ? (modalities[0].default_monthly_fee_cents / 100).toFixed(2).replace(".", ",")
      : "200,00",
    discountReais: "0,00",
    discount_percent: 0,
    scholarship_percent: 0,
    due_day: 10,
    notes: "",
  });

  // Modais de operacao
  const [transferTarget, setTransferTarget] = useState<EnrollmentListItem | null>(null);
  const [transferClassId, setTransferClassId] = useState("");
  const [transferReason, setTransferReason] = useState("");

  const [financialTarget, setFinancialTarget] = useState<EnrollmentListItem | null>(null);
  const [financialForm, setFinancialForm] = useState({
    monthlyFeeReais: "0,00",
    discountReais: "0,00",
    discount_percent: 0,
    scholarship_percent: 0,
    due_day: 10,
    reason: "",
  });

  const [statusTarget, setStatusTarget] = useState<EnrollmentListItem | null>(null);
  const [statusAction, setStatusAction] = useState<
    "renewed" | "suspended" | "paused" | "reactivated" | "cancelled"
  >("renewed");
  const [statusReason, setStatusReason] = useState("");

  const [historyTarget, setHistoryTarget] = useState<EnrollmentListItem | null>(null);

  const filtered = enrollments.filter((en) => {
    if (statusFilter && en.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      en.enrollment_number.toLowerCase().includes(q) ||
      en.student_name.toLowerCase().includes(q) ||
      en.guardian_name.toLowerCase().includes(q) ||
      en.modality_name.toLowerCase().includes(q) ||
      (en.class_name ?? "").toLowerCase().includes(q)
    );
  });

  const classesForSelectedModality = classes.filter(
    (c) =>
      c.modality_id === createForm.modality_id &&
      (c.status === "active" || c.status === "full")
  );

  const previewEffectiveMonthly = calculateEffectiveMonthlyFeeCents({
    monthly_fee_cents: parseCurrencyInputToCents(createForm.monthlyFeeReais),
    discount_cents: parseCurrencyInputToCents(createForm.discountReais),
    discount_percent: createForm.discount_percent,
    scholarship_percent: createForm.scholarship_percent,
  });

  function handleModalityChange(modId: string) {
    const mod = modalities.find((m) => m.id === modId);
    setCreateForm((f) => ({
      ...f,
      modality_id: modId,
      class_id: "",
      enrollmentFeeReais: mod
        ? (mod.default_enrollment_fee_cents / 100).toFixed(2).replace(".", ",")
        : f.enrollmentFeeReais,
      monthlyFeeReais: mod
        ? (mod.default_monthly_fee_cents / 100).toFixed(2).replace(".", ",")
        : f.monthlyFeeReais,
    }));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await createEnrollmentAction({
      student_id: createForm.student_id,
      financial_guardian_id: createForm.financial_guardian_id,
      modality_id: createForm.modality_id,
      class_id: createForm.class_id || null,
      start_date: createForm.start_date,
      enrollment_fee_cents: parseCurrencyInputToCents(createForm.enrollmentFeeReais),
      monthly_fee_cents: parseCurrencyInputToCents(createForm.monthlyFeeReais),
      discount_cents: parseCurrencyInputToCents(createForm.discountReais),
      discount_percent: Number(createForm.discount_percent),
      scholarship_percent: Number(createForm.scholarship_percent),
      due_day: Number(createForm.due_day),
      notes: createForm.notes || null,
    });
    setSaving(false);

    if (!res.success || !res.data) {
      toast.error(res.error ?? "Erro ao criar matrícula.");
      return;
    }

    toast.success(`Matrícula ${res.data.enrollment_number} registrada com sucesso!`);
    setCreateOpen(false);
    router.refresh();
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!transferTarget) return;
    setSaving(true);
    const res = await transferEnrollmentClassAction({
      enrollment_id: transferTarget.id,
      new_class_id: transferClassId,
      reason: transferReason,
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao transferir turma.");
      return;
    }
    toast.success("Transferência de turma concluída e registrada no histórico.");
    setTransferTarget(null);
    setTransferReason("");
    router.refresh();
  }

  function openFinancialModal(en: EnrollmentListItem) {
    setFinancialTarget(en);
    setFinancialForm({
      monthlyFeeReais: (en.monthly_fee_cents / 100).toFixed(2).replace(".", ","),
      discountReais: (en.discount_cents / 100).toFixed(2).replace(".", ","),
      discount_percent: en.discount_percent,
      scholarship_percent: en.scholarship_percent,
      due_day: en.due_day,
      reason: "",
    });
  }

  async function handleFinancialUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!financialTarget) return;
    setSaving(true);
    const res = await updateEnrollmentFinancialAction({
      enrollment_id: financialTarget.id,
      monthly_fee_cents: parseCurrencyInputToCents(financialForm.monthlyFeeReais),
      discount_cents: parseCurrencyInputToCents(financialForm.discountReais),
      discount_percent: Number(financialForm.discount_percent),
      scholarship_percent: Number(financialForm.scholarship_percent),
      due_day: Number(financialForm.due_day),
      reason: financialForm.reason,
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao atualizar valores.");
      return;
    }
    toast.success("Valores futuros atualizados (cobranças anteriores preservadas).");
    setFinancialTarget(null);
    router.refresh();
  }

  async function handleStatusChange(e: React.FormEvent) {
    e.preventDefault();
    if (!statusTarget) return;
    setSaving(true);
    const res = await changeEnrollmentStatusAction({
      enrollment_id: statusTarget.id,
      action: statusAction,
      reason: statusReason,
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao alterar status da matrícula.");
      return;
    }
    toast.success("Status da matrícula atualizado com histórico.");
    setStatusTarget(null);
    setStatusReason("");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative max-w-sm flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar matrícula, aluno, responsável, turma..."
              className="pl-8"
            />
          </div>
          <select
            className="flex h-9 rounded-md border border-input bg-card px-2.5 text-sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Todos os status</option>
            {(["active", "suspended", "paused", "cancelled", "completed"] as EnrollmentStatus[]).map(
              (s) => (
                <option key={s} value={s}>
                  {ENROLLMENT_STATUS_LABELS[s]}
                </option>
              )
            )}
          </select>
        </div>

        {canManage && (
          <Button
            size="sm"
            onClick={() => setCreateOpen(true)}
            disabled={students.length === 0 || guardians.length === 0 || modalities.length === 0}
          >
            <Plus className="h-4 w-4" />
            Nova Matrícula
          </Button>
        )}
      </div>

      {canManage && (students.length === 0 || guardians.length === 0 || modalities.length === 0) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Para criar uma matrícula, certifique-se de ter ao menos <strong>1 aluno</strong>,{" "}
          <strong>1 responsável</strong> e <strong>1 modalidade</strong> cadastrados.
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <p className="py-14 text-center text-sm text-muted-foreground">
              Nenhuma matrícula encontrada.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Matrícula</TableHead>
                  <TableHead>Aluno / Resp. Financeiro</TableHead>
                  <TableHead>Modalidade / Turma</TableHead>
                  <TableHead>Mensalidade Líq.</TableHead>
                  <TableHead>Venc.</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((en) => (
                  <TableRow key={en.id}>
                    <TableCell className="text-xs">
                      <p className="font-mono font-semibold">{en.enrollment_number}</p>
                      <p className="text-muted-foreground">Início: {formatDateBR(en.start_date)}</p>
                    </TableCell>
                    <TableCell className="text-xs">
                      <Link
                        href={`/admin/alunos/${en.student_id}`}
                        className="font-medium text-foreground hover:underline"
                      >
                        {en.student_name}
                      </Link>
                      <p className="text-muted-foreground">Fin.: {en.guardian_name}</p>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-medium">{en.modality_name}</p>
                      <p className="text-muted-foreground">{en.class_name ?? "Sem turma"}</p>
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      <p className="font-semibold text-primary">
                        {formatCents(calculateEffectiveMonthlyFeeCents(en))}
                      </p>
                      <p className="text-muted-foreground">
                        Base {formatCents(en.monthly_fee_cents)}
                        {en.scholarship_percent > 0 ? ` · Bolsa ${en.scholarship_percent}%` : ""}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs">Dia {en.due_day}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          en.status === "active"
                            ? "success"
                            : en.status === "cancelled"
                              ? "destructive"
                              : "warning"
                        }
                      >
                        {ENROLLMENT_STATUS_LABELS[en.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Histórico"
                          onClick={() => setHistoryTarget(en)}
                        >
                          <History className="h-4 w-4" />
                        </Button>
                        {canManage && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Transferir turma"
                              onClick={() => {
                                setTransferTarget(en);
                                setTransferClassId("");
                                setTransferReason("");
                              }}
                            >
                              <ArrowLeftRight className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Atualizar valores futuros"
                              onClick={() => openFinancialModal(en)}
                            >
                              <CircleDollarSign className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setStatusTarget(en);
                                setStatusAction(en.status === "active" ? "paused" : "reactivated");
                                setStatusReason("");
                              }}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Status
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* DIALOG NOVA MATRICULA */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nova Matrícula</DialogTitle>
            <DialogDescription>
              Vincula aluno, responsável financeiro, modalidade, turma (com validação de vagas) e
              condições contratuais.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Aluno *</Label>
                <select
                  required
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={createForm.student_id}
                  onChange={(e) => setCreateForm((f) => ({ ...f, student_id: e.target.value }))}
                >
                  <option value="">Selecione...</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Responsável Financeiro *</Label>
                <select
                  required
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={createForm.financial_guardian_id}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, financial_guardian_id: e.target.value }))
                  }
                >
                  <option value="">Selecione...</option>
                  {guardians.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.full_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Modalidade *</Label>
                <select
                  required
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={createForm.modality_id}
                  onChange={(e) => handleModalityChange(e.target.value)}
                >
                  <option value="">Selecione...</option>
                  {modalities.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Turma (opcional)</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={createForm.class_id}
                  onChange={(e) => setCreateForm((f) => ({ ...f, class_id: e.target.value }))}
                >
                  <option value="">Sem turma definida agora</option>
                  {classesForSelectedModality.map((c) => (
                    <option
                      key={c.id}
                      value={c.id}
                      disabled={c.active_students_count >= c.capacity}
                    >
                      {c.name} ({c.active_students_count}/{c.capacity} vagas)
                      {c.active_students_count >= c.capacity ? " — LOTADA" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Data de início *</Label>
                <Input
                  type="date"
                  required
                  value={createForm.start_date}
                  onChange={(e) => setCreateForm((f) => ({ ...f, start_date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Taxa de matrícula (R$)</Label>
                <Input
                  value={createForm.enrollmentFeeReais}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, enrollmentFeeReais: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Mensalidade base (R$)</Label>
                <Input
                  value={createForm.monthlyFeeReais}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, monthlyFeeReais: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label>Desconto (R$)</Label>
                <Input
                  value={createForm.discountReais}
                  onChange={(e) => setCreateForm((f) => ({ ...f, discountReais: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Desconto (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={createForm.discount_percent}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, discount_percent: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Bolsa (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={createForm.scholarship_percent}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, scholarship_percent: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Dia venc. (1–28)</Label>
                <Input
                  type="number"
                  min={1}
                  max={28}
                  value={createForm.due_day}
                  onChange={(e) => setCreateForm((f) => ({ ...f, due_day: Number(e.target.value) }))}
                />
              </div>
            </div>

            <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs flex items-center justify-between">
              <span className="text-muted-foreground">Mensalidade líquida estimada:</span>
              <span className="text-sm font-bold text-primary tabular-nums">
                {formatCents(previewEffectiveMonthly)}
              </span>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirmar Matrícula
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG TRANSFERENCIA */}
      <Dialog open={Boolean(transferTarget)} onOpenChange={(o) => !o && setTransferTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Transferir Turma — {transferTarget?.student_name}</DialogTitle>
            <DialogDescription>
              A vaga na nova turma é validada atomicamente antes de liberar a turma atual.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleTransfer} className="space-y-3">
            <div className="space-y-1">
              <Label>Nova turma *</Label>
              <select
                required
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={transferClassId}
                onChange={(e) => setTransferClassId(e.target.value)}
              >
                <option value="">Selecione...</option>
                {classes
                  .filter((c) => c.id !== transferTarget?.class_id && c.status !== "archived")
                  .map((c) => (
                    <option
                      key={c.id}
                      value={c.id}
                      disabled={c.active_students_count >= c.capacity}
                    >
                      {c.name} — {c.modality_name} ({c.active_students_count}/{c.capacity})
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Motivo da transferência *</Label>
              <Input
                required
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="Ex.: Mudança de turno escolar"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTransferTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Transferir
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG VALORES FUTUROS */}
      <Dialog open={Boolean(financialTarget)} onOpenChange={(o) => !o && setFinancialTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Atualizar Valores Futuros</DialogTitle>
            <DialogDescription>
              Altera apenas as condições vigentes da matrícula {financialTarget?.enrollment_number}.
              Cobranças antigas nunca são modificadas.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleFinancialUpdate} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Mensalidade base (R$)</Label>
                <Input
                  value={financialForm.monthlyFeeReais}
                  onChange={(e) =>
                    setFinancialForm((f) => ({ ...f, monthlyFeeReais: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Desconto fixo (R$)</Label>
                <Input
                  value={financialForm.discountReais}
                  onChange={(e) =>
                    setFinancialForm((f) => ({ ...f, discountReais: e.target.value }))
                  }
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Desconto (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={financialForm.discount_percent}
                  onChange={(e) =>
                    setFinancialForm((f) => ({ ...f, discount_percent: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Bolsa (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={financialForm.scholarship_percent}
                  onChange={(e) =>
                    setFinancialForm((f) => ({
                      ...f,
                      scholarship_percent: Number(e.target.value),
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Dia venc.</Label>
                <Input
                  type="number"
                  min={1}
                  max={28}
                  value={financialForm.due_day}
                  onChange={(e) =>
                    setFinancialForm((f) => ({ ...f, due_day: Number(e.target.value) }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Motivo da alteração *</Label>
              <Input
                required
                value={financialForm.reason}
                onChange={(e) => setFinancialForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="Ex.: Concessão de bolsa parcial 2026"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFinancialTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar alteração
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG ALTERAR STATUS */}
      <Dialog open={Boolean(statusTarget)} onOpenChange={(o) => !o && setStatusTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alterar Situação — {statusTarget?.enrollment_number}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleStatusChange} className="space-y-3">
            <div className="space-y-1">
              <Label>Ação *</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={statusAction}
                onChange={(e) =>
                  setStatusAction(
                    e.target.value as
                      | "renewed"
                      | "suspended"
                      | "paused"
                      | "reactivated"
                      | "cancelled"
                  )
                }
              >
                <option value="renewed">Renovar matrícula</option>
                <option value="reactivated">Reativar matrícula</option>
                <option value="paused">Trancar matrícula (libera vaga na turma)</option>
                <option value="suspended">Suspender matrícula</option>
                <option value="cancelled">Cancelar matrícula (libera vaga na turma)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Motivo *</Label>
              <Input
                required
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="Descreva o motivo da movimentação"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setStatusTarget(null)}>
                Voltar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirmar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG HISTORICO */}
      <Dialog open={Boolean(historyTarget)} onOpenChange={(o) => !o && setHistoryTarget(null)}>
        <DialogContent className="sm:max-w-xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Histórico — {historyTarget?.enrollment_number}</DialogTitle>
            <DialogDescription>{historyTarget?.student_name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {(historyTarget ? historyByEnrollment[historyTarget.id] ?? [] : []).map((h) => (
              <div key={h.id} className="rounded-lg border border-border p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="outline">
                    {ENROLLMENT_HISTORY_ACTION_LABELS[h.action] ?? h.action}
                  </Badge>
                  <span className="text-muted-foreground">{formatDateTimeBR(h.created_at)}</span>
                </div>
                {h.reason && <p className="text-foreground">{h.reason}</p>}
                <p className="text-muted-foreground">Por: {h.actor_name ?? "Sistema"}</p>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
