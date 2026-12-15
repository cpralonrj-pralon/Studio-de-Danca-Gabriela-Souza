"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Loader2,
  Plus,
  Search,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { upsertStudentAction } from "@/actions/students.actions";
import { formatCents, formatDateBR } from "@/lib/formatters";
import {
  calculateAge,
  formatCpf,
  STUDENT_STATUS_LABELS,
} from "@/lib/school/formatters";
import type {
  ClassWithDetails,
  ModalityRecord,
  StudentListItem,
  StudentStatus,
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
import { Textarea } from "@/components/ui/textarea";

const ALL_STUDENT_STATUSES: StudentStatus[] = [
  "pre_registered",
  "active",
  "inactive",
  "paused",
  "cancelled",
];

function studentStatusVariant(status: StudentStatus) {
  if (status === "active") return "success" as const;
  if (status === "cancelled") return "destructive" as const;
  if (status === "paused" || status === "pre_registered") return "warning" as const;
  return "secondary" as const;
}

export function StudentsManager({
  students,
  total,
  page,
  pageSize,
  modalities,
  classes,
  canManage,
  initialFilters,
}: {
  students: StudentListItem[];
  total: number;
  page: number;
  pageSize: number;
  modalities: ModalityRecord[];
  classes: ClassWithDetails[];
  canManage: boolean;
  initialFilters: {
    search: string;
    status: string;
    modalityId: string;
    classId: string;
    sort: string;
  };
}) {
  const router = useRouter();
  const [search, setSearch] = useState(initialFilters.search);
  const [status, setStatus] = useState(initialFilters.status);
  const [modalityId, setModalityId] = useState(initialFilters.modalityId);
  const [classId, setClassId] = useState(initialFilters.classId);
  const [sort, setSort] = useState(initialFilters.sort || "name_asc");

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    full_name: "",
    birth_date: "",
    cpf: "",
    phone: "",
    email: "",
    address: "",
    joined_at: new Date().toISOString().slice(0, 10),
    status: "active" as StudentStatus,
    notes: "",
  });

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function buildUrl(nextPage = 1) {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (status) params.set("status", status);
    if (modalityId) params.set("modalityId", modalityId);
    if (classId) params.set("classId", classId);
    if (sort && sort !== "name_asc") params.set("sort", sort);
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    return `/admin/alunos${qs ? `?${qs}` : ""}`;
  }

  function applyFilters(e: React.FormEvent) {
    e.preventDefault();
    router.push(buildUrl(1));
  }

  function clearFilters() {
    setSearch("");
    setStatus("");
    setModalityId("");
    setClassId("");
    setSort("name_asc");
    router.push("/admin/alunos");
  }

  const exportParams = new URLSearchParams();
  if (search.trim()) exportParams.set("search", search.trim());
  if (status) exportParams.set("status", status);
  if (modalityId) exportParams.set("modalityId", modalityId);
  if (classId) exportParams.set("classId", classId);
  const exportUrl = `/api/school/students/export${exportParams.toString() ? `?${exportParams.toString()}` : ""}`;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await upsertStudentAction(form);
    setSaving(false);

    if (!res.success || !res.data) {
      toast.error(res.error ?? "Erro ao cadastrar aluno.");
      return;
    }

    toast.success("Aluno cadastrado com sucesso!");
    setCreateOpen(false);
    setForm({
      full_name: "",
      birth_date: "",
      cpf: "",
      phone: "",
      email: "",
      address: "",
      joined_at: new Date().toISOString().slice(0, 10),
      status: "active",
      notes: "",
    });
    router.push(`/admin/alunos/${res.data.id}`);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      {/* Barra de filtros + acoes */}
      <Card>
        <CardContent className="p-4">
          <form onSubmit={applyFilters} className="grid gap-3 md:grid-cols-6 items-end">
            <div className="md:col-span-2 space-y-1">
              <Label className="text-xs text-muted-foreground">Pesquisar (nome, CPF, e-mail)</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Ex.: Clara Silva ou 123.456..."
                  className="pl-8"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Situação</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">Todas</option>
                {ALL_STUDENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STUDENT_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Modalidade</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={modalityId}
                onChange={(e) => setModalityId(e.target.value)}
              >
                <option value="">Todas</option>
                {modalities.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Turma</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
              >
                <option value="">Todas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Ordenar</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="name_asc">Nome (A–Z)</option>
                <option value="name_desc">Nome (Z–A)</option>
                <option value="joined_desc">Ingresso mais recente</option>
              </select>
            </div>

            <div className="md:col-span-6 flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm">
                  <Filter className="h-3.5 w-3.5" />
                  Filtrar
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                  <X className="h-3.5 w-3.5" />
                  Limpar
                </Button>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" asChild>
                  <a href={exportUrl}>
                    <Download className="h-3.5 w-3.5" />
                    Exportar CSV
                  </a>
                </Button>

                {canManage && (
                  <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                    <DialogTrigger asChild>
                      <Button size="sm">
                        <Plus className="h-4 w-4" />
                        Novo Aluno
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
                      <DialogHeader>
                        <DialogTitle>Cadastrar Aluno</DialogTitle>
                        <DialogDescription>
                          Após o cadastro você será levado à ficha completa (8 abas) para vincular
                          responsáveis, matrícula, turma e documentos.
                        </DialogDescription>
                      </DialogHeader>
                      <form onSubmit={handleCreate} className="space-y-3">
                        <div className="space-y-1">
                          <Label>Nome completo *</Label>
                          <Input
                            required
                            value={form.full_name}
                            onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                            placeholder="Nome completo do aluno"
                          />
                        </div>

                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="space-y-1">
                            <Label>Nascimento</Label>
                            <Input
                              type="date"
                              value={form.birth_date}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, birth_date: e.target.value }))
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label>CPF (quando aplicável)</Label>
                            <Input
                              value={form.cpf}
                              onChange={(e) => setForm((f) => ({ ...f, cpf: e.target.value }))}
                              placeholder="000.000.000-00"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label>Status *</Label>
                            <select
                              className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                              value={form.status}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  status: e.target.value as StudentStatus,
                                }))
                              }
                            >
                              {ALL_STUDENT_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {STUDENT_STATUS_LABELS[s]}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="space-y-1">
                            <Label>Telefone</Label>
                            <Input
                              value={form.phone}
                              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                              placeholder="(21) 99999-9999"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label>E-mail</Label>
                            <Input
                              type="email"
                              value={form.email}
                              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                            />
                          </div>
                          <div className="space-y-1">
                            <Label>Data de ingresso</Label>
                            <Input
                              type="date"
                              value={form.joined_at}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, joined_at: e.target.value }))
                              }
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <Label>Endereço</Label>
                          <Input
                            value={form.address}
                            onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                            placeholder="Rua, número, bairro, cidade"
                          />
                        </div>

                        <div className="space-y-1">
                          <Label>Observações (saúde, alergias, recomendações)</Label>
                          <Textarea
                            value={form.notes}
                            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                          />
                        </div>

                        <DialogFooter>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setCreateOpen(false)}
                          >
                            Cancelar
                          </Button>
                          <Button type="submit" disabled={saving}>
                            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                            Salvar aluno
                          </Button>
                        </DialogFooter>
                      </form>
                    </DialogContent>
                  </Dialog>
                )}
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Listagem */}
      <Card>
        <CardContent className="p-0">
          {students.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center space-y-2">
              <User className="h-9 w-9 text-muted-foreground/50" />
              <p className="font-medium text-sm">Nenhum aluno encontrado</p>
              <p className="text-xs text-muted-foreground max-w-md">
                Cadastre o primeiro aluno ou ajuste os filtros acima.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Aluno</TableHead>
                  <TableHead>Idade / CPF</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead>Turmas Ativas</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="text-right">Mensalidade Líq.</TableHead>
                  <TableHead className="text-right">Ficha</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {students.map((st) => {
                  const age = calculateAge(st.birth_date);
                  return (
                    <TableRow key={st.id}>
                      <TableCell>
                        <Link
                          href={`/admin/alunos/${st.id}`}
                          className="font-medium text-foreground hover:underline"
                        >
                          {st.full_name}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          Ingresso: {formatDateBR(st.joined_at)}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div>{age !== null ? `${age} anos` : "Idade n/i"}</div>
                        <div className="text-muted-foreground">{formatCpf(st.cpf)}</div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {st.primary_guardian_name ? (
                          <div>
                            <p className="font-medium text-foreground">{st.primary_guardian_name}</p>
                            {st.guardians_count > 1 && (
                              <p className="text-muted-foreground">
                                +{st.guardians_count - 1} vínculo(s)
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">Sem responsável</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {st.active_classes.length === 0 ? (
                          <span className="text-muted-foreground">Sem turma</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {st.active_classes.map((c) => (
                              <Badge key={c.id} variant="outline">
                                {c.name}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={studentStatusVariant(st.status)}>
                          {STUDENT_STATUS_LABELS[st.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums text-xs">
                        {st.active_enrollments_count > 0
                          ? formatCents(st.monthly_commitment_cents)
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/admin/alunos/${st.id}`}>Abrir ficha</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Paginacao */}
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Exibindo <strong>{students.length}</strong> de <strong>{total}</strong> aluno(s) · Página{" "}
          {page} de {totalPages}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => router.push(buildUrl(page - 1))}
          >
            <ChevronLeft className="h-4 w-4" />
            Anterior
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => router.push(buildUrl(page + 1))}
          >
            Próxima
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
