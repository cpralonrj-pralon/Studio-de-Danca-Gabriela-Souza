"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileEdit,
  Globe,
  Image as ImageIcon,
  MessageCircle,
  Newspaper,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  addWebsiteMediaAction,
  convertLeadToStudentAction,
  createWebsiteGalleryAction,
  deleteWebsiteMediaAction,
  deleteWebsitePostAction,
  saveWebsitePageAction,
  saveWebsitePostAction,
  updateLeadStatusAction,
} from "@/actions/website.actions";
import { formatDateTimeBR, toSaoPauloDateKey } from "@/lib/formatters";
import type { WebsiteAdminOverview } from "@/lib/queries/website";
import {
  LEAD_SOURCE_LABELS,
  LEAD_STATUS_LABELS,
  POST_STATUS_LABELS,
  type LeadStatus,
  type WebsiteLead,
  type WebsitePage,
  type WebsitePost,
  type WebsitePostStatus,
} from "@/types/website";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { WhatsAppContactPanel } from "@/components/communications/whatsapp-contact-panel";

function leadBadgeVariant(
  status: LeadStatus
): "success" | "warning" | "destructive" | "secondary" | "outline" {
  switch (status) {
    case "converted":
      return "success";
    case "new":
      return "warning";
    case "trial_scheduled":
    case "trial_completed":
      return "outline";
    case "not_converted":
      return "destructive";
    default:
      return "secondary";
  }
}

