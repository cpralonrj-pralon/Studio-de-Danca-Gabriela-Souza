"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  KeyRound,
  QrCode,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Webhook,
} from "lucide-react";
import { toast } from "sonner";
import {
  createOnlineChargeAction,
  reconcileAllPendingTransactionsAction,
  reconcileOnlineTransactionAction,
  refundOnlineTransactionAction,
  reprocessWebhookEventAction,
  savePaymentProviderConfigAction,
} from "@/actions/online-payments.actions";
import { PAYMENT_PROVIDER_CATALOG } from "@/lib/payments/catalog";
import { formatCents, formatDateBR, formatDateTimeBR } from "@/lib/formatters";
import type { OnlinePaymentsOverview } from "@/lib/queries/online-payments";
import {
  ONLINE_PROVIDER_LABELS,
  ONLINE_TRANSACTION_STATUS_LABELS,
  WEBHOOK_STATUS_LABELS,
  type OnlinePaymentEnvironment,
  type OnlinePaymentMethod,
  type OnlinePaymentProvider,
  type OnlineTransactionStatus,
  type PaymentProviderConfig,
  type PaymentTransaction,
  type PaymentTransactionWithRelations,
} from "@/types/online-payments";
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

function txStatusVariant(
  status: OnlineTransactionStatus
): "success" | "warning" | "destructive" | "secondary" | "outline" {
  switch (status) {
    case "paid":
      return "success";
    case "pending":
    case "created":
    case "authorized":
      return "warning";
    case "failed":
    case "expired":
    case "cancelled":
      return "destructive";
    case "refunded":
    case "partially_refunded":
      return "secondary";
    default:
      return "outline";
  }
}

function methodLabel(method: OnlinePaymentMethod) {
  if (method === "pix") return "PIX";
  if (method === "credit_card") return "Cartão de Crédito";
  return "Cartão de Débito";
}

