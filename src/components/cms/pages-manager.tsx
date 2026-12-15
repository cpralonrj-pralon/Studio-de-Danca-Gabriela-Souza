"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Edit3,
  ExternalLink,
  Eye,
  FilePlus2,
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
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteInstitutionalPageAction,
  restoreInstitutionalPageVersionAction,
  saveInstitutionalPageAction,
} from "@/actions/cms-pages.actions";
import {
  BUILTIN_PROTECTED_PAGE_SLUGS,
  getInstitutionalTemplate,
  INSTITUTIONAL_PAGE_TEMPLATES,
  resolvePublicPageHref,
  type InstitutionalPageTemplate,
} from "@/lib/cms/page-templates";
import { slugifyCmsText } from "@/lib/cms/rich-content";
import { formatDateBR } from "@/lib/formatters";
import {
  CMS_PAGE_STATUS_LABELS,
  type CmsPageStatus,
  type WebsiteContentVersion,
} from "@/types/cms";
import type { WebsitePage } from "@/types/website";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { InstitutionalPageRenderer } from "./institutional-page-renderer";
import { RichArticleEditor } from "./rich-article-editor";

interface PageFormState {
  id: string | null;
  slug: string;
  title: string;
  subtitle: string;
  hero_banner_url: string;
  template_key: string;
  content_json: Record<string, unknown>;
  seo_title: string;
  seo_description: string;
  seo_og_image_url: string;
  allow_indexing: boolean;
  status: CmsPageStatus;
}

function str(val: unknown): string {
  return typeof val === "string" ? val : "";
}

