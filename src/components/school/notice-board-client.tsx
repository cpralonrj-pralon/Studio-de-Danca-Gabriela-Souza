"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Eye,
  Loader2,
  Pin,
  Search,
  Send,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { deleteNoticeBatchAction, publishNoticeAction } from "@/actions/notice-board.actions";
import { formatDateTimeBR } from "@/lib/formatters";
import type { NoticeBoardPageData } from "@/lib/queries/notice-board";
import { NOTICE_CATEGORIES, type NoticeCategory } from "@/lib/school/notice-board";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface NoticeBoardClientProps {
  data: NoticeBoardPageData;
  currentUserId: string;
  canManage: boolean;
}

export function NoticeBoardClient({
  data,
  currentUserId,
  canManage,
}: NoticeBoardClientProps) {
  const router = useRouter();
  const [targetType, setTargetType] = useState<"class" | "student">("class");
  const [classId, setClassId] = useState<string>(data.classes[0]?.id ?? "");
  const [studentId, setStudentId] = useState<string>(data.students[0]?.id ?? "");
  const [category, setCategory] = useState<NoticeCategory>("Recado Geral");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [search, setSearch] = useState("");
  const [deletingBatchId, setDeletingBatchId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const selectedClass = useMemo(
    () => data.classes.find((c) => c.id === classId) ?? null,
    [classId, data.classes]
  );

  const selectedStudent = useMemo(
    () => data.students.find((s) => s.id === studentId) ?? null,
    [studentId, data.students]
  );

  const expectedGuardiansCount =
    targetType === "class"
      ? (selectedClass?.linked_guardians_count ?? 0)
      : (selectedStudent?.guardians_count ?? 0);

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data.posts;
    return data.posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q)
    );
  }, [data.posts, search]);

  function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await publishNoticeAction({
        target_type: targetType,
        class_id: targetType === "class" ? classId : null,
        student_id: targetType === "student" ? studentId : null,
        category,
        title,
        body,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      const warnSuffix =
        res.data.studentsWithoutGuardianCount > 0
          ? ` (${res.data.studentsWithoutGuardianCount} aluno(s) sem responsável vinculado)`
          : "";

      toast.success(
        `Comunicado publicado no Portal de ${res.data.deliveredGuardiansCount} responsável(is)!${warnSuffix}`
      );
      setTitle("");
      setBody("");
      router.refresh();
    });
  }

  function handleDelete(batchId: string) {
    if (!window.confirm("Deseja remover este aviso do Quadro e do Portal dos responsáveis?")) {
      return;
    }
    setDeletingBatchId(batchId);
    startTransition(async () => {
      const res = await deleteNoticeBatchAction(batchId);
      setDeletingBatchId(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Aviso removido do Quadro e do Portal.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {data.teacherRecordMissing && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Perfil de professor ainda não vinculado a uma turma</p>
            <p className="mt-0.5 text-amber-800">
              Peça à secretaria ou administração para cadastrar o seu mesmo e-mail em{" "}
              <strong>Gestão Escolar → Professores</strong> e vincular suas turmas. Assim que
              vinculado, somente as suas turmas e alunos aparecerão aqui.
            </p>
          </div>
        </div>
      )}

      {/* KPIs rápidos */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-blue-100">
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase text-slate-500">
              {data.isTeacherScoped ? "Suas Turmas Vinculadas" : "Turmas Ativas"}
            </p>
            <p className="mt-1 text-2xl font-bold text-[#0b2454]">{data.classes.length}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {data.students.length} aluno(s) ativo(s) disponíveis
            </p>
          </CardContent>
        </Card>
        <Card className="border-blue-100">
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase text-slate-500">Avisos Publicados</p>
            <p className="mt-1 text-2xl font-bold text-[#1d4ed8]">{data.posts.length}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              Visíveis somente para os responsáveis vinculados
            </p>
          </CardContent>
        </Card>
        <Card className="border-emerald-200 bg-emerald-50/30">
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase text-emerald-700">Leituras Confirmadas</p>
            <p className="mt-1 text-2xl font-bold text-emerald-800">
              {data.posts.reduce((sum, p) => sum + p.readCount, 0)}
              <span className="ml-1.5 text-xs font-normal text-emerald-700">
                / {data.posts.reduce((sum, p) => sum + p.recipientsCount, 0)} entregas
              </span>
            </p>
            <p className="mt-0.5 text-xs text-emerald-700/80">
              Confirmações via Portal do Responsável
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Coluna esquerda: Formulário de Novo Aviso */}
        {canManage && (
          <Card className="border-blue-200 shadow-sm lg:col-span-5">
            <CardHeader className="rounded-t-xl border-b border-blue-100 bg-gradient-to-r from-[#0b2454] to-[#1d4ed8] text-white">
              <CardTitle className="flex items-center gap-2 text-base text-white">
                <BellRing className="h-4 w-4" />
                Novo Comunicado no Quadro de Avisos
              </CardTitle>
              <CardDescription className="text-blue-100">
                O aviso será exibido automaticamente no Portal dos responsáveis atrelados aos alunos
                selecionados.
              </CardDescription>
            </CardHeader>

            <CardContent className="p-5">
              <form onSubmit={handlePublish} className="space-y-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase text-slate-600">
                    Destinatário do aviso
                  </Label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTargetType("class")}
                      className={
                        targetType === "class"
                          ? "flex items-center justify-center gap-1.5 rounded-lg border border-[#1d4ed8] bg-blue-50 px-3 py-2 text-xs font-semibold text-[#0b2454]"
                          : "flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      }
                    >
                      <Users className="h-3.5 w-3.5" />
                      Turma inteira
                    </button>
                    <button
                      type="button"
                      onClick={() => setTargetType("student")}
                      className={
                        targetType === "student"
                          ? "flex items-center justify-center gap-1.5 rounded-lg border border-[#1d4ed8] bg-blue-50 px-3 py-2 text-xs font-semibold text-[#0b2454]"
                          : "flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      }
                    >
                      <User className="h-3.5 w-3.5" />
                      Aluno específico
                    </button>
                  </div>
                </div>

                {targetType === "class" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="notice-class">Turma *</Label>
                    <select
                      id="notice-class"
                      required
                      value={classId}
                      onChange={(e) => setClassId(e.target.value)}
                      disabled={data.classes.length === 0}
                      className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm focus:border-[#1d4ed8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                    >
                      {data.classes.length === 0 ? (
                        <option value="">Nenhuma turma disponível</option>
                      ) : (
                        data.classes.map((cls) => (
                          <option key={cls.id} value={cls.id}>
                            {cls.name} — {cls.modality_name} ({cls.active_students_count} aluno(s) ·{" "}
                            {cls.linked_guardians_count} resp.)
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="notice-student">Aluno *</Label>
                    <select
                      id="notice-student"
                      required
                      value={studentId}
                      onChange={(e) => setStudentId(e.target.value)}
                      disabled={data.students.length === 0}
                      className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm focus:border-[#1d4ed8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                    >
                      {data.students.length === 0 ? (
                        <option value="">Nenhum aluno disponível</option>
                      ) : (
                        data.students.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.full_name} ({st.class_names.join(", ")}) — {st.guardians_count}{" "}
                            resp.
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="notice-category">Categoria</Label>
                  <select
                    id="notice-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as NoticeCategory)}
                    className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm focus:border-[#1d4ed8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                  >
                    {NOTICE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="notice-title">Título do aviso *</Label>
                  <Input
                    id="notice-title"
                    required
                    minLength={3}
                    maxLength={140}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex.: Ensaio extra de figurino neste sábado às 10h"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="notice-body">Mensagem para os responsáveis *</Label>
                  <Textarea
                    id="notice-body"
                    required
                    minLength={5}
                    maxLength={3000}
                    rows={5}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Escreva orientações sobre vestimenta, horário, ensaios, material ou recados importantes da turma..."
                  />
                </div>

                <div className="flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2 text-xs text-[#0b2454]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1d4ed8]" />
                  <span>
                    {expectedGuardiansCount > 0 ? (
                      <>
                        Será exibido no Portal de{" "}
                        <strong>{expectedGuardiansCount} responsável(is)</strong> vinculado(s).
                      </>
                    ) : (
                      "Nenhum responsável vinculado ao destinatário selecionado."
                    )}
                  </span>
                </div>

                <Button
                  type="submit"
                  disabled={isPending || expectedGuardiansCount === 0}
                  className="w-full bg-[#1d4ed8] text-white hover:bg-[#0b2454]"
                >
                  {isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Publicando aviso…
                    </>
                  ) : (
                    <>
                      <Send className="mr-2 h-4 w-4" />
                      Publicar no Quadro de Avisos
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Coluna direita: Mural de Avisos Publicados */}
        <div className={canManage ? "space-y-4 lg:col-span-7" : "space-y-4 lg:col-span-12"}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0b2454]">
              <Pin className="h-4 w-4 text-[#1d4ed8]" />
              Mural de Avisos Publicados ({filteredPosts.length})
            </h2>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar no mural..."
                className="h-9 pl-8 text-sm"
              />
            </div>
          </div>

          {filteredPosts.length === 0 ? (
            <Card className="border-dashed border-blue-200 bg-blue-50/20">
              <CardContent className="py-12 text-center">
                <BellRing className="mx-auto mb-2 h-8 w-8 text-blue-300" />
                <p className="text-sm font-medium text-[#0b2454]">
                  Nenhum aviso publicado no mural ainda
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Utilize o formulário ao lado para publicar recados de ensaios, figurinos ou aulas
                  para os responsáveis dos seus alunos.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredPosts.map((post) => {
                const canDeleteThis =
                  canManage && (!data.isTeacherScoped || post.createdBy === currentUserId);
                return (
                  <Card
                    key={post.batchId}
                    className="border-blue-100 bg-white shadow-xs transition hover:border-blue-200"
                  >
                    <CardHeader className="pb-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <CardTitle className="text-base text-[#0b2454]">{post.title}</CardTitle>
                          <CardDescription className="text-xs">
                            Publicado por <strong>{post.authorName}</strong> em{" "}
                            {formatDateTimeBR(post.createdAt)}
                          </CardDescription>
                        </div>

                        <div className="flex items-center gap-2">
                          <Badge
                            variant="outline"
                            className="border-blue-200 bg-blue-50/70 text-[11px] text-[#0b2454]"
                          >
                            <Eye className="mr-1 h-3 w-3 text-[#1d4ed8]" />
                            Lido: {post.readCount}/{post.recipientsCount}
                          </Badge>

                          {canDeleteThis && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={deletingBatchId === post.batchId}
                              onClick={() => handleDelete(post.batchId)}
                              className="h-7 px-2 text-red-600 hover:bg-red-50 hover:text-red-700"
                              title="Remover aviso do Quadro e do Portal"
                            >
                              {deletingBatchId === post.batchId ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          )}
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
                      {post.body}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
