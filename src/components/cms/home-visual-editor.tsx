"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  GripVertical,
  Loader2,
  Monitor,
  Plus,
  Rocket,
  Save,
  Send,
  Smartphone,
  Tablet,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  addHomeSectionAction,
  deleteHomeSectionAction,
  duplicateHomeSectionAction,
  publishHomeSectionsAction,
  reorderHomeSectionsAction,
  saveHomeSectionDraftAction,
  submitHomeForApprovalAction,
  toggleHomeSectionVisibilityAction,
} from "@/actions/cms-home.actions";
import type { PublicWebsiteBundle } from "@/lib/queries/website";
import {
  CMS_HOME_SECTION_LABELS,
  CMS_PAGE_STATUS_LABELS,
  type CmsHomeSectionType,
  type WebsiteHomeSection,
} from "@/types/cms";
import { PublicHomeView } from "@/components/website/public-home-view";
import type { CmsMediaPickerItem } from "@/components/website/cms-image-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { HomeSectionFields } from "./home-section-fields";

const ADDABLE_BLOCKS: Array<{ type: CmsHomeSectionType; description: string }> = [
  { type: "hero", description: "Banner principal com título, imagem de fundo e botões de ação." },
  { type: "about_split", description: "Texto sobre a escola acompanhado de foto em destaque." },
  { type: "courses", description: "Vitrine personalizada de cursos com fotos, textos e links." },
  { type: "modalities", description: "Lista automática das modalidades ativas da escola." },
  { type: "teachers", description: "Apresentação da equipe de professores com fotos e biografias." },
  { type: "testimonials", description: "Depoimentos autorizados de alunos e responsáveis." },
  { type: "events", description: "Destaque de espetáculos e apresentações com link para ingressos." },
  { type: "comparison", description: "Quadro comparativo com os diferenciais da escola." },
  { type: "gallery", description: "Bloco de comunidade com fotos da galeria." },
  { type: "schedule", description: "Grade interativa de horários e vagas em tempo real." },
  { type: "contact", description: "Endereço, telefone, WhatsApp, e-mail e redes sociais." },
  { type: "cta_final", description: "Faixa azul de chamada final para aula experimental e matrícula." },
];

type ViewMode = "edit" | "preview";
type PreviewViewport = "desktop" | "tablet" | "mobile";

