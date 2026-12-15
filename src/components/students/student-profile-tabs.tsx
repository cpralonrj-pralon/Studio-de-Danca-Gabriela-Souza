"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Download,
  FileText,
  History,
  Loader2,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Unlink,
  Upload,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteStudentDocumentAction,
  getStudentDocumentSignedUrlAction,
  uploadStudentDocumentAction,
  upsertStudentAction,
} from "@/actions/students.actions";
import {
  linkStudentGuardianAction,
  unlinkStudentGuardianAction,
  upsertGuardianAction,
} from "@/actions/guardians.actions";
import { transferEnrollmentClassAction } from "@/actions/enrollments.actions";
import { formatCents, formatDateBR, formatDateTimeBR, formatTimeBR } from "@/lib/formatters";
import {
  ATTENDANCE_STATUS_LABELS,
  calculateAge,
  calculateEffectiveMonthlyFeeCents,
  DOCUMENT_TYPE_LABELS,
  ENROLLMENT_HISTORY_ACTION_LABELS,
  ENROLLMENT_STATUS_LABELS,
  formatCpf,
  STUDENT_STATUS_LABELS,
  WEEKDAY_SHORT_LABELS,
} from "@/lib/school/formatters";
import { CHARGE_STATUS_LABELS } from "@/lib/financial/engine";
import type { BillingReceiptListItem, ChargeListItem } from "@/types/financial";
import type { StudentDetailData } from "@/lib/queries/school";
import type {
  ClassWithDetails,
  GuardianRecord,
  StudentDocumentType,
  StudentStatus,
} from "@/types/school";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
import {
  WhatsAppContactPanel,
  type WhatsAppHistoryItem,
} from "@/components/communications/whatsapp-contact-panel";

const ALL_STATUSES: StudentStatus[] = [
  "pre_registered",
  "active",
  "inactive",
  "paused",
  "cancelled",
];

const DOC_TYPES: StudentDocumentType[] = [
  "rg_cpf",
  "medical_certificate",
  "enrollment_contract",
  "image_consent",
  "photo",
  "other",
];

