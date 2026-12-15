"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  Loader2,
  Mail,
  Megaphone,
  MessageCircle,
  Play,
  Send,
  Settings2,
  Wifi,
} from "lucide-react";
import { toast } from "sonner";
import {
  checkWhatsAppConnectionAction,
  runBillingCommunicationRuleAction,
  sendSchoolAnnouncementAction,
  sendTestWhatsAppAction,
  updateNotificationTemplateAction,
} from "@/actions/communications.actions";
import { formatDateTimeBR } from "@/lib/formatters";
import type { CommunicationsOverview } from "@/lib/queries/communications";
import {
  NOTIFICATION_CHANNEL_LABELS,
  NOTIFICATION_STATUS_LABELS,
  NOTIFICATION_TRIGGER_LABELS,
  type NotificationDeliveryStatus,
  type NotificationTemplate,
} from "@/types/communications";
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

function statusVariant(
  status: NotificationDeliveryStatus
): "success" | "warning" | "destructive" | "secondary" {
  switch (status) {
    case "sent":
      return "success";
    case "queued":
      return "warning";
    case "failed":
      return "destructive";
    default:
      return "secondary";
  }
}

function formatOffsetLabel(offset: number | null) {
  if (offset === null) return "Evento imediato";
  if (offset === 0) return "No vencimento (D0)";
  if (offset < 0) return `${Math.abs(offset)} dia(s) antes (D${offset})`;
  return `${offset} dia(s) após (D+${offset})`;
}

