"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Archive,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FolderKanban,
  History,
  Loader2,
  Monitor,
  Plus,
  Rocket,
  RotateCcw,
  Save,
  Search,
  Send,
  Smartphone,
  Tablet,
  Tag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  autosaveBlogPostDraftAction,
  changeBlogPostStatusAction,
  createBlogCategoryAction,
  createBlogTagAction,
  deleteBlogCategoryAction,
  deleteBlogPostAction,
  deleteBlogTagAction,
  duplicateBlogPostAction,
  restoreBlogPostVersionAction,
  saveBlogPostAction,
} from "@/actions/cms-blog.actions";
import { slugifyCmsText } from "@/lib/cms/rich-content";
import { formatDateBR } from "@/lib/formatters";
import type {
  WebsiteBlogCategory,
  WebsiteBlogTag,
  WebsiteContentVersion,
} from "@/types/cms";
import {
  POST_STATUS_LABELS,
  type WebsitePost,
  type WebsitePostStatus,
} from "@/types/website";
import { CmsImageField, type CmsMediaPickerItem } from "@/components/website/cms-image-field";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { RichArticleEditor } from "./rich-article-editor";
import { RichArticleRenderer } from "./rich-article-renderer";

type PostWithTagIds = WebsitePost & { tag_ids: string[] };

interface EditorFormState {
  id: string | null;
  title: string;
  subtitle: string;
  slug: string;
  excerpt: string;
  content: string;
  cover_image_url: string;
  featured_image_alt: string;
  category_id: string;
  category_name: string;
  author_name: string;
  status: WebsitePostStatus;
  scheduled_for: string;
  seo_title: string;
  seo_description: string;
  allow_indexing: boolean;
  tag_ids: string[];
}

function toDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusBadgeVariant(
  status: WebsitePostStatus
): "success" | "secondary" | "warning" | "outline" {
  switch (status) {
    case "published":
      return "success";
    case "scheduled":
      return "warning";
    case "pending_approval":
      return "warning";
    case "archived":
      return "outline";
    default:
      return "secondary";
  }
}