export function WebsiteCmsManager({
  overview,
  canManageWebsite,
  canConvertLeads,
  schoolName = "Escola de Dança",
  whatsappApiConfigured = false,
}: {
  overview: WebsiteAdminOverview;
  canManageWebsite: boolean;
  canConvertLeads: boolean;
  schoolName?: string;
  whatsappApiConfigured?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [leadFilter, setLeadFilter] = useState<string>("");

  // Modal de atendimento de Lead
  const [activeLead, setActiveLead] = useState<WebsiteLead | null>(null);
  const [leadStatus, setLeadStatus] = useState<LeadStatus>("in_progress");
  const [leadNote, setLeadNote] = useState("");
  const [leadTrialAt, setLeadTrialAt] = useState("");

  // Modal de edição de Página/SEO
  const [editPage, setEditPage] = useState<WebsitePage | null>(null);
  const [pageTitle, setPageTitle] = useState("");
  const [pageSubtitle, setPageSubtitle] = useState("");
  const [pageBanner, setPageBanner] = useState("");
  const [pageSeoTitle, setPageSeoTitle] = useState("");
  const [pageSeoDesc, setPageSeoDesc] = useState("");
  const [pagePublished, setPagePublished] = useState(true);
  const [pageExtraText, setPageExtraText] = useState("");

  // Modal de Notícia
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [editingPostId, setEditingPostId] = useState<string | undefined>(undefined);
  const [postTitle, setPostTitle] = useState("");
  const [postCategory, setPostCategory] = useState("Novidades");
  const [postExcerpt, setPostExcerpt] = useState("");
  const [postContent, setPostContent] = useState("");
  const [postCover, setPostCover] = useState("");
  const [postStatus, setPostStatus] = useState<WebsitePostStatus>("published");

  // Modal de Galeria e Mídia
  const [galOpen, setGalOpen] = useState(false);
  const [galTitle, setGalTitle] = useState("");
  const [galDesc, setGalDesc] = useState("");
  const [mediaOpen, setMediaOpen] = useState(false);
  const [mediaGalleryId, setMediaGalleryId] = useState("");
  const [mediaTitle, setMediaTitle] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");

  const filteredLeads = overview.leads.filter((l) => !leadFilter || l.status === leadFilter);

  const todayKey = toSaoPauloDateKey(new Date());
  const scheduledTrialLeads = overview.leads
    .filter((l) => Boolean(l.trial_scheduled_at) && l.status !== "not_converted")
    .sort((a, b) =>
      String(a.trial_scheduled_at ?? "").localeCompare(String(b.trial_scheduled_at ?? ""))
    );

  const todayTrials = scheduledTrialLeads.filter(
    (l) =>
      l.status !== "trial_completed" &&
      toSaoPauloDateKey(new Date(l.trial_scheduled_at!)) === todayKey
  );
  const upcomingTrials = scheduledTrialLeads.filter(
    (l) =>
      l.status !== "trial_completed" &&
      toSaoPauloDateKey(new Date(l.trial_scheduled_at!)) > todayKey
  );
  const awaitingScheduleTrials = overview.leads.filter(
    (l) =>
      !l.trial_scheduled_at &&
      (l.source === "trial_class" || l.status === "trial_scheduled") &&
      l.status !== "converted" &&
      l.status !== "not_converted" &&
      l.status !== "trial_completed"
  );
  const pastOrCompletedTrials = overview.leads.filter(
    (l) =>
      l.status === "trial_completed" ||
      (Boolean(l.trial_scheduled_at) &&
        l.status !== "not_converted" &&
        toSaoPauloDateKey(new Date(l.trial_scheduled_at!)) < todayKey)
  );

  async function handleMarkTrialCompleted(lead: WebsiteLead) {
    setBusy(true);
    const res = await updateLeadStatusAction({
      lead_id: lead.id,
      status: "trial_completed",
      trial_scheduled_at: lead.trial_scheduled_at,
      note: "Aula experimental marcada como realizada pela agenda.",
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Aula experimental de ${lead.student_name} marcada como realizada!`);
    router.refresh();
  }

  function openLeadDialog(lead: WebsiteLead) {
    setActiveLead(lead);
    setLeadStatus(lead.status);
    setLeadNote("");
    setLeadTrialAt(lead.trial_scheduled_at ? lead.trial_scheduled_at.slice(0, 16) : "");
  }

  async function handleUpdateLead(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLead) return;
    setBusy(true);
    const nextStatus =
      leadTrialAt && (leadStatus === "new" || leadStatus === "in_progress")
        ? "trial_scheduled"
        : leadStatus;
    const res = await updateLeadStatusAction({
      lead_id: activeLead.id,
      status: nextStatus,
      trial_scheduled_at: leadTrialAt ? new Date(leadTrialAt).toISOString() : null,
      note: leadNote || null,
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Status do lead atualizado.");
    setActiveLead(null);
    router.refresh();
  }

  async function handleConvertLead(lead: WebsiteLead) {
    setBusy(true);
    const res = await convertLeadToStudentAction(lead.id, "Conversão realizada no painel de Leads");
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(
      res.data.reused_student
        ? "Lead vinculado ao cadastro de aluno já existente (sem duplicidade)."
        : "Lead convertido em aluno pré-cadastrado com sucesso!"
    );
    setActiveLead(null);
    router.refresh();
  }

  function openPageEditor(page: WebsitePage) {
    setEditPage(page);
    setPageTitle(page.title);
    setPageSubtitle(page.subtitle ?? "");
    setPageBanner(page.hero_banner_url ?? "");
    setPageSeoTitle(page.seo_title ?? "");
    setPageSeoDesc(page.seo_description ?? "");
    setPagePublished(page.is_published);
    const content = page.content_json ?? {};
    if (page.slug === "sobre") {
      setPageExtraText(String(content.history ?? ""));
    } else if (page.slug === "contato") {
      setPageExtraText(String(content.address ?? ""));
    } else {
      setPageExtraText(String(content.hero_badge ?? "Matrículas Abertas"));
    }
  }

  async function handleSavePage(e: React.FormEvent) {
    e.preventDefault();
    if (!editPage) return;
    const nextJson = { ...(editPage.content_json ?? {}) };
    if (editPage.slug === "sobre") nextJson.history = pageExtraText;
    else if (editPage.slug === "contato") nextJson.address = pageExtraText;
    else nextJson.hero_badge = pageExtraText;

    setBusy(true);
    const res = await saveWebsitePageAction({
      slug: editPage.slug,
      title: pageTitle,
      subtitle: pageSubtitle || null,
      hero_banner_url: pageBanner || null,
      content_json: nextJson,
      seo_title: pageSeoTitle || null,
      seo_description: pageSeoDesc || null,
      is_published: pagePublished,
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Página "${editPage.slug}" atualizada.`);
    setEditPage(null);
    router.refresh();
  }

  function openPostModal(post?: WebsitePost) {
    setEditingPostId(post?.id);
    setPostTitle(post?.title ?? "");
    setPostCategory(post?.category ?? "Novidades");
    setPostExcerpt(post?.excerpt ?? "");
    setPostContent(post?.content ?? "");
    setPostCover(post?.cover_image_url ?? "");
    setPostStatus(post?.status ?? "published");
    setPostModalOpen(true);
  }

  async function handleSavePost(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await saveWebsitePostAction({
      id: editingPostId,
      title: postTitle,
      category: postCategory,
      excerpt: postExcerpt || null,
      content: postContent,
      cover_image_url: postCover || null,
      status: postStatus,
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(editingPostId ? "Notícia atualizada." : "Notícia publicada.");
    setPostModalOpen(false);
    router.refresh();
  }

  async function handleDeletePost(id: string) {
    setBusy(true);
    const res = await deleteWebsitePostAction(id);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Notícia removida.");
    router.refresh();
  }

  async function handleCreateGallery(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await createWebsiteGalleryAction({
      title: galTitle,
      description: galDesc || null,
      is_published: true,
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Galeria criada.");
    setGalOpen(false);
    setGalTitle("");
    setGalDesc("");
    router.refresh();
  }

  async function handleAddMedia(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await addWebsiteMediaAction({
      gallery_id: mediaGalleryId || null,
      title: mediaTitle,
      public_url: mediaUrl,
      media_type: "image",
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Foto adicionada à galeria.");
    setMediaOpen(false);
    setMediaTitle("");
    setMediaUrl("");
    router.refresh();
  }

  async function handleDeleteMedia(id: string) {
    setBusy(true);
    const res = await deleteWebsiteMediaAction(id);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Mídia removida.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {!overview.migrationReady && (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-amber-950">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">
                Migration 0011 (Website, CMS e Leads) ainda não aplicada no Supabase
              </p>
              <p className="mt-1 text-xs text-amber-900">
                Execute{" "}
                <code className="rounded bg-amber-100 px-1 py-0.5">
                  supabase/migrations/0011_website_cms_and_leads.sql
                </code>{" "}
                no SQL Editor do Supabase para ativar páginas, notícias, galeria e funil de leads.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* KPIs do Website & Leads */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total de Leads</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{overview.metrics.totalLeads}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Aulas Experimentais</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {overview.metrics.trialClassLeads}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Convertidos em Alunos</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-emerald-700">
              {overview.metrics.convertedLeads}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Taxa de Conversão</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {overview.metrics.conversionRatePercent}%
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Tabs defaultValue="leads" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="flex h-auto flex-wrap gap-1">
            <TabsTrigger value="leads">
              <Users className="mr-1.5 h-3.5 w-3.5" />
              Leads ({overview.leads.length})
            </TabsTrigger>
            <TabsTrigger value="trial-agenda">
              <CalendarDays className="mr-1.5 h-3.5 w-3.5" />
              Agenda de Experimentais ({todayTrials.length + upcomingTrials.length + awaitingScheduleTrials.length})
            </TabsTrigger>
            <TabsTrigger value="pages">
              <Globe className="mr-1.5 h-3.5 w-3.5" />
              Páginas &amp; SEO
            </TabsTrigger>
            <TabsTrigger value="posts">
              <Newspaper className="mr-1.5 h-3.5 w-3.5" />
              Notícias ({overview.posts.length})
            </TabsTrigger>
            <TabsTrigger value="gallery">
              <ImageIcon className="mr-1.5 h-3.5 w-3.5" />
              Galeria ({overview.media.length})
            </TabsTrigger>
          </TabsList>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/site" target="_blank">
                <ExternalLink className="h-3.5 w-3.5" />
                Abrir Site Público
              </Link>
            </Button>
          </div>
        </div>

        {/* ABA 1: LEADS */}
        <TabsContent value="leads" className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={leadFilter === "" ? "default" : "outline"}
              onClick={() => setLeadFilter("")}
            >
              Todos ({overview.leads.length})
            </Button>
            {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map((st) => (
              <Button
                key={st}
                size="sm"
                variant={leadFilter === st ? "default" : "outline"}
                onClick={() => setLeadFilter(st)}
              >
                {LEAD_STATUS_LABELS[st]}
              </Button>
            ))}
          </div>

          <Card>
            <CardContent className="p-0">
              {filteredLeads.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  Nenhum lead encontrado neste filtro. Os formulários públicos em{" "}
                  <code>/site/aula-experimental</code> e <code>/site/pre-matricula</code> alimentam
                  esta fila automaticamente.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Interessado / Responsável</TableHead>
                      <TableHead>Origem / Modalidade</TableHead>
                      <TableHead>Contato</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredLeads.map((lead) => (
                      <TableRow key={lead.id}>
                        <TableCell className="text-xs">
                          <p className="font-semibold">
                            {lead.student_name}
                            {lead.student_age ? ` (${lead.student_age} anos)` : ""}
                          </p>
                          {lead.guardian_name && (
                            <p className="text-muted-foreground">Resp.: {lead.guardian_name}</p>
                          )}
                          <p className="text-[10px] text-muted-foreground">
                            {formatDateTimeBR(lead.created_at)}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge variant="outline">{LEAD_SOURCE_LABELS[lead.source]}</Badge>
                          <p className="mt-1 text-muted-foreground">
                            {lead.modality_name ?? "Sem modalidade"}
                            {lead.preferred_schedule ? ` · ${lead.preferred_schedule}` : ""}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs">
                          <p>{lead.whatsapp || lead.phone || "—"}</p>
                          {lead.email && <p className="text-muted-foreground">{lead.email}</p>}
                        </TableCell>
                        <TableCell>
                          <Badge variant={leadBadgeVariant(lead.status)}>
                            {LEAD_STATUS_LABELS[lead.status]}
                          </Badge>
                          {lead.converted_student_id && (
                            <div className="mt-1">
                              <Link
                                href={`/admin/alunos/${lead.converted_student_id}`}
                                className="text-[11px] font-medium text-primary hover:underline"
                              >
                                Ver ficha do aluno →
                              </Link>
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            {(lead.whatsapp || lead.phone) && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                                onClick={() => openLeadDialog(lead)}
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                WhatsApp
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openLeadDialog(lead)}
                            >
                              Atender
                            </Button>
                            {canConvertLeads && lead.status !== "converted" && (
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() => handleConvertLead(lead)}
                              >
                                <UserPlus className="h-3.5 w-3.5" />
                                Converter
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
        </TabsContent>

        {/* ABA 1B: AGENDA DE AULAS EXPERIMENTAIS */}
        <TabsContent value="trial-agenda" className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-blue-200 bg-blue-50/40">
              <CardHeader className="pb-2">
                <CardDescription>Agendadas para Hoje</CardDescription>
                <CardTitle className="text-2xl text-blue-800 tabular-nums">
                  {todayTrials.length}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Próximos Dias</CardDescription>
                <CardTitle className="text-2xl tabular-nums">{upcomingTrials.length}</CardTitle>
              </CardHeader>
            </Card>
            <Card className="border-amber-200 bg-amber-50/40">
              <CardHeader className="pb-2">
                <CardDescription>Aguardando Data/Horário</CardDescription>
                <CardTitle className="text-2xl text-amber-800 tabular-nums">
                  {awaitingScheduleTrials.length}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Realizadas / Passadas</CardDescription>
                <CardTitle className="text-2xl text-emerald-700 tabular-nums">
                  {pastOrCompletedTrials.length}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          {/* HOJE */}
          <Card className="border-blue-200">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base text-[#0b2454]">
                <CalendarDays className="h-4 w-4 text-blue-700" />
                Aulas Experimentais de Hoje ({todayTrials.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Visitantes confirmados para hoje na escola.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {todayTrials.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  Nenhuma aula experimental agendada para hoje.
                </p>
              ) : (
                todayTrials.map((lead) => (
                  <div
                    key={lead.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-100 bg-blue-50/30 p-3"
                  >
                    <div className="space-y-0.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="default" className="gap-1 text-[10px]">
                          <Clock className="h-3 w-3" />
                          {formatDateTimeBR(lead.trial_scheduled_at!)}
                        </Badge>
                        <span className="font-semibold text-[#0b2454]">
                          {lead.student_name}
                          {lead.student_age ? ` (${lead.student_age} anos)` : ""}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {lead.modality_name ?? "Modalidade a definir"}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground">
                        {lead.guardian_name ? `Resp.: ${lead.guardian_name} · ` : ""}
                        {lead.whatsapp || lead.phone || "Sem telefone"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(lead.whatsapp || lead.phone) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          onClick={() => openLeadDialog(lead)}
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          WhatsApp
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => handleMarkTrialCompleted(lead)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Realizada
                      </Button>
                      {canConvertLeads && (
                        <Button size="sm" disabled={busy} onClick={() => handleConvertLead(lead)}>
                          <UserPlus className="h-3.5 w-3.5" />
                          Converter
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* PRÓXIMOS DIAS */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base text-[#0b2454]">
                Próximas Aulas Agendadas ({upcomingTrials.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Agendamentos futuros em ordem cronológica.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {upcomingTrials.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  Nenhuma aula experimental agendada para os próximos dias.
                </p>
              ) : (
                upcomingTrials.map((lead) => (
                  <div
                    key={lead.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div className="space-y-0.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="gap-1 border-blue-200 text-blue-800">
                          <Clock className="h-3 w-3" />
                          {formatDateTimeBR(lead.trial_scheduled_at!)}
                        </Badge>
                        <span className="font-semibold text-[#0b2454]">
                          {lead.student_name}
                          {lead.student_age ? ` (${lead.student_age} anos)` : ""}
                        </span>
                        <Badge variant="secondary" className="text-[10px]">
                          {lead.modality_name ?? "Modalidade a definir"}
                        </Badge>
                        <Badge variant={leadBadgeVariant(lead.status)} className="text-[10px]">
                          {LEAD_STATUS_LABELS[lead.status]}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground">
                        {lead.guardian_name ? `Resp.: ${lead.guardian_name} · ` : ""}
                        {lead.whatsapp || lead.phone || "Sem telefone"}
                        {lead.converted_student_id && (
                          <>
                            {" · "}
                            <Link
                              href={`/admin/alunos/${lead.converted_student_id}`}
                              className="font-medium text-primary hover:underline"
                            >
                              Ver ficha do aluno →
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(lead.whatsapp || lead.phone) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          onClick={() => openLeadDialog(lead)}
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          WhatsApp
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => openLeadDialog(lead)}>
                        Reagendar
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* AGUARDANDO AGENDAMENTO */}
          <Card className="border-amber-200/80">
            <CardHeader className="pb-3">
              <CardTitle className="text-base text-[#0b2454]">
                Solicitações Aguardando Agendamento ({awaitingScheduleTrials.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Interessados que pediram aula experimental pelo site e ainda precisam definir data e
                horário.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {awaitingScheduleTrials.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  Todas as solicitações de aula experimental já foram agendadas!
                </p>
              ) : (
                awaitingScheduleTrials.map((lead) => (
                  <div
                    key={lead.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-100 bg-amber-50/30 p-3"
                  >
                    <div className="space-y-0.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#0b2454]">
                          {lead.student_name}
                          {lead.student_age ? ` (${lead.student_age} anos)` : ""}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {lead.modality_name ?? "Sem modalidade"}
                        </Badge>
                        {lead.preferred_schedule && (
                          <Badge variant="warning" className="text-[10px]">
                            Preferência: {lead.preferred_schedule}
                          </Badge>
                        )}
                      </div>
                      <p className="text-muted-foreground">
                        {lead.guardian_name ? `Resp.: ${lead.guardian_name} · ` : ""}
                        {lead.whatsapp || lead.phone || "Sem telefone"} · Recebido em{" "}
                        {formatDateTimeBR(lead.created_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(lead.whatsapp || lead.phone) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          onClick={() => openLeadDialog(lead)}
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          WhatsApp
                        </Button>
                      )}
                      <Button size="sm" onClick={() => openLeadDialog(lead)}>
                        <CalendarDays className="h-3.5 w-3.5" />
                        Definir data/hora
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* REALIZADAS / PASSADAS */}
          {pastOrCompletedTrials.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base text-[#0b2454]">
                  Aulas Experimentais Realizadas / Passadas ({pastOrCompletedTrials.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {pastOrCompletedTrials.map((lead) => (
                  <div
                    key={lead.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs"
                  >
                    <div>
                      <span className="font-semibold">{lead.student_name}</span>
                      <span className="ml-2 text-muted-foreground">
                        {lead.modality_name ?? ""}
                        {lead.trial_scheduled_at
                          ? ` · ${formatDateTimeBR(lead.trial_scheduled_at)}`
                          : ""}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={leadBadgeVariant(lead.status)}>
                        {LEAD_STATUS_LABELS[lead.status]}
                      </Badge>
                      {canConvertLeads && lead.status !== "converted" && (
                        <Button size="sm" disabled={busy} onClick={() => handleConvertLead(lead)}>
                          <UserPlus className="h-3.5 w-3.5" />
                          Converter em Aluno
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ABA 2: PÁGINAS & SEO */}
        <TabsContent value="pages" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            {overview.pages.map((page) => (
              <Card key={page.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline" className="font-mono">
                      /{page.slug}
                    </Badge>
                    <Badge variant={page.is_published ? "success" : "secondary"}>
                      {page.is_published ? "Publicada" : "Oculta"}
                    </Badge>
                  </div>
                  <CardTitle className="mt-2 text-base">{page.title}</CardTitle>
                  <CardDescription className="line-clamp-2 text-xs">
                    {page.subtitle || "Sem subtítulo"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <p className="text-muted-foreground">
                    SEO: {page.seo_title || "Padrão da escola"}
                  </p>
                  {canManageWebsite && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full"
                      onClick={() => openPageEditor(page)}
                    >
                      <FileEdit className="h-3.5 w-3.5" />
                      Editar Textos, Banner &amp; SEO
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Módulos Sincronizados Automaticamente com o Website
              </CardTitle>
              <CardDescription>
                Alterações feitas nas seções abaixo refletem imediatamente nas páginas públicas.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/turmas">Gerenciar Modalidades e Turmas</Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/professores">Gerenciar Professores</Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/espetaculos">Publicar Espetáculos</Link>
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ABA 3: NOTÍCIAS */}
        <TabsContent value="posts" className="space-y-4">
          {canManageWebsite && overview.migrationReady && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => openPostModal()}>
                <Plus className="h-4 w-4" />
                Nova Notícia
              </Button>
            </div>
          )}
          <Card>
            <CardContent className="p-0">
              {overview.posts.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  Nenhuma notícia cadastrada.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Título / Categoria</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Atualizado</TableHead>
                      {canManageWebsite && <TableHead className="text-right">Ações</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.posts.map((post) => (
                      <TableRow key={post.id}>
                        <TableCell className="text-xs">
                          <p className="font-semibold">{post.title}</p>
                          <p className="text-muted-foreground">
                            {post.category} · /{post.slug}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge variant={post.status === "published" ? "success" : "secondary"}>
                            {POST_STATUS_LABELS[post.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTimeBR(post.updated_at)}
                        </TableCell>
                        {canManageWebsite && (
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openPostModal(post)}
                              >
                                Editar
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => handleDeletePost(post.id)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </div>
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

        {/* ABA 4: GALERIA & MÍDIAS */}
        <TabsContent value="gallery" className="space-y-4">
          {canManageWebsite && overview.migrationReady && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setGalOpen(true)}>
                <Plus className="h-4 w-4" />
                Nova Galeria
              </Button>
              <Button size="sm" onClick={() => setMediaOpen(true)}>
                <ImageIcon className="h-4 w-4" />
                Adicionar Foto / Banner
              </Button>
            </div>
          )}

          <Card>
            <CardContent className="p-0">
              {overview.media.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  Nenhuma foto adicionada ainda. Crie uma galeria e adicione fotos para exibi-las em{" "}
                  <code>/site/galeria</code>.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Título</TableHead>
                      <TableHead>Galeria</TableHead>
                      <TableHead>URL</TableHead>
                      {canManageWebsite && <TableHead className="text-right">Ações</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.media.map((m) => {
                      const gal = overview.galleries.find((g) => g.id === m.gallery_id);
                      return (
                        <TableRow key={m.id}>
                          <TableCell className="text-xs font-medium">{m.title}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {gal?.title ?? "Geral"}
                          </TableCell>
                          <TableCell className="max-w-xs truncate font-mono text-[11px] text-muted-foreground">
                            {m.public_url}
                          </TableCell>
                          {canManageWebsite && (
                            <TableCell className="text-right">
                              <Button
                                size="icon"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => handleDeleteMedia(m.id)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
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
      </Tabs>

      {/* MODAL ATENDER LEAD + WHATSAPP */}
      <Dialog open={Boolean(activeLead)} onOpenChange={(o) => !o && setActiveLead(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Atendimento de Lead — {activeLead?.student_name}</DialogTitle>
            <DialogDescription>
              Envie uma mensagem via WhatsApp, atualize o estágio no funil, agende a aula
              experimental ou converta em aluno sem duplicidade.
            </DialogDescription>
          </DialogHeader>
          {activeLead && (
            <div className="space-y-5">
              <WhatsAppContactPanel
                key={activeLead.id}
                contactName={activeLead.guardian_name || activeLead.student_name}
                defaultPhone={activeLead.whatsapp || activeLead.phone}
                schoolName={schoolName}
                modalityName={activeLead.modality_name}
                leadId={activeLead.id}
                studentId={activeLead.converted_student_id}
                whatsappApiConfigured={whatsappApiConfigured}
                compact
              />

              <form onSubmit={handleUpdateLead} className="space-y-4 border-t pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="lead-st-select">Status</Label>
                    <select
                      id="lead-st-select"
                      className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                      value={leadStatus}
                      onChange={(e) => setLeadStatus(e.target.value as LeadStatus)}
                    >
                      {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map((k) => (
                        <option key={k} value={k}>
                          {LEAD_STATUS_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="lead-trial-dt">Data/hora aula experimental</Label>
                    <Input
                      id="lead-trial-dt"
                      type="datetime-local"
                      value={leadTrialAt}
                      onChange={(e) => setLeadTrialAt(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="lead-hist-note">Nota do atendimento</Label>
                  <Textarea
                    id="lead-hist-note"
                    rows={2}
                    value={leadNote}
                    onChange={(e) => setLeadNote(e.target.value)}
                    placeholder="Ex.: Confirmado via WhatsApp para quinta às 17h..."
                  />
                </div>

                {(overview.historyByLead[activeLead.id] ?? []).length > 0 && (
                  <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-md border bg-muted/20 p-2.5 text-xs">
                    <p className="font-semibold">Histórico</p>
                    {(overview.historyByLead[activeLead.id] ?? []).map((h) => (
                      <div key={h.id} className="border-t pt-1 text-muted-foreground">
                        <strong>{LEAD_STATUS_LABELS[h.new_status]}</strong> ·{" "}
                        {formatDateTimeBR(h.created_at)}
                        {h.note ? ` — ${h.note}` : ""}
                      </div>
                    ))}
                  </div>
                )}

                <DialogFooter className="gap-2">
                  {canConvertLeads && activeLead.status !== "converted" && (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => handleConvertLead(activeLead)}
                    >
                      <UserPlus className="h-4 w-4" />
                      Converter em Aluno
                    </Button>
                  )}
                  <Button type="submit" disabled={busy}>
                    Salvar Status
                  </Button>
                </DialogFooter>
              </form>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* MODAL EDITAR PÁGINA & SEO */}
      <Dialog open={Boolean(editPage)} onOpenChange={(o) => !o && setEditPage(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Editar Página /{editPage?.slug}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSavePage} className="space-y-3">
            <div className="space-y-1">
              <Label>Título Principal</Label>
              <Input value={pageTitle} onChange={(e) => setPageTitle(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <Label>Subtítulo</Label>
              <Input value={pageSubtitle} onChange={(e) => setPageSubtitle(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>URL do Banner / Capa (opcional)</Label>
              <Input
                value={pageBanner}
                onChange={(e) => setPageBanner(e.target.value)}
                placeholder="https://..."
              />
            </div>
            <div className="space-y-1">
              <Label>
                {editPage?.slug === "sobre"
                  ? "Texto Sobre a Escola"
                  : editPage?.slug === "contato"
                    ? "Endereço da Escola"
                    : "Selo de Destaque (Hero Badge)"}
              </Label>
              <Textarea
                rows={3}
                value={pageExtraText}
                onChange={(e) => setPageExtraText(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>SEO Title</Label>
                <Input value={pageSeoTitle} onChange={(e) => setPageSeoTitle(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>SEO Description</Label>
                <Input value={pageSeoDesc} onChange={(e) => setPageSeoDesc(e.target.value)} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={pagePublished}
                onCheckedChange={(v) => setPagePublished(Boolean(v))}
              />
              Página publicada no website
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditPage(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Salvar Alterações
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL NOTÍCIA */}
      <Dialog open={postModalOpen} onOpenChange={setPostModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingPostId ? "Editar Notícia" : "Nova Notícia"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSavePost} className="space-y-3">
            <div className="space-y-1">
              <Label>Título</Label>
              <Input value={postTitle} onChange={(e) => setPostTitle(e.target.value)} required />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Categoria</Label>
                <Input value={postCategory} onChange={(e) => setPostCategory(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Status</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={postStatus}
                  onChange={(e) => setPostStatus(e.target.value as WebsitePostStatus)}
                >
                  <option value="published">Publicado</option>
                  <option value="draft">Rascunho</option>
                  <option value="archived">Arquivado</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>URL da imagem de capa (opcional)</Label>
              <Input value={postCover} onChange={(e) => setPostCover(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Resumo</Label>
              <Input value={postExcerpt} onChange={(e) => setPostExcerpt(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Conteúdo completo</Label>
              <Textarea
                rows={5}
                value={postContent}
                onChange={(e) => setPostContent(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPostModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Salvar Notícia
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL NOVA GALERIA */}
      <Dialog open={galOpen} onOpenChange={setGalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nova Galeria de Fotos</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateGallery} className="space-y-3">
            <div className="space-y-1">
              <Label>Título da galeria</Label>
              <Input value={galTitle} onChange={(e) => setGalTitle(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <Label>Descrição</Label>
              <Textarea rows={2} value={galDesc} onChange={(e) => setGalDesc(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setGalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Criar Galeria
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL ADICIONAR FOTO */}
      <Dialog open={mediaOpen} onOpenChange={setMediaOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Adicionar Foto à Galeria</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddMedia} className="space-y-3">
            <div className="space-y-1">
              <Label>Galeria</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={mediaGalleryId}
                onChange={(e) => setMediaGalleryId(e.target.value)}
              >
                <option value="">Sem galeria específica</option>
                {overview.galleries.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Título / Legenda</Label>
              <Input value={mediaTitle} onChange={(e) => setMediaTitle(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <Label>URL pública da imagem (https://...)</Label>
              <Input
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setMediaOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Adicionar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