export function StudentProfileTabs({
  detail,
  allGuardians,
  availableClasses = [],
  studentCharges = [],
  studentReceipts = [],
  canManage,
  canManageGuardians,
  canManageEnrollments = false,
  schoolName = "Escola de Dança",
  whatsappApiConfigured = false,
  recentWhatsApp = [],
  linkedLeadId = null,
}: {
  detail: StudentDetailData;
  allGuardians: GuardianRecord[];
  availableClasses?: ClassWithDetails[];
  studentCharges?: ChargeListItem[];
  studentReceipts?: BillingReceiptListItem[];
  canManage: boolean;
  canManageGuardians: boolean;
  canManageEnrollments?: boolean;
  schoolName?: string;
  whatsappApiConfigured?: boolean;
  recentWhatsApp?: WhatsAppHistoryItem[];
  linkedLeadId?: string | null;
}) {
  const router = useRouter();
  const { student } = detail;

  // Aba 1: Dados pessoais
  const [personalForm, setPersonalForm] = useState({
    full_name: student.full_name,
    birth_date: student.birth_date ?? "",
    cpf: student.cpf ?? "",
    phone: student.phone ?? "",
    email: student.email ?? "",
    address: student.address ?? "",
    joined_at: student.joined_at,
    status: student.status,
    notes: student.notes ?? "",
  });
  const [savingPersonal, setSavingPersonal] = useState(false);

  // Aba 2: Vincular responsavel existente ou criar novo
  const [linkOpen, setLinkOpen] = useState(false);
  const [createGuardianMode, setCreateGuardianMode] = useState(false);
  const [selectedGuardianId, setSelectedGuardianId] = useState(allGuardians[0]?.id ?? "");
  const [newGuardian, setNewGuardian] = useState({
    full_name: "",
    cpf: "",
    phone: "",
    whatsapp: "",
    email: "",
  });
  const [linkMeta, setLinkMeta] = useState({
    relationship: "Mãe",
    is_legal_guardian: true,
    is_financial_guardian: true,
    is_primary_contact: detail.guardians.length === 0,
  });
  const [savingLink, setSavingLink] = useState(false);

  // Aba 4: Vincular aluno a uma turma (via matrícula ativa)
  const activeEnrollments = detail.enrollments.filter((e) => e.status === "active");
  const selectableClasses = availableClasses.filter(
    (c) => c.status === "active" || c.status === "full"
  );
  const [assignClassOpen, setAssignClassOpen] = useState(false);
  const [assignEnrollmentId, setAssignEnrollmentId] = useState(activeEnrollments[0]?.id ?? "");
  const [assignClassId, setAssignClassId] = useState(selectableClasses[0]?.id ?? "");
  const [assignReason, setAssignReason] = useState("Enturmação pela ficha do aluno");
  const [savingAssignClass, setSavingAssignClass] = useState(false);

  // Aba 7: Upload documento privado
  const [docType, setDocType] = useState<StudentDocumentType>("enrollment_contract");
  const [docTitle, setDocTitle] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  async function handleSavePersonal(e: React.FormEvent) {
    e.preventDefault();
    setSavingPersonal(true);
    const res = await upsertStudentAction(personalForm, student.id);
    setSavingPersonal(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao atualizar dados do aluno.");
      return;
    }
    toast.success("Dados do aluno atualizados.");
    router.refresh();
  }

  async function handleLinkGuardian(e: React.FormEvent) {
    e.preventDefault();
    setSavingLink(true);
    let guardianId = selectedGuardianId;

    if (createGuardianMode) {
      const created = await upsertGuardianAction(newGuardian);
      if (!created.success || !created.data) {
        setSavingLink(false);
        toast.error(created.error ?? "Erro ao cadastrar responsável.");
        return;
      }
      guardianId = created.data.id;
    }

    if (!guardianId) {
      setSavingLink(false);
      toast.error("Selecione ou cadastre um responsável.");
      return;
    }

    const res = await linkStudentGuardianAction({
      student_id: student.id,
      guardian_id: guardianId,
      ...linkMeta,
    });
    setSavingLink(false);

    if (!res.success) {
      toast.error(res.error ?? "Erro ao vincular responsável.");
      return;
    }

    toast.success("Responsável vinculado ao aluno!");
    setLinkOpen(false);
    setCreateGuardianMode(false);
    setNewGuardian({ full_name: "", cpf: "", phone: "", whatsapp: "", email: "" });
    router.refresh();
  }

  async function handleUnlinkGuardian(linkId: string) {
    const res = await unlinkStudentGuardianAction(linkId, student.id);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao remover vínculo.");
      return;
    }
    toast.success("Vínculo removido.");
    router.refresh();
  }

  async function handleAssignClass(e: React.FormEvent) {
    e.preventDefault();
    if (!assignEnrollmentId) {
      toast.error("Selecione uma matrícula ativa do aluno.");
      return;
    }
    if (!assignClassId) {
      toast.error("Selecione uma turma.");
      return;
    }
    setSavingAssignClass(true);
    const res = await transferEnrollmentClassAction({
      enrollment_id: assignEnrollmentId,
      new_class_id: assignClassId,
      reason: assignReason.trim() || "Enturmação pela ficha do aluno",
    });
    setSavingAssignClass(false);
    if (!res.success) {
      toast.error(res.error ?? "Não foi possível vincular o aluno à turma.");
      return;
    }
    toast.success("Aluno vinculado à turma com sucesso!");
    setAssignClassOpen(false);
    router.refresh();
  }

  async function handleUploadDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!docFile) {
      toast.error("Selecione um arquivo.");
      return;
    }
    setUploadingDoc(true);
    const fd = new FormData();
    fd.set("student_id", student.id);
    fd.set("document_type", docType);
    fd.set("title", docTitle.trim() || DOCUMENT_TYPE_LABELS[docType]);
    fd.set("file", docFile);

    const res = await uploadStudentDocumentAction(fd);
    setUploadingDoc(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao enviar documento.");
      return;
    }
    toast.success("Documento armazenado com segurança no Storage privado.");
    setDocTitle("");
    setDocFile(null);
    router.refresh();
  }

  async function handleOpenDoc(documentId: string) {
    const res = await getStudentDocumentSignedUrlAction(documentId);
    if (!res.success || !res.data) {
      toast.error(res.error ?? "Erro ao abrir documento.");
      return;
    }
    window.open(res.data.url, "_blank", "noopener,noreferrer");
  }

  async function handleDeleteDoc(documentId: string) {
    const res = await deleteStudentDocumentAction(documentId, student.id);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao excluir documento.");
      return;
    }
    toast.success("Documento removido.");
    router.refresh();
  }

  // Estatisticas de frequencia
  const validAttendance = detail.attendance.filter((a) => a.status !== "class_cancelled");
  const presentCount = validAttendance.filter((a) => a.status === "present").length;
  const absentCount = validAttendance.filter((a) => a.status === "absent").length;
  const justifiedCount = validAttendance.filter((a) => a.status === "justified").length;
  const presencePct =
    validAttendance.length > 0 ? Math.round((presentCount / validAttendance.length) * 100) : null;

  const age = calculateAge(student.birth_date);

  return (
    <Tabs defaultValue="personal" className="space-y-4">
      <TabsList className="flex flex-wrap h-auto gap-1">
        <TabsTrigger value="personal">1. Dados pessoais</TabsTrigger>
        <TabsTrigger value="guardians">2. Responsáveis ({detail.guardians.length})</TabsTrigger>
        <TabsTrigger value="enrollments">3. Matrículas ({detail.enrollments.length})</TabsTrigger>
        <TabsTrigger value="classes">4. Turmas ({detail.classes.length})</TabsTrigger>
        <TabsTrigger value="attendance">5. Frequência ({detail.attendance.length})</TabsTrigger>
        <TabsTrigger value="financial">6. Financeiro</TabsTrigger>
        <TabsTrigger value="documents">7. Documentos ({detail.documents.length})</TabsTrigger>
        <TabsTrigger value="history">8. Histórico ({detail.history.length})</TabsTrigger>
      </TabsList>

      {/* ABA 1: DADOS PESSOAIS + CONTATO WHATSAPP */}
      <TabsContent value="personal">
        <div className="grid gap-6 xl:grid-cols-[1fr_420px] xl:items-start">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-4">
                {detail.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={detail.photoUrl}
                    alt={student.full_name}
                    className="h-16 w-16 rounded-full object-cover border border-border"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-lg font-semibold text-accent-foreground">
                    {student.full_name
                      .split(" ")
                      .slice(0, 2)
                      .map((n) => n[0])
                      .join("")
                      .toUpperCase()}
                  </div>
                )}
                <div>
                  <CardTitle>{student.full_name}</CardTitle>
                  <CardDescription>
                    {age !== null ? `${age} anos · ` : ""}
                    Ingresso em {formatDateBR(student.joined_at)} · Status:{" "}
                    {STUDENT_STATUS_LABELS[student.status]}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSavePersonal} className="space-y-4 max-w-3xl">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Nome completo *</Label>
                    <Input
                      disabled={!canManage}
                      value={personalForm.full_name}
                      onChange={(e) =>
                        setPersonalForm((f) => ({ ...f, full_name: e.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Status</Label>
                    <select
                      disabled={!canManage}
                      className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                      value={personalForm.status}
                      onChange={(e) =>
                        setPersonalForm((f) => ({ ...f, status: e.target.value as StudentStatus }))
                      }
                    >
                      {ALL_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {STUDENT_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Data de nascimento</Label>
                    <Input
                      type="date"
                      disabled={!canManage}
                      value={personalForm.birth_date}
                      onChange={(e) =>
                        setPersonalForm((f) => ({ ...f, birth_date: e.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>CPF</Label>
                    <Input
                      disabled={!canManage}
                      value={personalForm.cpf}
                      onChange={(e) => setPersonalForm((f) => ({ ...f, cpf: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Data de ingresso</Label>
                    <Input
                      type="date"
                      disabled={!canManage}
                      value={personalForm.joined_at}
                      onChange={(e) =>
                        setPersonalForm((f) => ({ ...f, joined_at: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Telefone</Label>
                    <Input
                      disabled={!canManage}
                      value={personalForm.phone}
                      onChange={(e) => setPersonalForm((f) => ({ ...f, phone: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>E-mail</Label>
                    <Input
                      type="email"
                      disabled={!canManage}
                      value={personalForm.email}
                      onChange={(e) => setPersonalForm((f) => ({ ...f, email: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Endereço</Label>
                  <Input
                    disabled={!canManage}
                    value={personalForm.address}
                    onChange={(e) => setPersonalForm((f) => ({ ...f, address: e.target.value }))}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Observações</Label>
                  <Textarea
                    disabled={!canManage}
                    value={personalForm.notes}
                    onChange={(e) => setPersonalForm((f) => ({ ...f, notes: e.target.value }))}
                  />
                </div>

                {canManage && (
                  <Button type="submit" disabled={savingPersonal}>
                    {savingPersonal ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Salvar alterações
                  </Button>
                )}
              </form>
            </CardContent>
          </Card>

          <WhatsAppContactPanel
            contactName={student.full_name}
            defaultPhone={
              personalForm.phone ||
              detail.guardians[0]?.guardian?.whatsapp ||
              detail.guardians[0]?.guardian?.phone
            }
            schoolName={schoolName}
            studentId={student.id}
            guardianId={detail.guardians[0]?.guardian?.id ?? null}
            leadId={linkedLeadId}
            whatsappApiConfigured={whatsappApiConfigured}
            recentMessages={recentWhatsApp}
          />
        </div>
      </TabsContent>

      {/* ABA 2: RESPONSAVEIS */}
      <TabsContent value="guardians">
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Responsáveis Vinculados</CardTitle>
              <CardDescription>
                Permite múltiplos responsáveis com distinção entre Responsável Legal e Responsável
                Financeiro.
              </CardDescription>
            </div>
            {canManageGuardians && (
              <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
                <DialogTrigger asChild>
                  <Button size="sm">
                    <UserPlus className="h-4 w-4" />
                    Vincular Responsável
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Vincular Responsável ao Aluno</DialogTitle>
                  </DialogHeader>
                  <form onSubmit={handleLinkGuardian} className="space-y-4">
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={!createGuardianMode ? "secondary" : "outline"}
                        onClick={() => setCreateGuardianMode(false)}
                      >
                        Selecionar existente
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={createGuardianMode ? "secondary" : "outline"}
                        onClick={() => setCreateGuardianMode(true)}
                      >
                        Cadastrar novo
                      </Button>
                    </div>

                    {!createGuardianMode ? (
                      <div className="space-y-1">
                        <Label>Responsável *</Label>
                        <select
                          className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                          value={selectedGuardianId}
                          onChange={(e) => setSelectedGuardianId(e.target.value)}
                        >
                          <option value="">Selecione...</option>
                          {allGuardians.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.full_name} {g.cpf ? `(${formatCpf(g.cpf)})` : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-lg border border-border p-3">
                        <div className="space-y-1">
                          <Label>Nome completo *</Label>
                          <Input
                            required
                            value={newGuardian.full_name}
                            onChange={(e) =>
                              setNewGuardian((g) => ({ ...g, full_name: e.target.value }))
                            }
                          />
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="space-y-1">
                            <Label>CPF</Label>
                            <Input
                              value={newGuardian.cpf}
                              onChange={(e) =>
                                setNewGuardian((g) => ({ ...g, cpf: e.target.value }))
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label>WhatsApp</Label>
                            <Input
                              value={newGuardian.whatsapp}
                              onChange={(e) =>
                                setNewGuardian((g) => ({ ...g, whatsapp: e.target.value }))
                              }
                            />
                          </div>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="space-y-1">
                            <Label>Telefone</Label>
                            <Input
                              value={newGuardian.phone}
                              onChange={(e) =>
                                setNewGuardian((g) => ({ ...g, phone: e.target.value }))
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label>E-mail</Label>
                            <Input
                              type="email"
                              value={newGuardian.email}
                              onChange={(e) =>
                                setNewGuardian((g) => ({ ...g, email: e.target.value }))
                              }
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <Label>Parentesco *</Label>
                      <Input
                        required
                        value={linkMeta.relationship}
                        onChange={(e) =>
                          setLinkMeta((m) => ({ ...m, relationship: e.target.value }))
                        }
                        placeholder="Ex.: Mãe, Pai, Avó, Próprio aluno"
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <Checkbox
                          checked={linkMeta.is_legal_guardian}
                          onCheckedChange={(v) =>
                            setLinkMeta((m) => ({ ...m, is_legal_guardian: Boolean(v) }))
                          }
                        />
                        Responsável Legal
                      </label>
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <Checkbox
                          checked={linkMeta.is_financial_guardian}
                          onCheckedChange={(v) =>
                            setLinkMeta((m) => ({ ...m, is_financial_guardian: Boolean(v) }))
                          }
                        />
                        Responsável Financeiro
                      </label>
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <Checkbox
                          checked={linkMeta.is_primary_contact}
                          onCheckedChange={(v) =>
                            setLinkMeta((m) => ({ ...m, is_primary_contact: Boolean(v) }))
                          }
                        />
                        Contato principal
                      </label>
                    </div>

                    <DialogFooter>
                      <Button type="button" variant="outline" onClick={() => setLinkOpen(false)}>
                        Cancelar
                      </Button>
                      <Button type="submit" disabled={savingLink}>
                        {savingLink && <Loader2 className="h-4 w-4 animate-spin" />}
                        Salvar vínculo
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {detail.guardians.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                Nenhum responsável vinculado ainda.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Responsável</TableHead>
                    <TableHead>Parentesco</TableHead>
                    <TableHead>Papéis</TableHead>
                    <TableHead>Contato</TableHead>
                    {canManageGuardians && <TableHead className="text-right">Ação</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.guardians.map((link) => (
                    <TableRow key={link.id}>
                      <TableCell>
                        <p className="font-medium">{link.guardian?.full_name ?? "—"}</p>
                        <p className="text-xs text-muted-foreground">
                          CPF: {formatCpf(link.guardian?.cpf)}
                        </p>
                      </TableCell>
                      <TableCell className="text-sm">{link.relationship}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {link.is_legal_guardian && <Badge variant="outline">Legal</Badge>}
                          {link.is_financial_guardian && (
                            <Badge variant="success">Financeiro</Badge>
                          )}
                          {link.is_primary_contact && <Badge variant="secondary">Principal</Badge>}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <div>{link.guardian?.whatsapp || link.guardian?.phone || "—"}</div>
                        <div>{link.guardian?.email || ""}</div>
                      </TableCell>
                      {canManageGuardians && (
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleUnlinkGuardian(link.id)}
                          >
                            <Unlink className="h-3.5 w-3.5" />
                            Desvincular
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

      {/* ABA 3: MATRICULAS */}
      <TabsContent value="enrollments">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Matrículas do Aluno</CardTitle>
              <CardDescription>Contratos ativos, suspensos, trancados e encerrados.</CardDescription>
            </div>
            {canManage && (
              <Button size="sm" asChild>
                <Link href="/admin/matriculas">
                  <Plus className="h-4 w-4" />
                  Gerenciar Matrículas
                </Link>
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {detail.enrollments.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                Nenhuma matrícula registrada para este aluno.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Modalidade / Turma</TableHead>
                    <TableHead>Resp. Financeiro</TableHead>
                    <TableHead>Mensalidade Líq.</TableHead>
                    <TableHead>Vencimento</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.enrollments.map((en) => {
                    const effective = calculateEffectiveMonthlyFeeCents(en);
                    return (
                      <TableRow key={en.id}>
                        <TableCell className="font-mono text-xs font-semibold">
                          {en.enrollment_number}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium text-sm">{en.modality_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {en.class_name ?? "Sem turma vinculada"}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs">{en.guardian_name}</TableCell>
                        <TableCell className="text-xs font-semibold tabular-nums">
                          {formatCents(effective)}
                          {en.scholarship_percent > 0 && (
                            <span className="ml-1 text-emerald-700">
                              (Bolsa {en.scholarship_percent}%)
                            </span>
                          )}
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
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      {/* ABA 4: TURMAS */}
      <TabsContent value="classes">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Turmas e Horários</CardTitle>
              <CardDescription>Turmas ativas e histórico de enturmações do aluno.</CardDescription>
            </div>
            {canManageEnrollments && (
              <Dialog open={assignClassOpen} onOpenChange={setAssignClassOpen}>
                <DialogTrigger asChild>
                  <Button size="sm">
                    <Plus className="h-4 w-4" />
                    Vincular a uma turma
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-md">
                  <DialogHeader>
                    <DialogTitle>Vincular aluno a uma turma</DialogTitle>
                  </DialogHeader>
                  {activeEnrollments.length === 0 ? (
                    <div className="space-y-4 py-2 text-sm text-muted-foreground">
                      <p>
                        Para vincular <strong>{student.full_name}</strong> a uma turma, primeiro é
                        necessário ter uma matrícula ativa.
                      </p>
                      <Button asChild className="w-full">
                        <Link href="/admin/matriculas">Ir para Matrículas e criar nova</Link>
                      </Button>
                    </div>
                  ) : selectableClasses.length === 0 ? (
                    <div className="space-y-4 py-2 text-sm text-muted-foreground">
                      <p>Nenhuma turma ativa cadastrada ainda.</p>
                      <Button asChild className="w-full">
                        <Link href="/admin/turmas">Cadastrar turmas em Turmas e Modalidades</Link>
                      </Button>
                    </div>
                  ) : (
                    <form onSubmit={handleAssignClass} className="space-y-4">
                      <div className="space-y-1.5">
                        <Label htmlFor="assign-enrollment">Matrícula ativa *</Label>
                        <select
                          id="assign-enrollment"
                          className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                          value={assignEnrollmentId}
                          onChange={(e) => setAssignEnrollmentId(e.target.value)}
                        >
                          {activeEnrollments.map((en) => (
                            <option key={en.id} value={en.id}>
                              {en.enrollment_number} · {en.modality_name}
                              {en.class_name ? ` (Atual: ${en.class_name})` : " (Sem turma)"}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="assign-class">Turma desejada *</Label>
                        <select
                          id="assign-class"
                          className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                          value={assignClassId}
                          onChange={(e) => setAssignClassId(e.target.value)}
                        >
                          {selectableClasses.map((cls) => {
                            const isFull =
                              cls.status === "full" || cls.active_students_count >= cls.capacity;
                            return (
                              <option key={cls.id} value={cls.id} disabled={isFull}>
                                {cls.name} ({cls.modality_name}) — {cls.active_students_count}/
                                {cls.capacity} alunos{isFull ? " [Lotada]" : ""}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="assign-reason">Observação / motivo</Label>
                        <Input
                          id="assign-reason"
                          value={assignReason}
                          onChange={(e) => setAssignReason(e.target.value)}
                          placeholder="Ex.: Enturmação inicial ou troca de horário"
                        />
                      </div>

                      <DialogFooter>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setAssignClassOpen(false)}
                        >
                          Cancelar
                        </Button>
                        <Button type="submit" disabled={savingAssignClass}>
                          {savingAssignClass && <Loader2 className="h-4 w-4 animate-spin" />}
                          Confirmar vínculo
                        </Button>
                      </DialogFooter>
                    </form>
                  )}
                </DialogContent>
              </Dialog>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {detail.classes.length === 0 ? (
              <div className="flex flex-col items-center gap-3 p-8 text-center text-sm text-muted-foreground">
                <p>Este aluno ainda não está vinculado a nenhuma turma.</p>
                {canManageEnrollments && (
                  <Button size="sm" variant="outline" onClick={() => setAssignClassOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Vincular a uma turma agora
                  </Button>
                )}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Turma</TableHead>
                    <TableHead>Professor / Sala</TableHead>
                    <TableHead>Horários</TableHead>
                    <TableHead>Período</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.classes.map((cls) => (
                    <TableRow key={cls.id}>
                      <TableCell>
                        <p className="font-medium">{cls.class_name}</p>
                        <p className="text-xs text-muted-foreground">{cls.modality_name}</p>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div>{cls.teacher_name ?? "Sem professor"}</div>
                        <div className="text-muted-foreground">{cls.room ?? "Sala n/i"}</div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {cls.schedules.length === 0 ? (
                          <span className="text-muted-foreground">Sem grade</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {cls.schedules.map((s) => (
                              <Badge key={s.id} variant="outline">
                                {WEEKDAY_SHORT_LABELS[s.day_of_week]} {formatTimeBR(s.start_time)}–
                                {formatTimeBR(s.end_time)}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {formatDateBR(cls.joined_at)}
                        {cls.left_at ? ` até ${formatDateBR(cls.left_at)}` : " · Atual"}
                      </TableCell>
                      <TableCell>
                        <Badge variant={cls.status === "active" ? "success" : "secondary"}>
                          {cls.status === "active"
                            ? "Ativa"
                            : cls.status === "transferred"
                              ? "Transferida"
                              : "Encerrada"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      {/* ABA 5: FREQUENCIA */}
      <TabsContent value="attendance">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Taxa de Presença</p>
                <p className="text-2xl font-bold mt-1">
                  {presencePct !== null ? `${presencePct}%` : "—"}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Presenças</p>
                <p className="text-2xl font-bold text-emerald-700 mt-1">{presentCount}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Faltas</p>
                <p className="text-2xl font-bold text-red-700 mt-1">{absentCount}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Justificadas</p>
                <p className="text-2xl font-bold text-amber-700 mt-1">{justifiedCount}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="p-0">
              {detail.attendance.length === 0 ? (
                <p className="p-8 text-center text-sm text-muted-foreground">
                  Nenhum registro de frequência lançado para este aluno.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Turma</TableHead>
                      <TableHead>Situação</TableHead>
                      <TableHead>Observações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.attendance.map((rec) => (
                      <TableRow key={rec.id}>
                        <TableCell className="text-xs font-medium">
                          {formatDateBR(rec.attendance_date)}
                        </TableCell>
                        <TableCell className="text-xs">{rec.class_name}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              rec.status === "present"
                                ? "success"
                                : rec.status === "absent"
                                  ? "destructive"
                                  : "warning"
                            }
                          >
                            {ATTENDANCE_STATUS_LABELS[rec.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {rec.notes || "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      </TabsContent>

      {/* ABA 6: FINANCEIRO REAL DO ALUNO */}
      <TabsContent value="financial" className="space-y-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Compromisso Contratual Ativo</CardTitle>
              <CardDescription>
                Valores vigentes das matrículas ativas do aluno.
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" asChild>
              <Link href="/admin/cobrancas">Gerenciar Cobranças</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {detail.enrollments.filter((e) => e.status === "active").length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma matrícula ativa gerando compromisso mensal no momento.
              </p>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {detail.enrollments
                  .filter((e) => e.status === "active")
                  .map((en) => (
                    <div
                      key={en.id}
                      className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between text-sm"
                    >
                      <div>
                        <p className="font-semibold">
                          {en.enrollment_number} — {en.modality_name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Responsável financeiro: {en.guardian_name} · Vencimento todo dia{" "}
                          {en.due_day}
                        </p>
                      </div>
                      <div className="sm:text-right tabular-nums">
                        <p className="font-bold text-primary">
                          {formatCents(calculateEffectiveMonthlyFeeCents(en))} / mês
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Base: {formatCents(en.monthly_fee_cents)} · Matrícula:{" "}
                          {formatCents(en.enrollment_fee_cents)}
                        </p>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cobranças Emitidas ({studentCharges.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {studentCharges.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                Nenhuma cobrança emitida para este aluno ainda.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Descrição</TableHead>
                    <TableHead>Vencimento</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Final / Pago</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {studentCharges.map((ch) => (
                    <TableRow key={ch.id}>
                      <TableCell className="font-mono text-xs font-semibold">
                        {ch.charge_number}
                      </TableCell>
                      <TableCell className="text-xs">
                        {ch.charge_type_name} · {ch.description}
                      </TableCell>
                      <TableCell className="text-xs">{formatDateBR(ch.due_date)}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            ch.status === "paid"
                              ? "success"
                              : ch.status === "overdue" || ch.status === "cancelled"
                                ? "destructive"
                                : "warning"
                          }
                        >
                          {CHARGE_STATUS_LABELS[ch.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        <div className="font-semibold">{formatCents(ch.final_amount_cents)}</div>
                        <div className="text-muted-foreground">
                          Pago: {formatCents(ch.paid_amount_cents)}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {studentReceipts.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recibos Emitidos ({studentReceipts.length})</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Recibo</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                    <TableHead className="text-right">PDF</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {studentReceipts.map((rec) => (
                    <TableRow key={rec.id}>
                      <TableCell className="font-mono text-xs font-semibold">
                        {rec.receipt_number}
                      </TableCell>
                      <TableCell>
                        <Badge variant={rec.kind === "refund" ? "destructive" : "success"}>
                          {rec.kind === "refund" ? "Estorno" : "Pagamento"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">{formatDateTimeBR(rec.issued_at)}</TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums">
                        {formatCents(rec.amount_cents)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/admin/recibos/${rec.id}`}>Abrir</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </TabsContent>

      {/* ABA 7: DOCUMENTOS PRIVADOS (LGPD) */}
      <TabsContent value="documents">
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
            <p>
              <strong>Proteção LGPD:</strong> documentos e fotos dos alunos são armazenados no
              bucket privado <code>student-documents</code> e acessados exclusivamente por links
              temporários assinados de 60 segundos após checagem de permissão.
            </p>
          </div>

          {canManage && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Enviar Documento</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleUploadDoc} className="grid gap-3 md:grid-cols-4 items-end">
                  <div className="space-y-1">
                    <Label className="text-xs">Tipo</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as StudentDocumentType)}
                    >
                      {DOC_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {DOCUMENT_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Título</Label>
                    <Input
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="Ex.: Atestado Médico 2026"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Arquivo (PDF, JPG, PNG, WebP · máx 10MB)</Label>
                    <Input
                      type="file"
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                    />
                  </div>
                  <Button type="submit" disabled={uploadingDoc || !docFile}>
                    {uploadingDoc ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                    Enviar
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="p-0">
              {detail.documents.length === 0 ? (
                <p className="p-8 text-center text-sm text-muted-foreground">
                  Nenhum documento anexado para este aluno.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Documento</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Enviado em</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.documents.map((doc) => (
                      <TableRow key={doc.id}>
                        <TableCell className="font-medium flex items-center gap-2">
                          <FileText className="h-4 w-4 text-primary shrink-0" />
                          {doc.title}
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge variant="outline">{DOCUMENT_TYPE_LABELS[doc.document_type]}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTimeBR(doc.created_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenDoc(doc.id)}
                            >
                              <Download className="h-3.5 w-3.5" />
                              Abrir
                            </Button>
                            {canManage && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleDeleteDoc(doc.id)}
                                aria-label="Excluir documento"
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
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
        </div>
      </TabsContent>

      {/* ABA 8: HISTORICO */}
      <TabsContent value="history">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary" />
              Histórico Contratual e Operacional
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {detail.history.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                Nenhuma movimentação registrada no histórico do aluno.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data / Horário</TableHead>
                    <TableHead>Evento</TableHead>
                    <TableHead>Motivo</TableHead>
                    <TableHead>Responsável pela ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.history.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell className="text-xs whitespace-nowrap">
                        {formatDateTimeBR(h.created_at)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {ENROLLMENT_HISTORY_ACTION_LABELS[h.action] ?? h.action}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">{h.reason || "—"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {h.actor_name || "Sistema"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