export function InstitutionalPagesManager({
  initialPages,
  versionsByPage,
  mediaLibrary,
  schoolName,
  canEdit,
  canPublish,
  canApprove,
  canRestore,
  requireApproval,
}: {
  initialPages: WebsitePage[];
  versionsByPage: Record<string, WebsiteContentVersion[]>;
  mediaLibrary: CmsMediaPickerItem[];
  schoolName: string;
  canEdit: boolean;
  canPublish: boolean;
  canApprove: boolean;
  canRestore: boolean;
  requireApproval: boolean;
}) {
  const [pages, setPages] = useState<WebsitePage[]>(initialPages);
  const [search, setSearch] = useState("");
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [form, setForm] = useState<PageFormState | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "tablet" | "mobile">(
    "desktop"
  );
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WebsitePage | null>(null);
  const [isPending, startTransition] = useTransition();

  const canPublishDirectly = canPublish && (!requireApproval || canApprove);

  const filteredPages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.subtitle ?? "").toLowerCase().includes(q)
    );
  }, [pages, search]);

  function startFromTemplate(tpl: InstitutionalPageTemplate) {
    setForm({
      id: null,
      slug: tpl.suggestedSlug,
      title: tpl.suggestedTitle,
      subtitle: tpl.suggestedSubtitle,
      hero_banner_url: "",
      template_key: tpl.key,
      content_json: structuredClone(tpl.initialContent),
      seo_title: tpl.suggestedTitle,
      seo_description: tpl.suggestedSubtitle,
      seo_og_image_url: "",
      allow_indexing: true,
      status: "draft",
    });
    setTemplateModalOpen(false);
  }

  function openExistingPage(page: WebsitePage) {
    const baseJson =
      page.draft_content_json && Object.keys(page.draft_content_json).length > 0
        ? page.draft_content_json
        : (page.content_json ?? {});

    // Garante que páginas legadas (como "sobre" com `history`) abram já preenchidas no editor rico
    const normalizedJson: Record<string, unknown> = { ...baseJson };
    if (!normalizedJson.body_markdown && typeof normalizedJson.history === "string") {
      normalizedJson.body_markdown = normalizedJson.history;
    }

    setForm({
      id: page.id,
      slug: page.slug,
      title: page.title,
      subtitle: page.subtitle ?? "",
      hero_banner_url: page.hero_banner_url ?? "",
      template_key: page.template_key || (page.slug === "sobre" ? "quem_somos" : "institutional_basic"),
      content_json: normalizedJson,
      seo_title: page.seo_title ?? "",
      seo_description: page.seo_description ?? "",
      seo_og_image_url: page.seo_og_image_url ?? "",
      allow_indexing: page.allow_indexing ?? true,
      status: page.status ?? (page.is_published ? "published" : "draft"),
    });
  }

  function setContentField(key: string, value: unknown) {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            content_json: {
              ...prev.content_json,
              [key]: value,
              ...(key === "body_markdown" ? { history: value } : {}),
            },
          }
        : prev
    );
  }

  function handleSave(targetStatus: CmsPageStatus) {
    if (!form) return;
    startTransition(async () => {
      const res = await saveInstitutionalPageAction({
        id: form.id,
        slug: form.slug || slugifyCmsText(form.title),
        title: form.title,
        subtitle: form.subtitle,
        hero_banner_url: form.hero_banner_url || null,
        template_key: form.template_key,
        content_json: form.content_json,
        seo_title: form.seo_title || form.title,
        seo_description: form.seo_description || form.subtitle,
        seo_og_image_url: form.seo_og_image_url || form.hero_banner_url || null,
        allow_indexing: form.allow_indexing,
        status: targetStatus,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      setPages((prev) => {
        const exists = prev.some((p) => p.id === res.data.id);
        return exists
          ? prev.map((p) => (p.id === res.data.id ? res.data : p))
          : [res.data, ...prev];
      });
      setForm((prev) =>
        prev
          ? {
              ...prev,
              id: res.data.id,
              slug: res.data.slug,
              status: res.data.status ?? targetStatus,
            }
          : prev
      );

      if (targetStatus === "published") {
        toast.success(`Página "/${res.data.slug}" publicada no site imediatamente (sem deploy)!`);
      } else if (targetStatus === "pending_approval") {
        toast.success("Página enviada para aprovação.");
      } else {
        toast.success("Rascunho da página salvo com sucesso!");
      }
    });
  }

  function handleConfirmDelete() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    startTransition(async () => {
      const res = await deleteInstitutionalPageAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setPages((prev) => prev.filter((p) => p.id !== id));
      setDeleteTarget(null);
      if (form?.id === id) setForm(null);
      toast.success("Página removida.");
    });
  }

  function handleRestoreVersion(versionId: string) {
    if (!form?.id) return;
    startTransition(async () => {
      const res = await restoreInstitutionalPageVersionAction(form.id!, versionId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setPages((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
      openExistingPage(res.data);
      setVersionsOpen(false);
      toast.success("Versão anterior restaurada com registro de auditoria!");
    });
  }

  // ==================== EDITOR DA PÁGINA ====================
  if (form) {
    const isProtectedSlug = Boolean(form.id) && BUILTIN_PROTECTED_PAGE_SLUGS.has(form.slug);
    const tpl = getInstitutionalTemplate(form.template_key);
    const pageVersions = form.id ? (versionsByPage[form.id] ?? []) : [];
    const highlights = (
      Array.isArray(form.content_json.highlights) ? form.content_json.highlights : []
    ) as Array<{ title?: string; description?: string; image_url?: string }>;
    const faqItems = (
      Array.isArray(form.content_json.faq_items) ? form.content_json.faq_items : []
    ) as Array<{ question?: string; answer?: string }>;
    const valuesText = Array.isArray(form.content_json.values)
      ? (form.content_json.values as string[]).join(", ")
      : "";

    return (
      <div className="space-y-4">
        <Card className="border-blue-100 bg-white">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setForm(null)}>
                <ArrowLeft className="h-3.5 w-3.5" />
                Voltar às páginas
              </Button>
              <Badge variant="outline" className="border-blue-200 text-blue-700">
                Modelo: {tpl.label}
              </Badge>
              <Badge variant={form.status === "published" ? "success" : "secondary"}>
                {CMS_PAGE_STATUS_LABELS[form.status]}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {form.id && form.status === "published" && (
                <Button size="sm" variant="outline" asChild>
                  <Link href={resolvePublicPageHref(form.slug)} target="_blank">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Abrir página
                  </Link>
                </Button>
              )}

              <Button type="button" size="sm" variant="outline" onClick={() => setPreviewOpen(true)}>
                <Eye className="h-3.5 w-3.5" />
                Pré-visualizar
              </Button>

              {form.id && canRestore && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setVersionsOpen(true)}
                >
                  <History className="h-3.5 w-3.5" />
                  Versões ({pageVersions.length})
                </Button>
              )}

              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={isPending}
                  onClick={() => handleSave("draft")}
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
                  onClick={() => handleSave("pending_approval")}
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
                  onClick={() => handleSave("published")}
                >
                  <Rocket className="h-3.5 w-3.5" />
                  Publicar página
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
          <Card>
            <CardContent className="space-y-5 pt-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Título da página *</Label>
                  <Input
                    value={form.title}
                    disabled={!canEdit}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      setForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              title: nextTitle,
                              slug: !prev.id ? slugifyCmsText(nextTitle) : prev.slug,
                            }
                          : prev
                      );
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">URL amigável (slug)</Label>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground">
                      {BUILTIN_PROTECTED_PAGE_SLUGS.has(form.slug) ? "/site/" : "/site/p/"}
                    </span>
                    <Input
                      value={form.slug}
                      disabled={!canEdit || isProtectedSlug}
                      className="font-mono text-xs"
                      onChange={(e) =>
                        setForm((prev) =>
                          prev ? { ...prev, slug: slugifyCmsText(e.target.value) } : prev
                        )
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Subtítulo / chamada inicial</Label>
                <Input
                  value={form.subtitle}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setForm((prev) => (prev ? { ...prev, subtitle: e.target.value } : prev))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Conteúdo principal</Label>
                <RichArticleEditor
                  value={str(form.content_json.body_markdown)}
                  onChange={(val) => setContentField("body_markdown", val)}
                  disabled={!canEdit}
                  mediaLibrary={mediaLibrary}
                />
              </div>

              {/* Campos específicos: Quem Somos / Nossa História */}
              {(form.template_key === "quem_somos" || form.slug === "sobre") && (
                <div className="space-y-3 rounded-lg border bg-blue-50/30 p-4">
                  <p className="text-xs font-semibold text-[#0b2454]">
                    Missão, Visão e Valores
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-xs">Missão</Label>
                      <Textarea
                        rows={2}
                        value={str(form.content_json.mission)}
                        disabled={!canEdit}
                        onChange={(e) => setContentField("mission", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Visão</Label>
                      <Textarea
                        rows={2}
                        value={str(form.content_json.vision)}
                        disabled={!canEdit}
                        onChange={(e) => setContentField("vision", e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Valores (separados por vírgula)</Label>
                    <Input
                      value={valuesText}
                      disabled={!canEdit}
                      placeholder="Acolhimento, Técnica, Musicalidade, Respeito"
                      onChange={(e) =>
                        setContentField(
                          "values",
                          e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean)
                        )
                      }
                    />
                  </div>
                </div>
              )}

              {/* Campos específicos: Estrutura / Destaques */}
              {form.template_key === "estrutura" && (
                <div className="space-y-3 rounded-lg border bg-blue-50/30 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#0b2454]">
                      Ambientes e Destaques ({highlights.length})
                    </p>
                    {canEdit && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setContentField("highlights", [
                            ...highlights,
                            { title: "", description: "", image_url: "" },
                          ])
                        }
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Adicionar ambiente
                      </Button>
                    )}
                  </div>
                  {highlights.map((hl, idx) => (
                    <div key={idx} className="space-y-2 rounded-md border bg-white p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">Destaque #{idx + 1}</span>
                        {canEdit && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() =>
                              setContentField(
                                "highlights",
                                highlights.filter((_, i) => i !== idx)
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        )}
                      </div>
                      <Input
                        value={str(hl.title)}
                        disabled={!canEdit}
                        placeholder="Nome do espaço (ex: Sala Principal)"
                        onChange={(e) => {
                          const next = [...highlights];
                          next[idx] = { ...hl, title: e.target.value };
                          setContentField("highlights", next);
                        }}
                      />
                      <Textarea
                        rows={2}
                        value={str(hl.description)}
                        disabled={!canEdit}
                        placeholder="Descrição do espaço"
                        onChange={(e) => {
                          const next = [...highlights];
                          next[idx] = { ...hl, description: e.target.value };
                          setContentField("highlights", next);
                        }}
                      />
                      <CmsImageField
                        label="Foto do espaço"
                        value={str(hl.image_url)}
                        onChange={(url) => {
                          const next = [...highlights];
                          next[idx] = { ...hl, image_url: url };
                          setContentField("highlights", next);
                        }}
                        folder="pages"
                        disabled={!canEdit}
                        mediaLibrary={mediaLibrary}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Campos específicos: Perguntas Frequentes (FAQ) */}
              {form.template_key === "faq" && (
                <div className="space-y-3 rounded-lg border bg-blue-50/30 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#0b2454]">
                      Perguntas e Respostas ({faqItems.length})
                    </p>
                    {canEdit && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setContentField("faq_items", [
                            ...faqItems,
                            { question: "", answer: "" },
                          ])
                        }
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Adicionar pergunta
                      </Button>
                    )}
                  </div>
                  {faqItems.map((item, idx) => (
                    <div key={idx} className="space-y-2 rounded-md border bg-white p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">Pergunta #{idx + 1}</span>
                        {canEdit && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() =>
                              setContentField(
                                "faq_items",
                                faqItems.filter((_, i) => i !== idx)
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        )}
                      </div>
                      <Input
                        value={str(item.question)}
                        disabled={!canEdit}
                        placeholder="Pergunta..."
                        onChange={(e) => {
                          const next = [...faqItems];
                          next[idx] = { ...item, question: e.target.value };
                          setContentField("faq_items", next);
                        }}
                      />
                      <Textarea
                        rows={2}
                        value={str(item.answer)}
                        disabled={!canEdit}
                        placeholder="Resposta clara para alunos e responsáveis..."
                        onChange={(e) => {
                          const next = [...faqItems];
                          next[idx] = { ...item, answer: e.target.value };
                          setContentField("faq_items", next);
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* CTA final da página */}
              <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Botão final — texto (opcional)</Label>
                  <Input
                    value={str(form.content_json.cta_label)}
                    disabled={!canEdit}
                    placeholder="Ex: Agendar aula experimental"
                    onChange={(e) => setContentField("cta_label", e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Botão final — link</Label>
                  <Input
                    value={str(form.content_json.cta_href)}
                    disabled={!canEdit}
                    placeholder="/site/aula-experimental"
                    onChange={(e) => setContentField("cta_href", e.target.value)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Imagem de Destaque</CardTitle>
              </CardHeader>
              <CardContent>
                <CmsImageField
                  label="Banner do topo da página"
                  value={form.hero_banner_url}
                  onChange={(url) =>
                    setForm((prev) => (prev ? { ...prev, hero_banner_url: url } : prev))
                  }
                  folder="pages"
                  disabled={!canEdit}
                  mediaLibrary={mediaLibrary}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">SEO & Indexação</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs">Título SEO</Label>
                  <Input
                    value={form.seo_title}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setForm((prev) => (prev ? { ...prev, seo_title: e.target.value } : prev))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Meta description</Label>
                  <Textarea
                    rows={3}
                    value={form.seo_description}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setForm((prev) =>
                        prev ? { ...prev, seo_description: e.target.value } : prev
                      )
                    }
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Indexar no Google</Label>
                  <Switch
                    checked={form.allow_indexing}
                    disabled={!canEdit}
                    onCheckedChange={(checked) =>
                      setForm((prev) => (prev ? { ...prev, allow_indexing: checked } : prev))
                    }
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Modal Pré-visualização */}
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
            <DialogHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <DialogTitle>Pré-visualização da Página</DialogTitle>
                <DialogDescription>
                  Visualize a página antes de publicar para o público.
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
              <div
                className="mx-auto overflow-hidden rounded-xl border bg-white shadow-sm"
                style={{
                  width:
                    previewViewport === "desktop"
                      ? "100%"
                      : previewViewport === "tablet"
                        ? "768px"
                        : "390px",
                  maxWidth: "100%",
                }}
              >
                <InstitutionalPageRenderer
                  title={form.title || "Título da Página"}
                  subtitle={form.subtitle}
                  heroBannerUrl={form.hero_banner_url}
                  contentJson={form.content_json}
                  schoolName={schoolName}
                />
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Modal Histórico de Versões */}
        <Dialog open={versionsOpen} onOpenChange={setVersionsOpen}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Versões anteriores da página</DialogTitle>
              <DialogDescription>
                Restaure qualquer versão anterior preservando todo o histórico de auditoria.
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[360px] space-y-2 overflow-y-auto">
              {pageVersions.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Nenhuma versão anterior registrada ainda.
                </p>
              ) : (
                pageVersions.map((ver) => (
                  <div
                    key={ver.id}
                    className="flex items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div>
                      <p className="text-xs font-semibold">
                        v{ver.version_number} · {ver.change_type}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {ver.actor_name} · {formatDateBR(ver.created_at.slice(0, 10))}
                      </p>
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

  // ==================== LISTAGEM DE PÁGINAS ====================
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar página por título ou URL..."
            className="pl-9"
          />
        </div>

        {canEdit && (
          <Button type="button" size="sm" onClick={() => setTemplateModalOpen(true)}>
            <FilePlus2 className="h-4 w-4" />
            Nova página institucional
          </Button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredPages.map((p) => {
          const isProtected = BUILTIN_PROTECTED_PAGE_SLUGS.has(p.slug);
          const publicHref = resolvePublicPageHref(p.slug);
          const st: CmsPageStatus = p.status ?? (p.is_published ? "published" : "draft");
          return (
            <Card key={p.id} className="flex flex-col justify-between">
              <CardHeader className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {publicHref}
                  </Badge>
                  <Badge variant={st === "published" ? "success" : "secondary"} className="text-[10px]">
                    {CMS_PAGE_STATUS_LABELS[st]}
                  </Badge>
                </div>
                <CardTitle className="font-serif text-lg text-[#0b2454]">{p.title}</CardTitle>
                <CardDescription className="line-clamp-2 text-xs">
                  {p.subtitle || "Sem subtítulo definido."}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3 border-t pt-3">
                <p className="text-[11px] text-muted-foreground">
                  Atualizada em {formatDateBR(p.updated_at.slice(0, 10))}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => openExistingPage(p)}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    {canEdit ? "Editar" : "Visualizar"}
                  </Button>
                  {p.is_published && (
                    <Button size="sm" variant="ghost" asChild>
                      <Link href={publicHref} target="_blank">
                        <ExternalLink className="h-3.5 w-3.5" />
                        Ver
                      </Link>
                    </Button>
                  )}
                  {canEdit && !isProtected && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="ml-auto h-8 w-8"
                      onClick={() => setDeleteTarget(p)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Modal: Escolher Modelo Predefinido */}
      <Dialog open={templateModalOpen} onOpenChange={setTemplateModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Criar página a partir de um modelo pronto</DialogTitle>
            <DialogDescription>
              Escolha a estrutura ideal — todos os textos, fotos e seções poderão ser editados sem
              código.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {INSTITUTIONAL_PAGE_TEMPLATES.map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                onClick={() => startFromTemplate(tpl)}
                className="rounded-lg border border-border bg-white p-3.5 text-left transition hover:border-primary hover:bg-blue-50/40"
              >
                <p className="text-sm font-semibold text-[#0b2454]">{tpl.label}</p>
                <p className="mt-1 text-xs text-muted-foreground">{tpl.description}</p>
                <p className="mt-2 font-mono text-[10px] text-blue-700">
                  /site/p/{tpl.suggestedSlug}
                </p>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmar Exclusão */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir página institucional?</DialogTitle>
            <DialogDescription>
              A página <strong>{deleteTarget?.title}</strong> será excluída do website. A ação
              permanece registrada no histórico de auditoria.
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
              Confirmar exclusão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