export function HomeVisualEditor({
  initialSections,
  publicData,
  mediaLibrary,
  canEdit,
  canPublish,
  canApprove,
  requireApproval,
}: {
  initialSections: WebsiteHomeSection[];
  publicData: PublicWebsiteBundle | null;
  mediaLibrary: CmsMediaPickerItem[];
  canEdit: boolean;
  canPublish: boolean;
  canApprove: boolean;
  requireApproval: boolean;
}) {
  const [sections, setSections] = useState<WebsiteHomeSection[]>(initialSections);
  const [selectedId, setSelectedId] = useState<string>(initialSections[0]?.id ?? "");
  const [dirtyIds, setDirtyIds] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useState<ViewMode>("edit");
  const [viewport, setViewport] = useState<PreviewViewport>("desktop");
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WebsiteHomeSection | null>(null);
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishNotes, setPublishNotes] = useState("");
  const [isPending, startTransition] = useTransition();

  const hasUnsavedChanges = useMemo(
    () => Object.values(dirtyIds).some(Boolean),
    [dirtyIds]
  );

  const selectedSection = useMemo(
    () => sections.find((s) => s.id === selectedId) ?? sections[0] ?? null,
    [sections, selectedId]
  );

  const draftOrPendingCount = useMemo(
    () => sections.filter((s) => s.status !== "published").length,
    [sections]
  );

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasUnsavedChanges]);

  function updateLocalSection(
    sectionId: string,
    updater: (prev: WebsiteHomeSection) => WebsiteHomeSection
  ) {
    setSections((prev) => prev.map((sec) => (sec.id === sectionId ? updater(sec) : sec)));
    setDirtyIds((prev) => ({ ...prev, [sectionId]: true }));
  }

  function handleSaveSelected() {
    if (!selectedSection || !canEdit) return;
    startTransition(async () => {
      const res = await saveHomeSectionDraftAction({
        id: selectedSection.id,
        internal_label: selectedSection.internal_label,
        is_visible: selectedSection.is_visible,
        draft_config: selectedSection.draft_config,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSections((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      setDirtyIds((prev) => ({ ...prev, [res.data.id]: false }));
      toast.success("Rascunho salvo! Visualize a prévia ou publique quando estiver pronto.");
    });
  }

  function handleToggleVisibility(section: WebsiteHomeSection) {
    if (!canEdit) return;
    const nextVisible = !section.is_visible;
    setSections((prev) =>
      prev.map((s) => (s.id === section.id ? { ...s, is_visible: nextVisible } : s))
    );
    startTransition(async () => {
      const res = await toggleHomeSectionVisibilityAction(section.id, nextVisible);
      if (!res.ok) {
        toast.error(res.error);
        setSections((prev) =>
          prev.map((s) => (s.id === section.id ? { ...s, is_visible: section.is_visible } : s))
        );
        return;
      }
      toast.success(nextVisible ? "Seção visível no site." : "Seção ocultada.");
    });
  }

  function handleAddBlock(sectionType: CmsHomeSectionType) {
    if (!canEdit) return;
    startTransition(async () => {
      const res = await addHomeSectionAction({ section_type: sectionType });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSections((prev) => [...prev, res.data]);
      setSelectedId(res.data.id);
      setAddModalOpen(false);
      toast.success(`Bloco "${res.data.internal_label}" adicionado como rascunho.`);
    });
  }

  function handleDuplicate(sectionId: string) {
    if (!canEdit) return;
    startTransition(async () => {
      const res = await duplicateHomeSectionAction(sectionId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSections((prev) => {
        const idx = prev.findIndex((s) => s.id === sectionId);
        const copy = [...prev];
        copy.splice(idx + 1, 0, res.data);
        return copy;
      });
      setSelectedId(res.data.id);
      toast.success("Bloco duplicado com sucesso!");
    });
  }

  function handleConfirmDelete() {
    if (!deleteTarget || !canEdit) return;
    const targetId = deleteTarget.id;
    startTransition(async () => {
      const res = await deleteHomeSectionAction(targetId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSections((prev) => {
        const remaining = prev.filter((s) => s.id !== targetId);
        if (selectedId === targetId) {
          setSelectedId(remaining[0]?.id ?? "");
        }
        return remaining;
      });
      setDirtyIds((prev) => {
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
      setDeleteTarget(null);
      toast.success("Bloco removido da Página Principal.");
    });
  }

  function persistOrder(reordered: WebsiteHomeSection[]) {
    setSections(reordered);
    startTransition(async () => {
      const res = await reorderHomeSectionsAction({
        ordered_ids: reordered.map((s) => s.id),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Ordem das seções atualizada.");
    });
  }

  function handleMove(index: number, direction: -1 | 1) {
    if (!canEdit) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= sections.length) return;
    const next = [...sections];
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    persistOrder(next);
  }

  function handleDropOn(targetId: string) {
    if (!canEdit || !draggedId || draggedId === targetId) {
      setDraggedId(null);
      return;
    }
    const fromIdx = sections.findIndex((s) => s.id === draggedId);
    const toIdx = sections.findIndex((s) => s.id === targetId);
    if (fromIdx < 0 || toIdx < 0) {
      setDraggedId(null);
      return;
    }
    const next = [...sections];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setDraggedId(null);
    persistOrder(next);
  }

  function handleSubmitForApproval() {
    startTransition(async () => {
      if (selectedSection && dirtyIds[selectedSection.id]) {
        const saved = await saveHomeSectionDraftAction({
          id: selectedSection.id,
          internal_label: selectedSection.internal_label,
          is_visible: selectedSection.is_visible,
          draft_config: selectedSection.draft_config,
        });
        if (!saved.ok) {
          toast.error(saved.error);
          return;
        }
        setDirtyIds((prev) => ({ ...prev, [saved.data.id]: false }));
      }

      const res = await submitHomeForApprovalAction();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSections((prev) =>
        prev.map((s) => (s.status === "draft" ? { ...s, status: "pending_approval" } : s))
      );
      toast.success("Alterações enviadas para aprovação do gestor.");
    });
  }

  function handleConfirmPublish() {
    startTransition(async () => {
      // Salva antes qualquer bloco ainda com edição não salva na memória
      for (const sec of sections) {
        if (dirtyIds[sec.id]) {
          const saved = await saveHomeSectionDraftAction({
            id: sec.id,
            internal_label: sec.internal_label,
            is_visible: sec.is_visible,
            draft_config: sec.draft_config,
          });
          if (!saved.ok) {
            toast.error(saved.error);
            return;
          }
        }
      }

      const res = await publishHomeSectionsAction(publishNotes.trim() || undefined);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const now = new Date().toISOString();
      setSections((prev) =>
        prev.map((s) => ({
          ...s,
          published_config: s.draft_config,
          status: "published",
          published_at: now,
        }))
      );
      setDirtyIds({});
      setPublishNotes("");
      setPublishModalOpen(false);
      toast.success(
        `Página Principal publicada (${res.data.publishedCount} blocos) no site público sem necessidade de deploy!`
      );
    });
  }

  const canPublishDirectly = canPublish && (!requireApproval || canApprove);

  return (
    <div className="space-y-4">
      {/* Barra superior de ferramentas e publicação */}
      <Card className="border-blue-100 bg-white">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
              <Button
                type="button"
                size="sm"
                variant={viewMode === "edit" ? "default" : "ghost"}
                onClick={() => setViewMode("edit")}
              >
                Editor de Blocos
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewMode === "preview" ? "default" : "ghost"}
                onClick={() => setViewMode("preview")}
              >
                <Eye className="h-3.5 w-3.5" />
                Pré-visualizar Site
              </Button>
            </div>

            {hasUnsavedChanges && (
              <Badge variant="warning" className="gap-1">
                <AlertTriangle className="h-3 w-3" />
                Alterações não salvas
              </Badge>
            )}

            {!hasUnsavedChanges && draftOrPendingCount > 0 && (
              <Badge variant="outline" className="border-blue-200 text-blue-800">
                {draftOrPendingCount} bloco(s) em rascunho/aprovação
              </Badge>
            )}

            {!hasUnsavedChanges && draftOrPendingCount === 0 && (
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="h-3 w-3" />
                Tudo publicado
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/site" target="_blank">
                <ExternalLink className="h-3.5 w-3.5" />
                Site público
              </Link>
            </Button>

            {canEdit && selectedSection && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={isPending}
                onClick={handleSaveSelected}
              >
                {isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Salvar rascunho
              </Button>
            )}

            {canEdit && !canPublishDirectly && (
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={handleSubmitForApproval}
              >
                <Send className="h-3.5 w-3.5" />
                Enviar para aprovação
              </Button>
            )}

            {canPublishDirectly && (
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={() => setPublishModalOpen(true)}
              >
                <Rocket className="h-3.5 w-3.5" />
                Publicar alterações
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {!canEdit && (
        <Card className="border-blue-200 bg-blue-50/70">
          <CardContent className="p-3 text-xs text-blue-900">
            Você está no modo <strong>Visualizador</strong>. É possível inspecionar os blocos e
            testar a pré-visualização, mas somente perfis com permissão{" "}
            <code>website.edit_home</code> podem salvar alterações.
          </CardContent>
        </Card>
      )}

      {viewMode === "preview" ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b py-3">
            <div>
              <CardTitle className="text-sm">
                Pré-visualização ao vivo (incluindo rascunhos)
              </CardTitle>
              <CardDescription className="text-xs">
                Clique em qualquer seção na prévia para selecioná-la e alternar para o editor.
              </CardDescription>
            </div>
            <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
              <Button
                type="button"
                size="sm"
                variant={viewport === "desktop" ? "default" : "ghost"}
                onClick={() => setViewport("desktop")}
              >
                <Monitor className="h-3.5 w-3.5" />
                Desktop
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewport === "tablet" ? "default" : "ghost"}
                onClick={() => setViewport("tablet")}
              >
                <Tablet className="h-3.5 w-3.5" />
                Tablet
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewport === "mobile" ? "default" : "ghost"}
                onClick={() => setViewport("mobile")}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Celular
              </Button>
            </div>
          </CardHeader>
          <CardContent className="bg-slate-100 p-4">
            {publicData ? (
              <div
                className="mx-auto overflow-hidden rounded-xl border bg-white shadow-md transition-all"
                style={{
                  width:
                    viewport === "desktop"
                      ? "100%"
                      : viewport === "tablet"
                        ? "768px"
                        : "390px",
                  maxWidth: "100%",
                }}
              >
                <PublicHomeView
                  data={publicData}
                  previewSections={sections}
                  selectedSectionId={selectedSection?.id ?? null}
                  onSelectSection={(id) => {
                    setSelectedId(id);
                    setViewMode("edit");
                  }}
                />
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                Dados da escola indisponíveis para pré-visualização.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
          {/* Coluna Esquerda: Lista de Blocos com Drag & Drop */}
          <Card className="h-fit">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle className="text-sm">Seções da Home ({sections.length})</CardTitle>
                <CardDescription className="text-[11px]">
                  Arraste ou use as setas para reordenar.
                </CardDescription>
              </div>
              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => setAddModalOpen(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Bloco
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-2">
              {sections.length === 0 ? (
                <p className="rounded-lg border border-dashed py-8 text-center text-xs text-muted-foreground">
                  Nenhuma seção configurada ainda. Clique em &ldquo;+ Bloco&rdquo; para começar.
                </p>
              ) : (
                sections.map((sec, idx) => {
                  const isSelected = selectedSection?.id === sec.id;
                  const isDirty = Boolean(dirtyIds[sec.id]);
                  return (
                    <div
                      key={sec.id}
                      draggable={canEdit}
                      onDragStart={() => setDraggedId(sec.id)}
                      onDragOver={(e) => {
                        if (canEdit) e.preventDefault();
                      }}
                      onDrop={() => handleDropOn(sec.id)}
                      onClick={() => setSelectedId(sec.id)}
                      className={`group cursor-pointer rounded-lg border p-2.5 transition ${
                        isSelected
                          ? "border-primary bg-primary/5 shadow-xs"
                          : "border-border bg-white hover:border-blue-300"
                      } ${!sec.is_visible ? "opacity-60" : ""}`}
                    >
                      <div className="flex items-start gap-2">
                        <GripVertical className="mt-0.5 h-4 w-4 shrink-0 cursor-grab text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-semibold">
                              {sec.internal_label}
                            </p>
                            {isDirty && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                                title="Alterações não salvas"
                              />
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <span className="text-[10px] text-muted-foreground">
                              {CMS_HOME_SECTION_LABELS[sec.section_type]}
                            </span>
                            <Badge
                              variant={sec.status === "published" ? "success" : "secondary"}
                              className="h-4 px-1.5 text-[9px]"
                            >
                              {CMS_PAGE_STATUS_LABELS[sec.status]}
                            </Badge>
                          </div>
                        </div>
                      </div>

                      {canEdit && (
                        <div
                          className="mt-2 flex items-center justify-end gap-0.5 border-t border-border/50 pt-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            disabled={isPending || idx === 0}
                            onClick={() => handleMove(idx, -1)}
                            title="Mover para cima"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            disabled={isPending || idx === sections.length - 1}
                            onClick={() => handleMove(idx, 1)}
                            title="Mover para baixo"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            disabled={isPending}
                            onClick={() => handleToggleVisibility(sec)}
                            title={sec.is_visible ? "Ocultar seção" : "Exibir seção"}
                          >
                            {sec.is_visible ? (
                              <Eye className="h-3.5 w-3.5 text-blue-700" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            disabled={isPending}
                            onClick={() => handleDuplicate(sec.id)}
                            title="Duplicar bloco"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            disabled={isPending}
                            onClick={() => setDeleteTarget(sec)}
                            title="Remover bloco"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* Coluna Direita: Formulário No-Code do Bloco Selecionado */}
          <Card>
            {selectedSection ? (
              <>
                <CardHeader className="border-b pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <Badge variant="outline" className="mb-1 border-blue-200 text-blue-700">
                        {CMS_HOME_SECTION_LABELS[selectedSection.section_type]}
                      </Badge>
                      <CardTitle className="text-lg">{selectedSection.internal_label}</CardTitle>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={selectedSection.is_visible}
                        disabled={!canEdit || isPending}
                        onCheckedChange={(checked) =>
                          updateLocalSection(selectedSection.id, (prev) => ({
                            ...prev,
                            is_visible: checked,
                          }))
                        }
                      />
                      <Label className="text-xs">
                        {selectedSection.is_visible ? "Visível" : "Oculta"}
                      </Label>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-5 pt-5">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Nome interno da seção (uso da equipe)</Label>
                    <Input
                      value={selectedSection.internal_label}
                      disabled={!canEdit}
                      onChange={(e) =>
                        updateLocalSection(selectedSection.id, (prev) => ({
                          ...prev,
                          internal_label: e.target.value,
                        }))
                      }
                    />
                  </div>

                  <HomeSectionFields
                    sectionType={selectedSection.section_type}
                    config={selectedSection.draft_config ?? {}}
                    disabled={!canEdit}
                    mediaLibrary={mediaLibrary}
                    onChange={(nextConfig) =>
                      updateLocalSection(selectedSection.id, (prev) => ({
                        ...prev,
                        draft_config: nextConfig,
                      }))
                    }
                  />

                  {canEdit && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setViewMode("preview")}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Ver prévia ao vivo
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isPending}
                        onClick={handleSaveSelected}
                      >
                        {isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Salvar rascunho desta seção
                      </Button>
                    </div>
                  )}
                </CardContent>
              </>
            ) : (
              <CardContent className="py-16 text-center text-sm text-muted-foreground">
                Selecione uma seção à esquerda ou adicione um novo bloco para começar a editar.
              </CardContent>
            )}
          </Card>
        </div>
      )}

      {/* Modal: Adicionar Novo Bloco Predefinido */}
      <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Adicionar nova seção à Página Principal</DialogTitle>
            <DialogDescription>
              Escolha um bloco pronto — o design em Azul e Branco é preservado automaticamente.
            </DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[420px] gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
            {ADDABLE_BLOCKS.map((blk) => (
              <button
                key={blk.type}
                type="button"
                disabled={isPending}
                onClick={() => handleAddBlock(blk.type)}
                className="rounded-lg border border-border bg-white p-3 text-left transition hover:border-primary hover:bg-blue-50/40"
              >
                <p className="text-sm font-semibold text-[#0b2454]">
                  {CMS_HOME_SECTION_LABELS[blk.type]}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{blk.description}</p>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmar Remoção de Bloco */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remover seção da Página Principal?</DialogTitle>
            <DialogDescription>
              O bloco <strong>{deleteTarget?.internal_label}</strong> será removido da lista atual.
              O conteúdo anterior permanecerá registrado no Histórico de Alterações.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isPending}
              onClick={handleConfirmDelete}
            >
              {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Confirmar remoção
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmar Publicação Dinâmica */}
      <Dialog open={publishModalOpen} onOpenChange={setPublishModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publicar alterações no site público?</DialogTitle>
            <DialogDescription>
              Todas as seções editadas serão aplicadas imediatamente em <code>/site</code> sem
              necessidade de deploy, gerando um ponto de restauração no Histórico.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label className="text-xs">Resumo da publicação (opcional)</Label>
            <Textarea
              rows={2}
              value={publishNotes}
              onChange={(e) => setPublishNotes(e.target.value)}
              placeholder="Ex: Atualização do banner de matrículas 2027 e novos depoimentos."
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPublishModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" disabled={isPending} onClick={handleConfirmPublish}>
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Rocket className="h-3.5 w-3.5" />
              )}
              Publicar agora
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