export function BlogManager({
  initialPosts,
  initialCategories,
  initialTags,
  versionsByPost,
  mediaLibrary,
  currentUserName,
  canManageBlog,
  canPublish,
  canApprove,
  canRestore,
  requireApproval,
}: {
  initialPosts: PostWithTagIds[];
  initialCategories: WebsiteBlogCategory[];
  initialTags: WebsiteBlogTag[];
  versionsByPost: Record<string, WebsiteContentVersion[]>;
  mediaLibrary: CmsMediaPickerItem[];
  currentUserName: string;
  canManageBlog: boolean;
  canPublish: boolean;
  canApprove: boolean;
  canRestore: boolean;
  requireApproval: boolean;
}) {
  const [posts, setPosts] = useState<PostWithTagIds[]>(initialPosts);
  const [categories, setCategories] = useState<WebsiteBlogCategory[]>(initialCategories);
  const [tags, setTags] = useState<WebsiteBlogTag[]>(initialTags);
  const [activeTab, setActiveTab] = useState<"articles" | "taxonomy">("articles");

  // Filtros
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");

  // Editor de artigo
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<EditorFormState | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [lastAutosaveLabel, setLastAutosaveLabel] = useState<string | null>(null);

  // Modais auxiliares
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "tablet" | "mobile">(
    "desktop"
  );
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [versionsModalOpen, setVersionsModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PostWithTagIds | null>(null);

  // Criação rápida de categoria / tag
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryColor, setNewCategoryColor] = useState("#1D4ED8");
  const [newTagName, setNewTagName] = useState("");
  const [quickTagInput, setQuickTagInput] = useState("");

  const [isPending, startTransition] = useTransition();
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canPublishDirectly = canPublish && (!requireApproval || canApprove);

  // Salvamento automático silencioso de rascunho a cada 12s quando há alteração em artigo existente
  useEffect(() => {
    if (!editorOpen || !form || !form.id || !dirty || !canManageBlog) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    autosaveTimerRef.current = setTimeout(async () => {
      const res = await autosaveBlogPostDraftAction({
        id: form.id!,
        title: form.title,
        subtitle: form.subtitle,
        content: form.content,
      });
      if (res.ok) {
        const now = new Date(res.data.savedAt);
        setLastAutosaveLabel(
          `Salvo automaticamente às ${now.toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
          })}`
        );
      }
    }, 12000);

    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [editorOpen, form, dirty, canManageBlog]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((p) => {
      if (q && !p.title.toLowerCase().includes(q) && !(p.subtitle ?? "").toLowerCase().includes(q)) {
        return false;
      }
      if (filterCategory !== "all" && p.category !== filterCategory && p.category_id !== filterCategory) {
        return false;
      }
      if (filterStatus !== "all" && p.status !== filterStatus) {
        return false;
      }
      return true;
    });
  }, [posts, searchQuery, filterCategory, filterStatus]);

  function openNewArticle() {
    const defaultCat = categories[0];
    setForm({
      id: null,
      title: "",
      subtitle: "",
      slug: "",
      excerpt: "",
      content: "",
      cover_image_url: "",
      featured_image_alt: "",
      category_id: defaultCat?.id ?? "",
      category_name: defaultCat?.name ?? "Novidades",
      author_name: currentUserName,
      status: "draft",
      scheduled_for: "",
      seo_title: "",
      seo_description: "",
      allow_indexing: true,
      tag_ids: [],
    });
    setSlugTouched(false);
    setDirty(false);
    setLastAutosaveLabel(null);
    setEditorOpen(true);
  }

  function openEditArticle(post: PostWithTagIds) {
    setForm({
      id: post.id,
      title: post.title,
      subtitle: post.subtitle ?? "",
      slug: post.slug,
      excerpt: post.excerpt ?? "",
      content: post.draft_content || post.content,
      cover_image_url: post.cover_image_url ?? "",
      featured_image_alt: post.featured_image_alt ?? "",
      category_id: post.category_id ?? "",
      category_name: post.category,
      author_name: post.author_name ?? currentUserName,
      status: post.status,
      scheduled_for: toDatetimeLocal(post.scheduled_for),
      seo_title: post.seo_title ?? "",
      seo_description: post.seo_description ?? "",
      allow_indexing: post.allow_indexing ?? true,
      tag_ids: post.tag_ids ?? [],
    });
    setSlugTouched(true);
    setDirty(false);
    setLastAutosaveLabel(null);
    setEditorOpen(true);
  }

  function patchForm(partial: Partial<EditorFormState>) {
    setForm((prev) => (prev ? { ...prev, ...partial } : prev));
    setDirty(true);
  }

  function submitPost(targetStatus: WebsitePostStatus, customScheduledFor?: string) {
    if (!form) return;
    startTransition(async () => {
      const res = await saveBlogPostAction({
        id: form.id,
        title: form.title,
        subtitle: form.subtitle,
        slug: form.slug || slugifyCmsText(form.title),
        excerpt: form.excerpt,
        content: form.content,
        cover_image_url: form.cover_image_url || null,
        featured_image_alt: form.featured_image_alt || form.title,
        category_id: form.category_id || null,
        category_name: form.category_name,
        author_name: form.author_name,
        status: targetStatus,
        scheduled_for:
          targetStatus === "scheduled" ? customScheduledFor ?? form.scheduled_for : null,
        seo_title: form.seo_title || form.title,
        seo_description: form.seo_description || form.excerpt || form.subtitle,
        allow_indexing: form.allow_indexing,
        tag_ids: form.tag_ids,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      const merged: PostWithTagIds = {
        ...res.data,
        tag_ids: form.tag_ids,
        tags: tags
          .filter((t) => form.tag_ids.includes(t.id))
          .map((t) => ({ id: t.id, name: t.name, slug: t.slug })),
      };

      setPosts((prev) => {
        const exists = prev.some((p) => p.id === merged.id);
        return exists ? prev.map((p) => (p.id === merged.id ? merged : p)) : [merged, ...prev];
      });
      setForm((prev) =>
        prev
          ? {
              ...prev,
              id: merged.id,
              slug: merged.slug,
              status: merged.status,
              scheduled_for: toDatetimeLocal(merged.scheduled_for),
            }
          : prev
      );
      setDirty(false);
      setScheduleModalOpen(false);

      if (targetStatus === "published") {
        toast.success("Artigo publicado no Blog imediatamente (sem deploy)!");
      } else if (targetStatus === "scheduled") {
        toast.success("Publicação agendada com sucesso!");
      } else if (targetStatus === "pending_approval") {
        toast.success("Artigo enviado para aprovação do gestor.");
      } else {
        toast.success("Rascunho salvo com sucesso!");
      }
    });
  }

  function handleDuplicate(postId: string) {
    startTransition(async () => {
      const res = await duplicateBlogPostAction(postId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setPosts((prev) => [{ ...res.data, tag_ids: [] }, ...prev]);
      toast.success("Artigo duplicado como rascunho.");
    });
  }

  function handleQuickStatus(postId: string, status: WebsitePostStatus) {
    startTransition(async () => {
      const res = await changeBlogPostStatusAction(postId, status);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setPosts((prev) =>
        prev.map((p) => (p.id === res.data.id ? { ...p, ...res.data } : p))
      );
      if (form?.id === res.data.id) {
        setForm((prev) => (prev ? { ...prev, status: res.data.status } : prev));
      }
      toast.success(`Status alterado para ${POST_STATUS_LABELS[status]}.`);
    });
  }

  function handleDeleteConfirm() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    startTransition(async () => {
      const res = await deleteBlogPostAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setPosts((prev) => prev.filter((p) => p.id !== id));
      setDeleteTarget(null);
      if (form?.id === id) {
        setEditorOpen(false);
        setForm(null);
      }
      toast.success("Artigo excluído.");
    });
  }

  function handleCreateCategory() {
    if (!newCategoryName.trim()) return;
    startTransition(async () => {
      const res = await createBlogCategoryAction({
        name: newCategoryName.trim(),
        color: newCategoryColor,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setCategories((prev) => [...prev, res.data].sort((a, b) => a.name.localeCompare(b.name)));
      setNewCategoryName("");
      toast.success("Categoria criada.");
    });
  }

  function handleDeleteCategory(id: string) {
    startTransition(async () => {
      const res = await deleteBlogCategoryAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setCategories((prev) => prev.filter((c) => c.id !== id));
      toast.success("Categoria removida.");
    });
  }

  function handleCreateTag(nameToCreate: string, attachToForm = false) {
    const trimmed = nameToCreate.trim();
    if (!trimmed) return;
    startTransition(async () => {
      const res = await createBlogTagAction({ name: trimmed });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setTags((prev) => [...prev, res.data].sort((a, b) => a.name.localeCompare(b.name)));
      if (attachToForm && form) {
        patchForm({ tag_ids: [...form.tag_ids, res.data.id] });
        setQuickTagInput("");
      } else {
        setNewTagName("");
      }
      toast.success(`Tag "#${res.data.name}" criada.`);
    });
  }

  function handleDeleteTag(id: string) {
    startTransition(async () => {
      const res = await deleteBlogTagAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setTags((prev) => prev.filter((t) => t.id !== id));
      toast.success("Tag removida.");
    });
  }

  function handleRestoreVersion(versionId: string) {
    if (!form?.id) return;
    startTransition(async () => {
      const res = await restoreBlogPostVersionAction(form.id!, versionId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setPosts((prev) =>
        prev.map((p) => (p.id === res.data.id ? { ...p, ...res.data } : p))
      );
      setForm((prev) =>
        prev
          ? {
              ...prev,
              title: res.data.title,
              subtitle: res.data.subtitle ?? "",
              excerpt: res.data.excerpt ?? "",
              content: res.data.content,
              cover_image_url: res.data.cover_image_url ?? "",
              seo_title: res.data.seo_title ?? "",
              seo_description: res.data.seo_description ?? "",
            }
          : prev
      );
      setDirty(false);
      setVersionsModalOpen(false);
      toast.success("Versão anterior restaurada e registrada no histórico!");
    });
  }

  // ==================== TELA DE EDIÇÃO DO ARTIGO ====================
  if (editorOpen && form) {
    const postVersions = form.id ? (versionsByPost[form.id] ?? []) : [];

    return (
      <div className="space-y-4">
        {/* Barra superior do editor */}
        <Card className="border-blue-100 bg-white">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditorOpen(false);
                  setForm(null);
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Voltar à lista
              </Button>
              <Badge variant={statusBadgeVariant(form.status)}>
                {POST_STATUS_LABELS[form.status]}
              </Badge>
              {lastAutosaveLabel && (
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                  {lastAutosaveLabel}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setPreviewOpen(true)}
              >
                <Eye className="h-3.5 w-3.5" />
                Pré-visualizar
              </Button>

              {form.id && canRestore && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setVersionsModalOpen(true)}
                >
                  <History className="h-3.5 w-3.5" />
                  Versões ({postVersions.length})
                </Button>
              )}

              {canManageBlog && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={isPending}
                  onClick={() => submitPost("draft")}
                >
                  {isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Salvar rascunho
                </Button>
              )}

              {canManageBlog && !canPublishDirectly && (
                <Button
                  type="button"
                  size="sm"
                  disabled={isPending}
                  onClick={() => submitPost("pending_approval")}
                >
                  <Send className="h-3.5 w-3.5" />
                  Enviar para aprovação
                </Button>
              )}

              {canPublishDirectly && (
                <>
                  {form.id && (form.status === "published" || form.status === "scheduled") && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isPending}
                      onClick={() => handleQuickStatus(form.id!, "draft")}
                    >
                      Despublicar
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isPending}
                    onClick={() => setScheduleModalOpen(true)}
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    Agendar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isPending}
                    onClick={() => submitPost("published")}
                  >
                    <Rocket className="h-3.5 w-3.5" />
                    Publicar agora
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
          {/* Coluna Principal: Conteúdo */}
          <Card>
            <CardContent className="space-y-4 pt-6">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Título do artigo *</Label>
                <Input
                  value={form.title}
                  disabled={!canManageBlog}
                  placeholder="Ex: Como o Ballet Infantil desenvolve coordenação e autoconfiança"
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    patchForm({
                      title: nextTitle,
                      slug: slugTouched ? form.slug : slugifyCmsText(nextTitle),
                    });
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Subtítulo / chamada</Label>
                <Input
                  value={form.subtitle}
                  disabled={!canManageBlog}
                  placeholder="Uma frase curta que complementa o título do artigo"
                  onChange={(e) => patchForm({ subtitle: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">URL amigável (slug)</Label>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">/site/noticias/</span>
                  <Input
                    value={form.slug}
                    disabled={!canManageBlog}
                    className="font-mono text-xs"
                    onChange={(e) => {
                      setSlugTouched(true);
                      patchForm({ slug: slugifyCmsText(e.target.value) });
                    }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Conteúdo completo *</Label>
                <RichArticleEditor
                  value={form.content}
                  onChange={(val) => patchForm({ content: val })}
                  disabled={!canManageBlog}
                  mediaLibrary={mediaLibrary}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Resumo para listagem (excerpt)</Label>
                <Textarea
                  rows={2}
                  value={form.excerpt}
                  disabled={!canManageBlog}
                  placeholder="Resumo exibido nos cards do Blog (se vazio, usa automaticamente o início do texto)."
                  onChange={(e) => patchForm({ excerpt: e.target.value })}
                />
              </div>
            </CardContent>
          </Card>

          {/* Coluna Lateral: Capa, Categoria, Tags, Autor e SEO */}
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Capa & Organização</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <CmsImageField
                  label="Imagem de capa"
                  value={form.cover_image_url}
                  onChange={(url) => patchForm({ cover_image_url: url })}
                  folder="blog"
                  disabled={!canManageBlog}
                  mediaLibrary={mediaLibrary}
                />

                <div className="space-y-1.5">
                  <Label className="text-xs">Texto alternativo da capa (SEO / acessibilidade)</Label>
                  <Input
                    value={form.featured_image_alt}
                    disabled={!canManageBlog}
                    placeholder="Descreva a imagem de capa"
                    onChange={(e) => patchForm({ featured_image_alt: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Categoria</Label>
                  <Select
                    value={form.category_id || "custom"}
                    disabled={!canManageBlog}
                    onValueChange={(val) => {
                      const found = categories.find((c) => c.id === val);
                      if (found) {
                        patchForm({ category_id: found.id, category_name: found.name });
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione uma categoria" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((cat) => (
                        <SelectItem key={cat.id} value={cat.id}>
                          {cat.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs">Tags</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((t) => {
                      const active = form.tag_ids.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          disabled={!canManageBlog}
                          onClick={() =>
                            patchForm({
                              tag_ids: active
                                ? form.tag_ids.filter((id) => id !== t.id)
                                : [...form.tag_ids, t.id],
                            })
                          }
                          className={`rounded-full border px-2.5 py-0.5 text-xs transition ${
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-white text-muted-foreground hover:border-blue-300"
                          }`}
                        >
                          #{t.name}
                        </button>
                      );
                    })}
                  </div>
                  {canManageBlog && (
                    <div className="flex gap-1.5">
                      <Input
                        value={quickTagInput}
                        onChange={(e) => setQuickTagInput(e.target.value)}
                        placeholder="Nova tag..."
                        className="h-8 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8"
                        disabled={isPending || !quickTagInput.trim()}
                        onClick={() => handleCreateTag(quickTagInput, true)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Autor exibido</Label>
                  <Input
                    value={form.author_name}
                    disabled={!canManageBlog}
                    onChange={(e) => patchForm({ author_name: e.target.value })}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">SEO do Artigo</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Título SEO (Google / compartilhamento)</Label>
                  <Input
                    value={form.seo_title}
                    disabled={!canManageBlog}
                    placeholder={form.title || "Título exibido no Google"}
                    onChange={(e) => patchForm({ seo_title: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Descrição SEO (meta description)</Label>
                  <Textarea
                    rows={3}
                    value={form.seo_description}
                    disabled={!canManageBlog}
                    placeholder="Resumo atraente de até 155 caracteres para buscas no Google."
                    onChange={(e) => patchForm({ seo_description: e.target.value })}
                  />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <Label className="text-xs">Permitir indexação no Google</Label>
                  <Switch
                    checked={form.allow_indexing}
                    disabled={!canManageBlog}
                    onCheckedChange={(checked) => patchForm({ allow_indexing: checked })}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Modal: Pré-visualização completa do artigo */}
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
            <DialogHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <DialogTitle>Pré-visualização do Artigo</DialogTitle>
                <DialogDescription>
                  Visualize exatamente como o artigo será lido pelos visitantes no Blog público.
                </DialogDescription>
              </div>
              <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
                <Button
                  type="button"
                  size="sm"
                  variant={previewViewport === "desktop" ? "default" : "ghost"}
                  onClick={() => setPreviewViewport("desktop")}
                >
                  <Monitor className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={previewViewport === "tablet" ? "default" : "ghost"}
                  onClick={() => setPreviewViewport("tablet")}
                >
                  <Tablet className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={previewViewport === "mobile" ? "default" : "ghost"}
                  onClick={() => setPreviewViewport("mobile")}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                </Button>
              </div>
            </DialogHeader>

            <div className="rounded-xl bg-slate-100 p-4">
              <article
                className="mx-auto space-y-6 rounded-xl border bg-white p-6 shadow-sm"
                style={{
                  width:
                    previewViewport === "desktop"
                      ? "100%"
                      : previewViewport === "tablet"
                        ? "720px"
                        : "375px",
                  maxWidth: "100%",
                }}
              >
                <div className="space-y-2">
                  <Badge variant="outline" className="border-blue-200 text-blue-700">
                    {form.category_name || "Novidades"}
                  </Badge>
                  <h1 className="font-serif text-3xl font-bold text-[#0b2454]">
                    {form.title || "Título do Artigo"}
                  </h1>
                  {form.subtitle && <p className="text-base text-slate-600">{form.subtitle}</p>}
                  <p className="text-xs text-slate-500">Por {form.author_name || currentUserName}</p>
                </div>

                {form.cover_image_url && (
                  <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl">
                    <Image
                      src={form.cover_image_url}
                      alt={form.featured_image_alt || form.title}
                      fill
                      unoptimized
                      className="object-cover"
                    />
                  </div>
                )}

                <RichArticleRenderer content={form.content} />
              </article>
            </div>
          </DialogContent>
        </Dialog>

        {/* Modal: Agendar Publicação */}
        <Dialog open={scheduleModalOpen} onOpenChange={setScheduleModalOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Agendar publicação do artigo</DialogTitle>
              <DialogDescription>
                Escolha a data e horário em que o artigo ficará automaticamente visível no Blog
                público, sem necessidade de deploy.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 py-2">
              <Label className="text-xs">Data e horário da publicação</Label>
              <Input
                type="datetime-local"
                value={form.scheduled_for}
                onChange={(e) => patchForm({ scheduled_for: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setScheduleModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={isPending || !form.scheduled_for}
                onClick={() => submitPost("scheduled", form.scheduled_for)}
              >
                <CalendarClock className="h-3.5 w-3.5" />
                Confirmar agendamento
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Modal: Versões Anteriores do Artigo */}
        <Dialog open={versionsModalOpen} onOpenChange={setVersionsModalOpen}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Histórico de versões deste artigo</DialogTitle>
              <DialogDescription>
                Restaure uma versão anterior a qualquer momento. A restauração cria um novo registro
                de auditoria sem apagar o histórico.
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
              {postVersions.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Nenhuma versão anterior registrada ainda.
                </p>
              ) : (
                postVersions.map((ver) => (
                  <div
                    key={ver.id}
                    className="flex items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">
                        v{ver.version_number} · {ver.change_type}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {ver.actor_name} · {formatDateBR(ver.created_at.slice(0, 10))}
                      </p>
                      {ver.summary && (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{ver.summary}</p>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isPending}
                      onClick={() => handleRestoreVersion(ver.id)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restaurar
                    </Button>
                  </div>
                ))
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // ==================== TELA DE LISTAGEM + CATEGORIAS & TAGS ====================
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
          <Button
            type="button"
            size="sm"
            variant={activeTab === "articles" ? "default" : "ghost"}
            onClick={() => setActiveTab("articles")}
          >
            Artigos ({posts.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeTab === "taxonomy" ? "default" : "ghost"}
            onClick={() => setActiveTab("taxonomy")}
          >
            <FolderKanban className="h-3.5 w-3.5" />
            Categorias ({categories.length}) &amp; Tags ({tags.length})
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/site/noticias" target="_blank">
              <ExternalLink className="h-3.5 w-3.5" />
              Blog público
            </Link>
          </Button>
          {canManageBlog && (
            <Button type="button" size="sm" onClick={openNewArticle}>
              <Plus className="h-4 w-4" />
              Novo artigo
            </Button>
          )}
        </div>
      </div>

      {activeTab === "taxonomy" ? (
        <div className="grid gap-5 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Categorias do Blog</CardTitle>
              <CardDescription className="text-xs">
                Organize os artigos por tema para facilitar a navegação dos visitantes.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {canManageBlog && (
                <div className="flex items-center gap-2">
                  <Input
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Nome da nova categoria"
                    className="text-sm"
                  />
                  <input
                    type="color"
                    value={newCategoryColor}
                    onChange={(e) => setNewCategoryColor(e.target.value)}
                    className="h-9 w-10 cursor-pointer rounded border p-1"
                    title="Cor da categoria"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isPending || !newCategoryName.trim()}
                    onClick={handleCreateCategory}
                  >
                    Adicionar
                  </Button>
                </div>
              )}

              <div className="space-y-2">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between rounded-lg border px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: cat.color || "#1D4ED8" }}
                      />
                      <span className="text-sm font-medium">{cat.name}</span>
                      <span className="text-xs text-muted-foreground">/{cat.slug}</span>
                    </div>
                    {canManageBlog && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        disabled={isPending}
                        onClick={() => handleDeleteCategory(cat.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Tags de Assuntos</CardTitle>
              <CardDescription className="text-xs">
                Etiquetas para conectar artigos relacionados e melhorar o SEO.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {canManageBlog && (
                <div className="flex items-center gap-2">
                  <Input
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                    placeholder="Ex: ballet-infantil, espetaculo, matriculas"
                    className="text-sm"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isPending || !newTagName.trim()}
                    onClick={() => handleCreateTag(newTagName, false)}
                  >
                    Adicionar
                  </Button>
                </div>
              )}

              {tags.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Nenhuma tag criada ainda.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {tags.map((t) => (
                    <Badge key={t.id} variant="secondary" className="gap-1.5 py-1 pl-2.5 pr-1.5">
                      <Tag className="h-3 w-3" />
                      {t.name}
                      {canManageBlog && (
                        <button
                          type="button"
                          onClick={() => handleDeleteTag(t.id)}
                          className="ml-1 rounded hover:text-destructive"
                          title="Excluir tag"
                        >
                          ×
                        </button>
                      )}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <>
          {/* Filtros */}
          <Card>
            <CardContent className="grid gap-3 p-4 md:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar artigo por título..."
                  className="pl-9"
                />
              </div>

              <Select value={filterCategory} onValueChange={setFilterCategory}>
                <SelectTrigger>
                  <SelectValue placeholder="Filtrar por categoria" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas as categorias</SelectItem>
                  {categories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.name}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger>
                  <SelectValue placeholder="Filtrar por status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os status</SelectItem>
                  {(Object.keys(POST_STATUS_LABELS) as WebsitePostStatus[]).map((st) => (
                    <SelectItem key={st} value={st}>
                      {POST_STATUS_LABELS[st]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          {/* Listagem de Artigos */}
          {filteredPosts.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                Nenhum artigo encontrado para os filtros selecionados.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredPosts.map((post) => (
                <Card key={post.id} className="overflow-hidden">
                  <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      {post.cover_image_url && (
                        <div className="relative hidden h-16 w-24 shrink-0 overflow-hidden rounded-md border sm:block">
                          <Image
                            src={post.cover_image_url}
                            alt={post.featured_image_alt || post.title}
                            fill
                            unoptimized
                            className="object-cover"
                          />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-[10px]">
                            {post.category}
                          </Badge>
                          <Badge variant={statusBadgeVariant(post.status)} className="text-[10px]">
                            {POST_STATUS_LABELS[post.status]}
                          </Badge>
                          {post.tags?.map((t) => (
                            <span key={t.id} className="text-[10px] text-blue-700">
                              #{t.name}
                            </span>
                          ))}
                        </div>
                        <p className="truncate font-serif text-base font-bold text-[#0b2454]">
                          {post.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                          <span>Autor: {post.author_name || "Equipe"}</span>
                          <span>Criado em {formatDateBR(post.created_at.slice(0, 10))}</span>
                          {post.status === "scheduled" && post.scheduled_for && (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                              <Clock className="h-3 w-3" />
                              Agendado: {new Date(post.scheduled_for).toLocaleString("pt-BR")}
                            </span>
                          )}
                          {post.status === "published" && post.published_at && (
                            <span>Publicado em {formatDateBR(post.published_at.slice(0, 10))}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {post.status === "published" && (
                        <Button variant="ghost" size="sm" asChild>
                          <Link href={`/site/noticias/${post.slug}`} target="_blank">
                            <ExternalLink className="h-3.5 w-3.5" />
                            Ver
                          </Link>
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openEditArticle(post)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        {canManageBlog ? "Editar" : "Visualizar"}
                      </Button>
                      {canManageBlog && (
                        <>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            disabled={isPending}
                            title="Duplicar artigo"
                            onClick={() => handleDuplicate(post.id)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          {post.status !== "archived" && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              disabled={isPending}
                              title="Arquivar artigo"
                              onClick={() => handleQuickStatus(post.id, "archived")}
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            disabled={isPending}
                            title="Excluir artigo"
                            onClick={() => setDeleteTarget(post)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {/* Modal: Confirmar exclusão de artigo */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir artigo permanentemente?</DialogTitle>
            <DialogDescription>
              O artigo <strong>{deleteTarget?.title}</strong> será excluído do Blog. O registro da
              exclusão permanecerá auditado no Histórico.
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
              onClick={handleDeleteConfirm}
            >
              Confirmar exclusão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