export function OnlinePaymentsManager({
  overview,
  appUrl,
  canManage,
  initialChargeId,
}: {
  overview: OnlinePaymentsOverview;
  appUrl: string;
  canManage: boolean;
  initialChargeId?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Modal de configuração de provedor
  const [configModalProvider, setConfigModalProvider] = useState<OnlinePaymentProvider | null>(null);
  const [cfgEnv, setCfgEnv] = useState<OnlinePaymentEnvironment>("sandbox");
  const [cfgActive, setCfgActive] = useState(true);
  const [cfgPix, setCfgPix] = useState(true);
  const [cfgCredit, setCfgCredit] = useState(true);
  const [cfgDebit, setCfgDebit] = useState(false);
  const [cfgPixExp, setCfgPixExp] = useState("1440");
  const [cfgMaxInst, setCfgMaxInst] = useState("3");
  const [cfgNotes, setCfgNotes] = useState("");

  // Modal de nova cobrança online
  const hasInitialCharge = Boolean(
    initialChargeId && overview.openCharges.some((c) => c.id === initialChargeId)
  );
  const [createOpen, setCreateOpen] = useState(hasInitialCharge);
  const [selectedChargeId, setSelectedChargeId] = useState(
    hasInitialCharge ? (initialChargeId ?? "") : (overview.openCharges[0]?.id ?? "")
  );
  const [selectedMethod, setSelectedMethod] = useState<OnlinePaymentMethod>("pix");
  const [installments, setInstallments] = useState("1");
  const [createErrorBanner, setCreateErrorBanner] = useState<{
    message: string;
    missingEnvVars?: string[];
  } | null>(null);

  // Modal de visualização de PIX / Link gerado
  const [inspectTx, setInspectTx] = useState<PaymentTransaction | null>(null);

  // Modal de estorno online
  const [refundTarget, setRefundTarget] = useState<PaymentTransactionWithRelations | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refundAmountReais, setRefundAmountReais] = useState("");

  const activeConfig = overview.configs.find((c) => c.is_active) ?? null;

  function openConfigModal(provider: OnlinePaymentProvider) {
    const existing: PaymentProviderConfig | undefined = overview.configs.find(
      (c) => c.provider === provider
    );
    const catalog = PAYMENT_PROVIDER_CATALOG.find((c) => c.provider === provider);
    setConfigModalProvider(provider);
    setCfgEnv(existing?.environment ?? "sandbox");
    setCfgActive(existing?.is_active ?? !activeConfig);
    setCfgPix(existing?.pix_enabled ?? Boolean(catalog?.supportsPixQrCode));
    setCfgCredit(existing?.credit_card_enabled ?? Boolean(catalog?.supportsCreditCard));
    setCfgDebit(existing?.debit_card_enabled ?? Boolean(catalog?.supportsDebitCard));
    setCfgPixExp(String(existing?.pix_expiration_minutes ?? 1440));
    setCfgMaxInst(String(existing?.max_installments ?? 3));
    setCfgNotes(existing?.notes ?? "");
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!configModalProvider) return;
    setBusy(true);
    const res = await savePaymentProviderConfigAction({
      provider: configModalProvider,
      environment: cfgEnv,
      is_active: cfgActive,
      pix_enabled: cfgPix,
      credit_card_enabled: cfgCredit,
      debit_card_enabled: cfgDebit,
      pix_expiration_minutes: Number(cfgPixExp) || 1440,
      max_installments: Number(cfgMaxInst) || 1,
      notes: cfgNotes || null,
    });
    setBusy(false);

    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    toast.success(`Configuração do provedor ${ONLINE_PROVIDER_LABELS[configModalProvider]} salva.`);
    setConfigModalProvider(null);
    router.refresh();
  }

  async function handleCreateOnlineCharge(e: React.FormEvent) {
    e.preventDefault();
    setCreateErrorBanner(null);
    if (!selectedChargeId) {
      toast.error("Selecione uma cobrança em aberto.");
      return;
    }
    setBusy(true);
    const res = await createOnlineChargeAction({
      charge_id: selectedChargeId,
      method: selectedMethod,
      installments: selectedMethod === "credit_card" ? Number(installments) || 1 : 1,
    });
    setBusy(false);

    if (!res.ok) {
      setCreateErrorBanner({
        message: res.error,
        missingEnvVars: res.missingEnvVars,
      });
      toast.error(res.error);
      return;
    }

    toast.success("Transação online gerada no provedor com sucesso.");
    setCreateOpen(false);
    setInspectTx(res.data);
    router.refresh();
  }

  async function handleReconcileSingle(txId: string) {
    setBusy(true);
    const res = await reconcileOnlineTransactionAction(txId);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(res.data.message);
    router.refresh();
  }

  async function handleReconcileAll() {
    setBusy(true);
    const res = await reconcileAllPendingTransactionsAction();
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(
      `Reconciliação finalizada: ${res.data.checked} verificada(s), ${res.data.confirmed} confirmada(s), ${res.data.updated} atualizada(s).`
    );
    if (res.data.errors.length > 0) {
      toast.warning(res.data.errors[0]);
    }
    router.refresh();
  }

  async function handleRefundOnline(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTarget) return;
    const amountCents = refundAmountReais.trim()
      ? Math.round(Number(refundAmountReais.replace(",", ".")) * 100)
      : undefined;

    setBusy(true);
    const res = await refundOnlineTransactionAction({
      transaction_id: refundTarget.id,
      reason: refundReason,
      amount_cents: amountCents,
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(
      res.data.refund_receipt_number
        ? `Estorno online concluído (${res.data.refund_receipt_number}).`
        : "Estorno online concluído."
    );
    setRefundTarget(null);
    setRefundReason("");
    setRefundAmountReais("");
    router.refresh();
  }

  async function handleReprocessWebhook(eventId: string) {
    setBusy(true);
    const res = await reprocessWebhookEventAction(eventId);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(res.data.note);
    router.refresh();
  }

  function copyToClipboard(text: string, label: string) {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copiado.`);
  }

  const normalizedBaseUrl = appUrl.replace(/\/$/, "");

  return (
    <div className="space-y-6">
      {!overview.migrationReady && (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-amber-950">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">
                Migration 0009 (Pagamentos Online e Webhooks) ainda não aplicada no Supabase
              </p>
              <p className="mt-1 text-xs text-amber-900">
                Execute o script{" "}
                <code className="rounded bg-amber-100 px-1 py-0.5">
                  supabase/migrations/0009_online_payments_webhooks.sql
                </code>{" "}
                no SQL Editor do Supabase para habilitar a persistência de provedores, transações e
                logs de webhooks.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Provedor Ativo</CardDescription>
            <CardTitle className="text-xl">
              {activeConfig ? ONLINE_PROVIDER_LABELS[activeConfig.provider] : "Não definido"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {activeConfig ? (
              <span>
                Ambiente:{" "}
                <strong className="uppercase text-foreground">{activeConfig.environment}</strong>
              </span>
            ) : (
              "Selecione e aprove um provedor na aba Provedores."
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Confirmado Online</CardDescription>
            <CardTitle className="text-xl tabular-nums text-emerald-700">
              {formatCents(overview.summary.paidVolumeCents)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview.summary.paidCount} transação(ões) confirmada(s) exclusivamente pelo servidor
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Aguardando Pagamento</CardDescription>
            <CardTitle className="text-xl tabular-nums">{overview.summary.pendingCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview.summary.failedOrExpiredCount} falha(s), expirada(s) ou cancelada(s)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Webhooks Auditados</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              {overview.summary.webhookProcessedCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview.summary.webhookDuplicateCount} duplicado(s) bloqueado(s) ·{" "}
            {overview.summary.webhookFailedCount} falha(s)
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue={activeConfig ? "transactions" : "providers"} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="transactions">
              <QrCode className="mr-1.5 h-3.5 w-3.5" />
              Transações ({overview.transactions.length})
            </TabsTrigger>
            <TabsTrigger value="providers">
              <Settings2 className="mr-1.5 h-3.5 w-3.5" />
              Provedores & Comparativo
            </TabsTrigger>
            <TabsTrigger value="webhooks">
              <Webhook className="mr-1.5 h-3.5 w-3.5" />
              Webhooks ({overview.webhookEvents.length})
            </TabsTrigger>
          </TabsList>

          {canManage && overview.migrationReady && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleReconcileAll}
                disabled={busy || overview.summary.pendingCount === 0}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Reconciliar Pendentes
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setCreateErrorBanner(null);
                  setCreateOpen(true);
                }}
                disabled={overview.openCharges.length === 0}
              >
                <CreditCard className="h-4 w-4" />
                Emitir Cobrança Online
              </Button>
            </div>
          )}
        </div>

        {/* ABA 1: TRANSAÇÕES ONLINE */}
        <TabsContent value="transactions" className="space-y-4">
          <Card>
            <CardContent className="p-0">
              {overview.transactions.length === 0 ? (
                <div className="py-14 text-center text-sm text-muted-foreground">
                  <p>Nenhuma transação online emitida ainda.</p>
                  <p className="mt-1 text-xs">
                    Escolha e configure um provedor (com variáveis de ambiente reais) na aba{" "}
                    <strong>Provedores &amp; Comparativo</strong> para emitir PIX ou links de cartão.
                  </p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cobrança / Aluno</TableHead>
                      <TableHead>Provedor / Método</TableHead>
                      <TableHead className="text-right">Valor</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Datas</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.transactions.map((tx) => (
                      <TableRow key={tx.id}>
                        <TableCell className="text-xs">
                          <p className="font-mono font-semibold">
                            {tx.charge?.charge_number ?? "—"}
                          </p>
                          <p className="text-muted-foreground">
                            {tx.charge?.student?.full_name ?? "Aluno"} ·{" "}
                            {tx.guardian?.full_name ?? "Responsável"}
                          </p>
                          {tx.external_id && (
                            <p className="font-mono text-[10px] text-muted-foreground">
                              ID ext: {tx.external_id}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          <p className="font-medium">{ONLINE_PROVIDER_LABELS[tx.provider]}</p>
                          <p className="text-muted-foreground">
                            {methodLabel(tx.method)}
                            {tx.method === "credit_card" && tx.installments > 1
                              ? ` (${tx.installments}x)`
                              : ""}{" "}
                            · <span className="uppercase">{tx.environment}</span>
                          </p>
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold tabular-nums">
                          {formatCents(tx.amount_cents)}
                          {tx.refunded_amount_cents > 0 && (
                            <div className="font-normal text-muted-foreground">
                              Estornado: {formatCents(tx.refunded_amount_cents)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={txStatusVariant(tx.status)}>
                            {ONLINE_TRANSACTION_STATUS_LABELS[tx.status]}
                          </Badge>
                          {tx.failure_reason && (
                            <p className="mt-1 max-w-[200px] truncate text-[10px] text-destructive">
                              {tx.failure_reason}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          <div>Criada: {formatDateTimeBR(tx.created_at)}</div>
                          {tx.confirmed_at && (
                            <div className="text-emerald-700">
                              Confirmada: {formatDateTimeBR(tx.confirmed_at)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            {(tx.pix_copy_paste || tx.checkout_url) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setInspectTx(tx)}
                              >
                                <QrCode className="h-3.5 w-3.5" />
                                Detalhes
                              </Button>
                            )}
                            {canManage &&
                              tx.external_id &&
                              ["created", "pending", "authorized"].includes(tx.status) && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  title="Consultar status no provedor (reconciliar)"
                                  onClick={() => handleReconcileSingle(tx.id)}
                                >
                                  <RefreshCw className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            {canManage &&
                              (tx.status === "paid" || tx.status === "partially_refunded") && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  title="Estornar no provedor"
                                  onClick={() => {
                                    setRefundTarget(tx);
                                    setRefundReason("");
                                    setRefundAmountReais(
                                      ((tx.amount_cents - tx.refunded_amount_cents) / 100).toFixed(2)
                                    );
                                  }}
                                >
                                  <RotateCcw className="h-3.5 w-3.5 text-destructive" />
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

        {/* ABA 2: COMPARATIVO & CONFIGURAÇÃO DE PROVEDORES */}
        <TabsContent value="providers" className="space-y-4">
          <Card className="border-primary/20 bg-primary/5">
            <CardContent className="flex items-start gap-3 p-4 text-xs text-foreground">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Segurança &amp; Independência de Provedor (Sem Simulação em Produção)
                </p>
                <p className="text-muted-foreground">
                  Nenhuma chave de API ou segredo de webhook é armazenado no banco de dados. Após a
                  diretoria aprovar o provedor, basta configurar as variáveis de ambiente no
                  servidor e cadastrar a URL de webhook abaixo no painel do provedor. Somente o
                  servidor confirma pagamentos online.
                </p>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {PAYMENT_PROVIDER_CATALOG.map((entry) => {
              const runtime = overview.runtimeStatuses.find((r) => r.provider === entry.provider);
              const cfg = overview.configs.find((c) => c.provider === entry.provider);
              const webhookUrl = `${normalizedBaseUrl}/api/webhooks/payments/${entry.provider}`;

              return (
                <Card
                  key={entry.provider}
                  className={cfg?.is_active ? "border-primary shadow-sm" : undefined}
                >
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <CardTitle className="flex items-center gap-2 text-base">
                          {entry.name}
                          {entry.recommendedForBrazilSchools && (
                            <Badge variant="secondary">Recomendado Escolas BR</Badge>
                          )}
                          {cfg?.is_active && <Badge variant="success">Ativo</Badge>}
                        </CardTitle>
                        <CardDescription className="mt-1">{entry.tagline}</CardDescription>
                      </div>
                      {canManage && overview.migrationReady && (
                        <Button
                          size="sm"
                          variant={cfg?.is_active ? "default" : "outline"}
                          onClick={() => openConfigModal(entry.provider)}
                        >
                          Configurar
                        </Button>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-3 text-xs">
                    {/* Capacidades */}
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant={entry.supportsPixQrCode ? "outline" : "secondary"}>
                        {entry.supportsPixQrCode ? "✓ PIX QR + Copia e Cola" : "✕ PIX nativo"}
                      </Badge>
                      <Badge variant={entry.supportsCreditCard ? "outline" : "secondary"}>
                        {entry.supportsCreditCard ? "✓ Crédito" : "✕ Crédito"}
                      </Badge>
                      <Badge variant={entry.supportsDebitCard ? "outline" : "secondary"}>
                        {entry.supportsDebitCard ? "✓ Débito" : "✕ Débito"}
                      </Badge>
                    </div>

                    {/* Status real das credenciais no servidor */}
                    <div className="rounded-md border bg-muted/30 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 font-medium">
                          <KeyRound className="h-3.5 w-3.5" />
                          Credenciais no servidor
                        </span>
                        <div className="flex gap-1.5">
                          <Badge
                            variant={runtime?.credentialsConfigured ? "success" : "warning"}
                          >
                            {runtime?.credentialsConfigured ? "API OK" : "API pendente"}
                          </Badge>
                          <Badge
                            variant={runtime?.webhookSecretConfigured ? "success" : "warning"}
                          >
                            {runtime?.webhookSecretConfigured
                              ? "Webhook OK"
                              : "Webhook pendente"}
                          </Badge>
                        </div>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Env vars:{" "}
                        <code className="rounded bg-muted px-1">
                          {entry.requiredEnvVars.apiKey}
                        </code>{" "}
                        e{" "}
                        <code className="rounded bg-muted px-1">
                          {entry.requiredEnvVars.webhookSecret}
                        </code>
                      </p>
                    </div>

                    {/* Custos e requisitos */}
                    <div className="space-y-1">
                      <p>
                        <strong className="text-foreground">Custos estimados:</strong>{" "}
                        <span className="text-muted-foreground">{entry.estimatedFeesSummary}</span>
                      </p>
                      <p>
                        <strong className="text-foreground">Assinatura de webhook:</strong>{" "}
                        <span className="text-muted-foreground">
                          {entry.webhookSignatureMethod}
                        </span>
                      </p>
                      <p>
                        <strong className="text-foreground">Limitações:</strong>{" "}
                        <span className="text-muted-foreground">
                          {entry.limitations.join(" • ")}
                        </span>
                      </p>
                    </div>

                    {/* Endpoint de Webhook */}
                    <div className="flex items-center gap-1.5 rounded border bg-background px-2.5 py-1.5">
                      <code className="flex-1 truncate text-[11px]">{webhookUrl}</code>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        title="Copiar URL do webhook"
                        onClick={() => copyToClipboard(webhookUrl, "URL de webhook")}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* ABA 3: LOGS DE WEBHOOKS */}
        <TabsContent value="webhooks" className="space-y-4">
          <Card>
            <CardContent className="p-0">
              {overview.webhookEvents.length === 0 ? (
                <div className="py-14 text-center text-sm text-muted-foreground">
                  Nenhum evento de webhook recebido até o momento.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Recebido em</TableHead>
                      <TableHead>Provedor / Evento</TableHead>
                      <TableHead>Event ID</TableHead>
                      <TableHead>Assinatura</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.webhookEvents.map((ev) => (
                      <TableRow key={ev.id}>
                        <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                          {formatDateTimeBR(ev.received_at)}
                        </TableCell>
                        <TableCell className="text-xs">
                          <p className="font-medium">{ONLINE_PROVIDER_LABELS[ev.provider]}</p>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            {ev.event_type}
                          </p>
                        </TableCell>
                        <TableCell className="font-mono text-[11px] max-w-[180px] truncate">
                          {ev.event_id}
                          {ev.attempts > 1 && (
                            <span className="ml-1 text-muted-foreground">({ev.attempts}x)</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={ev.signature_valid ? "success" : "destructive"}>
                            {ev.signature_valid ? "Válida" : "Inválida"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge
                            variant={
                              ev.processing_status === "processed"
                                ? "success"
                                : ev.processing_status === "ignored_duplicate"
                                  ? "secondary"
                                  : ev.processing_status === "failed"
                                    ? "destructive"
                                    : "warning"
                            }
                          >
                            {WEBHOOK_STATUS_LABELS[ev.processing_status]}
                          </Badge>
                          {ev.error_message && (
                            <p className="mt-1 max-w-[240px] truncate text-[10px] text-destructive">
                              {ev.error_message}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {canManage &&
                            ev.signature_valid &&
                            ev.processing_status === "failed" && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => handleReprocessWebhook(ev.id)}
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Reprocessar
                              </Button>
                            )}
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

      {/* MODAL: CONFIGURAR PROVEDOR */}
      <Dialog
        open={Boolean(configModalProvider)}
        onOpenChange={(open) => !open && setConfigModalProvider(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Configurar{" "}
              {configModalProvider ? ONLINE_PROVIDER_LABELS[configModalProvider] : "Provedor"}
            </DialogTitle>
            <DialogDescription>
              Defina ambiente e meios de pagamento habilitados. As chaves secretas devem estar
              apenas nas variáveis de ambiente do servidor.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveConfig} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cfg-env">Ambiente</Label>
                <select
                  id="cfg-env"
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={cfgEnv}
                  onChange={(e) => setCfgEnv(e.target.value as OnlinePaymentEnvironment)}
                >
                  <option value="sandbox">Sandbox (Homologação)</option>
                  <option value="production">Produção</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cfg-max-inst">Parcelamento máximo (cartão)</Label>
                <Input
                  id="cfg-max-inst"
                  type="number"
                  min={1}
                  max={12}
                  value={cfgMaxInst}
                  onChange={(e) => setCfgMaxInst(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cfg-pix-exp">Expiração do PIX (minutos)</Label>
              <Input
                id="cfg-pix-exp"
                type="number"
                min={15}
                max={43200}
                value={cfgPixExp}
                onChange={(e) => setCfgPixExp(e.target.value)}
              />
            </div>

            <div className="space-y-2 rounded-md border p-3">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={cfgActive} onCheckedChange={(v) => setCfgActive(Boolean(v))} />
                Definir como provedor ativo da escola
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={cfgPix} onCheckedChange={(v) => setCfgPix(Boolean(v))} />
                Habilitar PIX (QR Code + Copia e Cola)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={cfgCredit} onCheckedChange={(v) => setCfgCredit(Boolean(v))} />
                Habilitar Cartão de Crédito
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={cfgDebit} onCheckedChange={(v) => setCfgDebit(Boolean(v))} />
                Habilitar Cartão de Débito (quando suportado pelo provedor)
              </label>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cfg-notes">Observações contratuais / taxas negociadas</Label>
              <Textarea
                id="cfg-notes"
                rows={2}
                value={cfgNotes}
                onChange={(e) => setCfgNotes(e.target.value)}
                placeholder="Ex.: Conta PJ aprovada em DD/MM/AAAA..."
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfigModalProvider(null)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Salvar Configuração
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: EMITIR COBRANÇA ONLINE (PIX / CARTÃO) */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Emitir Cobrança Online (PIX / Cartão)</DialogTitle>
            <DialogDescription>
              Gera uma transação real no provedor ativo para o saldo em aberto da cobrança. A
              confirmação financeira só ocorre após webhook assinado ou reconciliação no servidor.
            </DialogDescription>
          </DialogHeader>

          {createErrorBanner && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-1">
              <p className="font-semibold">{createErrorBanner.message}</p>
              {createErrorBanner.missingEnvVars && createErrorBanner.missingEnvVars.length > 0 && (
                <p>
                  Configure no servidor (.env.local / Vercel):{" "}
                  <code>{createErrorBanner.missingEnvVars.join(", ")}</code>
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleCreateOnlineCharge} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="online-charge-select">Cobrança em aberto</Label>
              <select
                id="online-charge-select"
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={selectedChargeId}
                onChange={(e) => setSelectedChargeId(e.target.value)}
                required
              >
                <option value="">Selecione uma cobrança...</option>
                {overview.openCharges.map((c) => {
                  const remaining = c.final_amount_cents - c.paid_amount_cents;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.charge_number} — {c.student_name} — {formatCents(remaining)} (Venc.{" "}
                      {formatDateBR(c.due_date)})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="online-method">Forma de pagamento</Label>
                <select
                  id="online-method"
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={selectedMethod}
                  onChange={(e) => setSelectedMethod(e.target.value as OnlinePaymentMethod)}
                >
                  <option value="pix">PIX (QR Code + Copia e Cola)</option>
                  <option value="credit_card">Cartão de Crédito (Checkout seguro)</option>
                  <option value="debit_card">Cartão de Débito (quando suportado)</option>
                </select>
              </div>

              {selectedMethod === "credit_card" && (
                <div className="space-y-1.5">
                  <Label htmlFor="online-installments">Parcelas</Label>
                  <Input
                    id="online-installments"
                    type="number"
                    min={1}
                    max={activeConfig?.max_installments ?? 12}
                    value={installments}
                    onChange={(e) => setInstallments(e.target.value)}
                  />
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                Gerar no Provedor
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: DETALHES DO PIX / CHECKOUT */}
      <Dialog open={Boolean(inspectTx)} onOpenChange={(open) => !open && setInspectTx(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Dados para Pagamento Online
            </DialogTitle>
            <DialogDescription>
              {inspectTx
                ? `${ONLINE_PROVIDER_LABELS[inspectTx.provider]} · ${methodLabel(inspectTx.method)} · ${formatCents(inspectTx.amount_cents)}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {inspectTx && (
            <div className="space-y-4">
              {inspectTx.pix_qr_code_base64 && (
                <div className="flex justify-center rounded-lg border bg-white p-4">
                  <Image
                    src={`data:image/png;base64,${inspectTx.pix_qr_code_base64}`}
                    alt="QR Code PIX"
                    width={224}
                    height={224}
                    unoptimized
                  />
                </div>
              )}

              {inspectTx.pix_copy_paste && (
                <div className="space-y-1.5">
                  <Label>PIX Copia e Cola</Label>
                  <div className="flex gap-2">
                    <Input readOnly value={inspectTx.pix_copy_paste} className="font-mono text-xs" />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        copyToClipboard(inspectTx.pix_copy_paste ?? "", "PIX Copia e Cola")
                      }
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}

              {inspectTx.checkout_url && (
                <div className="space-y-1.5">
                  <Label>Link Seguro de Pagamento</Label>
                  <div className="flex gap-2">
                    <Input readOnly value={inspectTx.checkout_url} className="text-xs" />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => copyToClipboard(inspectTx.checkout_url ?? "", "Link")}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button asChild type="button" variant="secondary">
                      <a href={inspectTx.checkout_url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button onClick={() => setInspectTx(null)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL: ESTORNO ONLINE */}
      <Dialog
        open={Boolean(refundTarget)}
        onOpenChange={(open) => !open && setRefundTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Estornar Transação Online</DialogTitle>
            <DialogDescription>
              Solicita o estorno no provedor ({refundTarget ? ONLINE_PROVIDER_LABELS[refundTarget.provider] : ""})
              e gera o documento de estorno vinculado (EST-), preservando o recibo original.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRefundOnline} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="refund-val">Valor do estorno (R$)</Label>
              <Input
                id="refund-val"
                value={refundAmountReais}
                onChange={(e) => setRefundAmountReais(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="refund-reason">Motivo do estorno</Label>
              <Textarea
                id="refund-reason"
                rows={3}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Informe o motivo auditável do estorno..."
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRefundTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" variant="destructive" disabled={busy}>
                Confirmar Estorno Online
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