export function CommunicationsManager({
  overview,
  canManage,
}: {
  overview: CommunicationsOverview;
  canManage: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Modal de edição de template da régua
  const [editTpl, setEditTpl] = useState<NotificationTemplate | null>(null);
  const [tplName, setTplName] = useState("");
  const [tplOffset, setTplOffset] = useState("");
  const [tplActive, setTplActive] = useState(true);
  const [tplSubject, setTplSubject] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [tplWaName, setTplWaName] = useState("");

  // Modal de envio de comunicado
  const [announceOpen, setAnnounceOpen] = useState(false);
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annGuardianId, setAnnGuardianId] = useState("");
  const [annSendEmail, setAnnSendEmail] = useState(true);
  const [annSendWa, setAnnSendWa] = useState(false);

  // Teste de conexão e disparo WhatsApp (Evolution API / Meta Cloud)
  const [checkingWa, setCheckingWa] = useState(false);
  const [waLiveState, setWaLiveState] = useState<string | null>(null);
  const [testWaOpen, setTestWaOpen] = useState(false);
  const [testWaPhone, setTestWaPhone] = useState("");
  const [testWaMessage, setTestWaMessage] = useState(
    "Olá! Esta é uma mensagem de teste da integração WhatsApp do Studio Gabriela Souza (BalletTicket)."
  );
  const [sendingTestWa, setSendingTestWa] = useState(false);

  async function handleCheckWhatsApp() {
    setCheckingWa(true);
    const res = await checkWhatsAppConnectionAction();
    setCheckingWa(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setWaLiveState(res.data.state);
    if (res.data.connected) {
      toast.success(
        `WhatsApp conectado! Instância "${res.data.instanceName ?? "Cloud API"}" (${res.data.state}).`
      );
    } else {
      toast.warning(res.data.error ?? `Instância desconectada (estado: ${res.data.state}).`);
    }
  }

  async function handleSendTestWhatsApp(e: React.FormEvent) {
    e.preventDefault();
    if (!testWaPhone.trim()) {
      toast.error("Informe o número de WhatsApp com DDD.");
      return;
    }
    setSendingTestWa(true);
    const res = await sendTestWhatsAppAction({
      phone: testWaPhone,
      message: testWaMessage,
    });
    setSendingTestWa(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Mensagem de teste enviada para ${res.data.recipient} via ${res.data.provider}!`);
    setTestWaOpen(false);
  }

  function openEditTemplate(tpl: NotificationTemplate) {
    setEditTpl(tpl);
    setTplName(tpl.name);
    setTplOffset(tpl.day_offset !== null ? String(tpl.day_offset) : "");
    setTplActive(tpl.is_active);
    setTplSubject(tpl.subject ?? "");
    setTplBody(tpl.body_template);
    setTplWaName(tpl.whatsapp_template_name ?? "");
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!editTpl) return;
    setBusy(true);
    const res = await updateNotificationTemplateAction({
      id: editTpl.id,
      name: tplName,
      day_offset: tplOffset.trim() !== "" ? Number(tplOffset) : null,
      is_active: tplActive,
      subject: tplSubject.trim() || null,
      body_template: tplBody,
      whatsapp_template_name: tplWaName.trim() || null,
    });
    setBusy(false);

    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Regra/template atualizado com sucesso.");
    setEditTpl(null);
    router.refresh();
  }

  async function handleRunRule() {
    setBusy(true);
    const res = await runBillingCommunicationRuleAction();
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const d = res.data;
    toast.success(
      `Régua executada (${d.referenceDate}): ${d.sentCount} enviada(s), ${d.skippedDuplicateCount} duplicada(s) evitada(s), ${d.skippedUnconfiguredCount} ignorada(s) por canal sem credencial.`
    );
    router.refresh();
  }

  async function handleSendAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await sendSchoolAnnouncementAction({
      title: annTitle,
      body: annBody,
      guardian_id: annGuardianId || null,
      send_email: annSendEmail,
      send_whatsapp: annSendWa,
    });
    setBusy(false);

    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(
      `Comunicado publicado no Portal! E-mails enviados: ${res.data.emailsSent} · WhatsApps: ${res.data.whatsappsSent}.`
    );
    setAnnounceOpen(false);
    setAnnTitle("");
    setAnnBody("");
    setAnnGuardianId("");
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
                Migration 0010 (Comunicação e Portal) ainda não aplicada no Supabase
              </p>
              <p className="mt-1 text-xs text-amber-900">
                Execute{" "}
                <code className="rounded bg-amber-100 px-1 py-0.5">
                  supabase/migrations/0010_communications_and_portal.sql
                </code>{" "}
                no SQL Editor do Supabase para habilitar a régua padrão, comunicados e logs.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Status dos Canais */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <Mail className="h-4 w-4 text-primary" />
                E-mail (Resend / SMTP)
              </CardTitle>
              <Badge variant={overview.runtimeStatus.emailConfigured ? "success" : "warning"}>
                {overview.runtimeStatus.emailConfigured
                  ? `Ativo (${overview.runtimeStatus.emailProvider?.toUpperCase()})`
                  : "Não configurado"}
              </Badge>
            </div>
            <CardDescription>
              Confirmações de matrícula, cobranças, lembretes, recibos PDF e comunicados.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageCircle className="h-4 w-4 text-emerald-600" />
                {overview.runtimeStatus.whatsappProvider === "evolution_api"
                  ? "WhatsApp (Evolution API)"
                  : "WhatsApp Business API"}
              </CardTitle>
              <Badge variant={overview.runtimeStatus.whatsappConfigured ? "success" : "warning"}>
                {overview.runtimeStatus.whatsappConfigured
                  ? overview.runtimeStatus.whatsappProvider === "evolution_api"
                    ? `Ativo (Evolution API${waLiveState ? ` · ${waLiveState}` : ""})`
                    : "Ativo (Meta Cloud API)"
                  : "Pendente"}
              </Badge>
            </div>
            <CardDescription>
              {overview.runtimeStatus.whatsappConfigured
                ? overview.runtimeStatus.whatsappProvider === "evolution_api"
                  ? `Conectado à instância "${overview.runtimeStatus.whatsappInstanceName}" no servidor Evolution API.`
                  : "Integrado via Meta Cloud API oficial."
                : `Configure ${overview.runtimeStatus.whatsappMissingEnvVars.join(", ")} no servidor.`}
            </CardDescription>
            {canManage && overview.runtimeStatus.whatsappConfigured && (
              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={checkingWa}
                  onClick={() => void handleCheckWhatsApp()}
                  className="h-7 text-xs"
                >
                  {checkingWa ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wifi className="h-3.5 w-3.5" />
                  )}
                  Verificar Conexão
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setTestWaOpen(true)}
                  className="h-7 text-xs"
                >
                  <Send className="h-3.5 w-3.5" />
                  Enviar Teste
                </Button>
              </div>
            )}
          </CardHeader>
        </Card>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Regras Ativas na Régua</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {overview.summary.activeTemplatesCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Notificações Enviadas</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-emerald-700">
              {overview.summary.sentCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Comunicados no Portal</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {overview.summary.announcementsCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Ignoradas / Falhas</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {overview.summary.skippedCount} / {overview.summary.failedCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Tabs defaultValue="rule" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="rule">
              <Settings2 className="mr-1.5 h-3.5 w-3.5" />
              Régua &amp; Templates ({overview.templates.length})
            </TabsTrigger>
            <TabsTrigger value="notifications">
              <Bell className="mr-1.5 h-3.5 w-3.5" />
              Notificações ({overview.notifications.length})
            </TabsTrigger>
            <TabsTrigger value="logs">
              Histórico de Envios ({overview.logs.length})
            </TabsTrigger>
          </TabsList>

          {canManage && overview.migrationReady && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={handleRunRule} disabled={busy}>
                <Play className="h-3.5 w-3.5" />
                Executar Régua Hoje
              </Button>
              <Button size="sm" onClick={() => setAnnounceOpen(true)}>
                <Megaphone className="h-4 w-4" />
                Publicar Comunicado
              </Button>
            </div>
          )}
        </div>

        {/* ABA 1: RÉGUA & TEMPLATES */}
        <TabsContent value="rule">
          <Card>
            <CardContent className="p-0">
              {overview.templates.length === 0 ? (
                <p className="py-14 text-center text-sm text-muted-foreground">
                  Nenhum template carregado. Aplique a migration 0010 para carregar a régua padrão.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Regra / Template</TableHead>
                      <TableHead>Canal</TableHead>
                      <TableHead>Momento</TableHead>
                      <TableHead>Status</TableHead>
                      {canManage && <TableHead className="text-right">Ações</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.templates.map((tpl) => (
                      <TableRow key={tpl.id}>
                        <TableCell className="text-xs">
                          <p className="font-semibold">{tpl.name}</p>
                          <p className="text-muted-foreground line-clamp-1">{tpl.body_template}</p>
                          {tpl.whatsapp_template_name && (
                            <p className="font-mono text-[10px] text-emerald-700">
                              Meta template: {tpl.whatsapp_template_name}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {NOTIFICATION_CHANNEL_LABELS[tpl.channel]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          {formatOffsetLabel(tpl.day_offset)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={tpl.is_active ? "success" : "secondary"}>
                            {tpl.is_active ? "Ativa" : "Pausada"}
                          </Badge>
                        </TableCell>
                        {canManage && (
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openEditTemplate(tpl)}
                            >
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

        {/* ABA 2: NOTIFICAÇÕES & COMUNICADOS */}
        <TabsContent value="notifications">
          <Card>
            <CardContent className="p-0">
              {overview.notifications.length === 0 ? (
                <p className="py-14 text-center text-sm text-muted-foreground">
                  Nenhuma notificação ou comunicado registrado ainda.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Título / Mensagem</TableHead>
                      <TableHead>Destinatário</TableHead>
                      <TableHead>Canal / Gatilho</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.notifications.map((n) => (
                      <TableRow key={n.id}>
                        <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                          {formatDateTimeBR(n.created_at)}
                        </TableCell>
                        <TableCell className="text-xs max-w-md">
                          <p className="font-semibold">{n.title}</p>
                          <p className="text-muted-foreground line-clamp-2">{n.body}</p>
                        </TableCell>
                        <TableCell className="text-xs">
                          {n.guardian_name ?? "Todos os responsáveis (Geral)"}
                          {n.student_name && (
                            <p className="text-muted-foreground">Aluno: {n.student_name}</p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge variant="outline">{NOTIFICATION_CHANNEL_LABELS[n.channel]}</Badge>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {NOTIFICATION_TRIGGER_LABELS[n.trigger_kind]}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusVariant(n.status)}>
                            {NOTIFICATION_STATUS_LABELS[n.status]}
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

        {/* ABA 3: LOGS DE ENVIO */}
        <TabsContent value="logs">
          <Card>
            <CardContent className="p-0">
              {overview.logs.length === 0 ? (
                <p className="py-14 text-center text-sm text-muted-foreground">
                  Nenhum registro técnico de envio ainda.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Canal / Provedor</TableHead>
                      <TableHead>Destinatário</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Detalhes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.logs.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                          {formatDateTimeBR(log.created_at)}
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="font-medium">
                            {NOTIFICATION_CHANNEL_LABELS[log.channel]}
                          </span>
                          <p className="font-mono text-[10px] text-muted-foreground">
                            {log.provider ?? "—"}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs font-mono">{log.recipient}</TableCell>
                        <TableCell>
                          <Badge variant={statusVariant(log.status)}>
                            {NOTIFICATION_STATUS_LABELS[log.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                          {log.error_message ?? log.provider_message_id ?? "Entregue"}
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

      {/* MODAL: EDITAR TEMPLATE DA RÉGUA */}
      <Dialog open={Boolean(editTpl)} onOpenChange={(open) => !open && setEditTpl(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Editar Regra da Régua de Comunicação</DialogTitle>
            <DialogDescription>
              Variáveis disponíveis:{" "}
              <code>
                {"{{guardian_name}}, {{student_name}}, {{charge_number}}, {{amount}}, {{due_date}}, {{school_name}}, {{receipt_number}}"}
              </code>
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveTemplate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="tpl-name">Nome da regra</Label>
              <Input
                id="tpl-name"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="tpl-offset">Intervalo em dias (ex.: -5, 0, 3, 7, 15)</Label>
                <Input
                  id="tpl-offset"
                  type="number"
                  value={tplOffset}
                  onChange={(e) => setTplOffset(e.target.value)}
                  placeholder="Vazio para evento imediato"
                />
              </div>
              {editTpl?.channel === "whatsapp" && (
                <div className="space-y-1.5">
                  <Label htmlFor="tpl-wa">Template aprovado na Meta</Label>
                  <Input
                    id="tpl-wa"
                    value={tplWaName}
                    onChange={(e) => setTplWaName(e.target.value)}
                    placeholder="ex.: cobranca_lembrete_5_dias"
                  />
                </div>
              )}
            </div>

            {editTpl?.channel === "email" && (
              <div className="space-y-1.5">
                <Label htmlFor="tpl-subj">Assunto do e-mail</Label>
                <Input
                  id="tpl-subj"
                  value={tplSubject}
                  onChange={(e) => setTplSubject(e.target.value)}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="tpl-body">Mensagem</Label>
              <Textarea
                id="tpl-body"
                rows={4}
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                required
              />
            </div>

            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={tplActive} onCheckedChange={(v) => setTplActive(Boolean(v))} />
              Regra ativa na régua automática
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditTpl(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Salvar Regra
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: PUBLICAR COMUNICADO */}
      <Dialog open={announceOpen} onOpenChange={setAnnounceOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Publicar Comunicado aos Responsáveis</DialogTitle>
            <DialogDescription>
              O comunicado fica imediatamente visível no Portal dos Responsáveis e pode ser
              enviado por E-mail e WhatsApp oficial respeitando as preferências LGPD.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSendAnnouncement} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ann-target">Destinatário</Label>
              <select
                id="ann-target"
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={annGuardianId}
                onChange={(e) => setAnnGuardianId(e.target.value)}
              >
                <option value="">Todos os responsáveis da escola (Comunicado Geral)</option>
                {overview.guardians.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ann-title">Título</Label>
              <Input
                id="ann-title"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Ex.: Cronograma de ensaios gerais do Espetáculo"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ann-body">Mensagem</Label>
              <Textarea
                id="ann-body"
                rows={4}
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Escreva o aviso completo para os pais e responsáveis..."
                required
              />
            </div>
            <div className="space-y-2 rounded-md border p-3">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={annSendEmail}
                  onCheckedChange={(v) => setAnnSendEmail(Boolean(v))}
                />
                Disparar cópia por E-mail
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={annSendWa}
                  onCheckedChange={(v) => setAnnSendWa(Boolean(v))}
                />
                Disparar cópia via WhatsApp
              </label>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAnnounceOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Publicar Comunicado
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Teste rápido de envio WhatsApp */}
      <Dialog open={testWaOpen} onOpenChange={setTestWaOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageCircle className="h-5 w-5 text-emerald-600" />
              Enviar Mensagem de Teste (WhatsApp)
            </DialogTitle>
            <DialogDescription>
              Valide o envio real pela instância{" "}
              <strong>{overview.runtimeStatus.whatsappInstanceName ?? "WhatsApp API"}</strong>.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSendTestWhatsApp} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="test-wa-phone">WhatsApp de destino (com DDD) *</Label>
              <Input
                id="test-wa-phone"
                placeholder="(21) 99999-9999"
                value={testWaPhone}
                onChange={(e) => setTestWaPhone(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="test-wa-msg">Mensagem</Label>
              <Textarea
                id="test-wa-msg"
                rows={3}
                value={testWaMessage}
                onChange={(e) => setTestWaMessage(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTestWaOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={sendingTestWa}
                className="bg-emerald-600 text-white hover:bg-emerald-700"
              >
                {sendingTestWa ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Enviar agora
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
