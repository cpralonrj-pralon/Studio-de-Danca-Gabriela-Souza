"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Ban,
  CalendarPlus,
  CheckSquare,
  DollarSign,
  ExternalLink,
  History,
  Loader2,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";
import { sendChargeOutreachAction } from "@/actions/charge-outreach.actions";
import {
  cancelChargeAction,
  createManualChargeAction,
  generateMonthlyTuitionAction,
  refreshOverdueChargesAction,
  registerManualPaymentAction,
  updateBillingSettingsAction,
} from "@/actions/financial.actions";
import { buildEmpatheticChargeMessage } from "@/lib/notifications/empathetic-billing-message";
import { formatBrazilWhatsAppDisplay } from "@/lib/notifications/whatsapp-contact";
import {
  formatCents,
  formatDateBR,
  formatDateTimeBR,
  parseCurrencyInputToCents,
  toSaoPauloDateKey,
} from "@/lib/formatters";
import {
  BILLING_PAYMENT_METHOD_LABELS,
  CHARGE_STATUS_LABELS,
} from "@/lib/financial/engine";
import type {
  BillingGenerationRunRecord,
  BillingPaymentMethod,
  BillingSettingsRecord,
  ChargeListItem,
  ChargeStatus,
  ChargeTypeRecord,
} from "@/types/financial";
import type { GuardianRecord } from "@/types/school";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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

const METHODS: BillingPaymentMethod[] = [
  "pix",
  "cash",
  "debit_card",
  "credit_card",
  "bank_transfer",
  "other",
];

function statusVariant(status: ChargeStatus) {
  if (status === "paid") return "success" as const;
  if (status === "overdue" || status === "cancelled") return "destructive" as const;
  if (status === "partially_paid" || status === "pending" || status === "disputed") {
    return "warning" as const;
  }
  return "secondary" as const;
}

export function ChargesManager({
  charges,
  chargeTypes,
  generationRuns,
  settings,
  students,
  guardians,
  canManage,
  schoolName = "Escola de Dança",
  emailConfigured = false,
  whatsappApiConfigured = false,
}: {
  charges: ChargeListItem[];
  chargeTypes: ChargeTypeRecord[];
  generationRuns: BillingGenerationRunRecord[];
  settings: BillingSettingsRecord;
  students: Array<{ id: string; full_name: string }>;
  guardians: GuardianRecord[];
  canManage: boolean;
  schoolName?: string;
  emailConfigured?: boolean;
  whatsappApiConfigured?: boolean;
}) {
  const router = useRouter();
  const currentMonth = toSaoPauloDateKey(new Date()).slice(0, 7);

  // Filtros
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");

  // Selecao multipla para quitacao em lote (1 ou mais cobrancas do mesmo responsavel)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modais
  const [genOpen, setGenOpen] = useState(false);
  const [genMonth, setGenMonth] = useState(currentMonth);

  // Modal de envio humanizado da cobrança (E-mail ou WhatsApp)
  const [outreachTarget, setOutreachTarget] = useState<ChargeListItem | null>(null);
  const [outreachChannel, setOutreachChannel] = useState<"email" | "whatsapp">("whatsapp");
  const [outreachRecipient, setOutreachRecipient] = useState("");
  const [outreachSubject, setOutreachSubject] = useState("");
  const [outreachMessage, setOutreachMessage] = useState("");
  const [outreachFallbackMailto, setOutreachFallbackMailto] = useState<string | null>(null);
  const [sendingOutreach, setSendingOutreach] = useState(false);

  function openOutreachModal(charge: ChargeListItem, channel: "email" | "whatsapp") {
    const built = buildEmpatheticChargeMessage({
      chargeNumber: charge.charge_number,
      description: charge.description,
      studentName: charge.student_name,
      guardianName: charge.guardian_name,
      dueDate: charge.due_date,
      openAmountCents: charge.open_amount_cents,
      status: charge.status,
      schoolName,
    });
    const guardianObj = guardians.find((g) => g.id === charge.financial_guardian_id);
    setOutreachTarget(charge);
    setOutreachChannel(channel);
    setOutreachRecipient(
      channel === "email"
        ? (charge.guardian_email ?? guardianObj?.email ?? "")
        : (charge.guardian_whatsapp ?? guardianObj?.whatsapp ?? guardianObj?.phone ?? "")
    );
    setOutreachSubject(built.subject);
    setOutreachMessage(built.bodyText);
    setOutreachFallbackMailto(null);
  }

  async function handleSendOutreach(mode: "email" | "whatsapp_link" | "whatsapp_api") {
    if (!outreachTarget) return;
    setSendingOutreach(true);
    setOutreachFallbackMailto(null);
    const res = await sendChargeOutreachAction({
      chargeId: outreachTarget.id,
      channel: mode,
      recipient: outreachRecipient,
      subject: outreachSubject,
      message: outreachMessage,
    });
    setSendingOutreach(false);

    if (!res.ok) {
      toast.error(res.error);
      if (res.mailtoUrl) setOutreachFallbackMailto(res.mailtoUrl);
      return;
    }

    if (mode === "whatsapp_link" && res.data.whatsappUrl) {
      window.open(res.data.whatsappUrl, "_blank", "noopener,noreferrer");
      toast.success("WhatsApp aberto com a mensagem pronta e envio registrado!");
    } else if (mode === "whatsapp_api") {
      toast.success("Lembrete enviado pela API Oficial do WhatsApp!");
    } else {
      toast.success(`Cobrança enviada por e-mail para ${res.data.recipient}!`);
    }

    setOutreachTarget(null);
    router.refresh();
  }

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    student_id: students[0]?.id ?? "",
    financial_guardian_id: guardians[0]?.id ?? "",
    charge_type_id: chargeTypes[0]?.id ?? "",
    description: "",
    competence_month: currentMonth,
    installment_label: "",
    amountReais: "150,00",
    discountReais: "0,00",
    due_date: toSaoPauloDateKey(new Date()),
    notes: "",
  });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    ...settings,
    receipt_footer: settings.receipt_footer ?? "",
  });

  const [payOpen, setPayOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<BillingPaymentMethod>("pix");
  const [payNotes, setPayNotes] = useState("");
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});

  const [cancelTarget, setCancelTarget] = useState<ChargeListItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [busy, setBusy] = useState(false);

  const filtered = charges.filter((c) => {
    if (statusFilter && c.status !== statusFilter) return false;
    if (typeFilter && c.charge_type_id !== typeFilter) return false;
    if (monthFilter && c.competence_month !== monthFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      c.charge_number.toLowerCase().includes(q) ||
      c.student_name.toLowerCase().includes(q) ||
      c.guardian_name.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q)
    );
  });

  const selectedCharges = charges.filter((c) => selectedIds.includes(c.id));

  function toggleSelect(charge: ChargeListItem) {
    if (charge.status === "paid" || charge.status === "cancelled") return;
    setSelectedIds((prev) => {
      if (prev.includes(charge.id)) {
        return prev.filter((id) => id !== charge.id);
      }
      if (prev.length > 0) {
        const first = charges.find((c) => c.id === prev[0]);
        if (first && first.financial_guardian_id !== charge.financial_guardian_id) {
          toast.error("Selecione cobranças do mesmo responsável financeiro para quitar juntas.");
          return prev;
        }
      }
      return [...prev, charge.id];
    });
  }

  function openPaymentModalFor(targetCharges: ChargeListItem[]) {
    if (targetCharges.length === 0) return;
    setSelectedIds(targetCharges.map((c) => c.id));
    setPayAmounts(
      Object.fromEntries(
        targetCharges.map((c) => [c.id, (c.open_amount_cents / 100).toFixed(2).replace(".", ",")])
      )
    );
    setPayMethod("pix");
    setPayNotes("");
    setPayOpen(true);
  }

  async function handleGenerateMonthly(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await generateMonthlyTuitionAction({ competence_month: genMonth });
    setBusy(false);
    if (!res.success || !res.data) {
      toast.error(res.error ?? "Erro ao gerar mensalidades.");
      return;
    }
    toast.success(
      `Competência ${res.data.competence_month}: ${res.data.created_count} criada(s), ${res.data.skipped_existing_count} já existente(s) ignorada(s).`
    );
    setGenOpen(false);
    router.refresh();
  }

  async function handleCreateCharge(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await createManualChargeAction({
      student_id: createForm.student_id,
      financial_guardian_id: createForm.financial_guardian_id,
      charge_type_id: createForm.charge_type_id,
      description: createForm.description,
      competence_month: createForm.competence_month || null,
      installment_label: createForm.installment_label || null,
      original_amount_cents: parseCurrencyInputToCents(createForm.amountReais),
      discount_cents: parseCurrencyInputToCents(createForm.discountReais),
      due_date: createForm.due_date,
      notes: createForm.notes || null,
    });
    setBusy(false);
    if (!res.success || !res.data) {
      toast.error(res.error ?? "Erro ao criar cobrança.");
      return;
    }
    toast.success(`Cobrança ${res.data.charge_number} emitida!`);
    setCreateOpen(false);
    router.refresh();
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await updateBillingSettingsAction(settingsForm);
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar regras.");
      return;
    }
    toast.success("Regras financeiras atualizadas.");
    setSettingsOpen(false);
    router.refresh();
  }

  async function handleConfirmPayment(e: React.FormEvent) {
    e.preventDefault();
    if (selectedCharges.length === 0) return;

    const guardianId = selectedCharges[0].financial_guardian_id;
    const allocations = selectedCharges
      .map((c) => ({
        charge_id: c.id,
        amount_cents: parseCurrencyInputToCents(payAmounts[c.id] ?? "0"),
      }))
      .filter((a) => a.amount_cents > 0);

    if (allocations.length === 0) {
      toast.error("Informe um valor maior que zero.");
      return;
    }

    setBusy(true);
    const res = await registerManualPaymentAction({
      financial_guardian_id: guardianId,
      method: payMethod,
      notes: payNotes || null,
      allocations,
    });
    setBusy(false);

    if (!res.success || !res.data) {
      toast.error(res.error ?? "Erro ao registrar pagamento.");
      return;
    }

    toast.success(
      `Pagamento de ${formatCents(res.data.amount_cents)} confirmado! Recibo ${res.data.receipt_number} emitido.`
    );
    setPayOpen(false);
    setSelectedIds([]);
    router.refresh();
  }

  async function handleCancelCharge(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelTarget) return;
    setBusy(true);
    const res = await cancelChargeAction({
      charge_id: cancelTarget.id,
      reason: cancelReason,
    });
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao cancelar cobrança.");
      return;
    }
    toast.success(`Cobrança ${cancelTarget.charge_number} cancelada.`);
    setCancelTarget(null);
    setCancelReason("");
    router.refresh();
  }

  async function handleRefreshOverdue() {
    setBusy(true);
    const res = await refreshOverdueChargesAction();
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao atualizar atrasos.");
      return;
    }
    toast.success(`${res.data?.updated ?? 0} cobrança(s) vencida(s) atualizada(s).`);
    router.refresh();
  }

  return (
    <Tabs defaultValue="list" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="list">Cobranças ({charges.length})</TabsTrigger>
          <TabsTrigger value="runs">
            <History className="h-3.5 w-3.5 mr-1.5" />
            Lotes de Mensalidade ({generationRuns.length})
          </TabsTrigger>
        </TabsList>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            {selectedCharges.length > 0 && (
              <Button size="sm" onClick={() => openPaymentModalFor(selectedCharges)}>
                <CheckSquare className="h-4 w-4" />
                Quitar {selectedCharges.length} selecionada(s)
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={handleRefreshOverdue} disabled={busy}>
              <RefreshCw className="h-3.5 w-3.5" />
              Atualizar Atrasos
            </Button>
            <Button variant="outline" size="sm" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="h-3.5 w-3.5" />
              Regras
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setGenOpen(true)}>
              <CalendarPlus className="h-4 w-4" />
              Gerar Mensalidades
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Nova Cobrança
            </Button>
          </div>
        )}
      </div>

      <TabsContent value="list" className="space-y-4">
        <Card>
          <CardContent className="p-4 grid gap-3 md:grid-cols-5">
            <div className="md:col-span-2 relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por número, aluno, responsável..."
                className="pl-8"
              />
            </div>
            <select
              className="flex h-9 rounded-md border border-input bg-card px-2.5 text-sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">Todos os status</option>
              {Object.entries(CHARGE_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              className="flex h-9 rounded-md border border-input bg-card px-2.5 text-sm"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="">Todos os tipos</option>
              {chargeTypes.map((ct) => (
                <option key={ct.id} value={ct.id}>
                  {ct.name}
                </option>
              ))}
            </select>
            <Input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-0">
            {filtered.length === 0 ? (
              <p className="py-14 text-center text-sm text-muted-foreground">
                Nenhuma cobrança encontrada. Use &ldquo;Gerar Mensalidades&rdquo; ou &ldquo;Nova
                Cobrança&rdquo;.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    {canManage && <TableHead className="w-10" />}
                    <TableHead>Cobrança / Tipo</TableHead>
                    <TableHead>Aluno / Responsável</TableHead>
                    <TableHead>Competência / Venc.</TableHead>
                    <TableHead className="text-right">Final / Pago</TableHead>
                    <TableHead>Status</TableHead>
                    {canManage && <TableHead className="text-right">Ações</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((c) => {
                    const payable = c.status !== "paid" && c.status !== "cancelled";
                    return (
                      <TableRow key={c.id}>
                        {canManage && (
                          <TableCell>
                            <Checkbox
                              disabled={!payable}
                              checked={selectedIds.includes(c.id)}
                              onCheckedChange={() => toggleSelect(c)}
                            />
                          </TableCell>
                        )}
                        <TableCell className="text-xs">
                          <p className="font-mono font-semibold">{c.charge_number}</p>
                          <p className="text-muted-foreground">
                            {c.charge_type_name} · {c.description}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs">
                          <Link
                            href={`/admin/alunos/${c.student_id}`}
                            className="font-medium hover:underline"
                          >
                            {c.student_name}
                          </Link>
                          <p className="text-muted-foreground">{c.guardian_name}</p>
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          <div>{c.competence_month ?? "Avulsa"}</div>
                          <div className="text-muted-foreground">
                            Venc: {formatDateBR(c.due_date)}
                          </div>
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          <div className="font-semibold">{formatCents(c.final_amount_cents)}</div>
                          <div className="text-muted-foreground">
                            Pago: {formatCents(c.paid_amount_cents)}
                            {c.fine_cents + c.interest_cents > 0 && (
                              <span className="text-red-700">
                                {" "}
                                (+{formatCents(c.fine_cents + c.interest_cents)} enc.)
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusVariant(c.status)}>
                            {CHARGE_STATUS_LABELS[c.status]}
                          </Badge>
                        </TableCell>
                        {canManage && (
                          <TableCell className="text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              {payable && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="border-blue-200 text-blue-700 hover:bg-blue-50 hover:text-blue-800"
                                    title="Enviar cobrança humanizada por E-mail"
                                    onClick={() => openOutreachModal(c, "email")}
                                  >
                                    <Mail className="h-3.5 w-3.5" />
                                    E-mail
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                                    title="Enviar cobrança humanizada por WhatsApp"
                                    onClick={() => openOutreachModal(c, "whatsapp")}
                                  >
                                    <MessageCircle className="h-3.5 w-3.5" />
                                    WhatsApp
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openPaymentModalFor([c])}
                                  >
                                    <DollarSign className="h-3.5 w-3.5" />
                                    Receber
                                  </Button>
                                  <Button size="sm" variant="ghost" asChild title="Cobrar online (PIX / Cartão)">
                                    <Link href={`/admin/pagamentos-online?chargeId=${c.id}`}>
                                      Online
                                    </Link>
                                  </Button>
                                </>
                              )}
                              {payable && c.paid_amount_cents === 0 && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  title="Cancelar cobrança"
                                  onClick={() => {
                                    setCancelTarget(c);
                                    setCancelReason("");
                                  }}
                                >
                                  <Ban className="h-4 w-4 text-destructive" />
                                </Button>
                              )}
                            </div>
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

      {/* ABA LOGS DE GERACAO */}
      <TabsContent value="runs">
        <Card>
          <CardContent className="p-0">
            {generationRuns.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Nenhum lote de mensalidades executado ainda.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data / Horário</TableHead>
                    <TableHead>Competência</TableHead>
                    <TableHead>Origem</TableHead>
                    <TableHead className="text-right">Matrículas Ativas</TableHead>
                    <TableHead className="text-right">Criadas</TableHead>
                    <TableHead className="text-right">Ignoradas (Idempotência)</TableHead>
                    <TableHead className="text-right">Bolsa 100%</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {generationRuns.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs">{formatDateTimeBR(r.created_at)}</TableCell>
                      <TableCell className="font-mono font-semibold text-xs">
                        {r.competence_month}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline">
                          {r.trigger_source === "cron" ? "Automático (CRON)" : "Manual"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs">
                        {r.total_active_enrollments}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs font-semibold text-emerald-700">
                        {r.created_count}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                        {r.skipped_existing_count}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs">
                        {r.zero_value_count}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      {/* DIALOG GERAR MENSALIDADES */}
      <Dialog open={genOpen} onOpenChange={setGenOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gerar Mensalidades Automáticas</DialogTitle>
            <DialogDescription>
              Busca todas as matrículas ativas, aplica bolsas, descontos e desconto de irmãos, e
              emite cobranças com <strong>idempotência garantida</strong> (nunca duplica na mesma
              competência).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleGenerateMonthly} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Competência (Mês/Ano) *</Label>
              <Input
                type="month"
                required
                value={genMonth}
                onChange={(e) => setGenMonth(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setGenOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Processar Competência
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG NOVA COBRANCA */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Emitir Nova Cobrança</DialogTitle>
            <DialogDescription>
              Use para taxas de matrícula, figurinos, eventos ou mensalidades avulsas/parceladas.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateCharge} className="space-y-3">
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
                <Label>Resp. Financeiro *</Label>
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
                <Label>Tipo de cobrança *</Label>
                <select
                  required
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={createForm.charge_type_id}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, charge_type_id: e.target.value }))
                  }
                >
                  {chargeTypes.map((ct) => (
                    <option key={ct.id} value={ct.id}>
                      {ct.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Vencimento *</Label>
                <Input
                  type="date"
                  required
                  value={createForm.due_date}
                  onChange={(e) => setCreateForm((f) => ({ ...f, due_date: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Descrição *</Label>
              <Input
                required
                value={createForm.description}
                onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Ex.: Figurino O Quebra-Nozes — Parcela 1/2"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Valor original (R$) *</Label>
                <Input
                  value={createForm.amountReais}
                  onChange={(e) => setCreateForm((f) => ({ ...f, amountReais: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Desconto (R$)</Label>
                <Input
                  value={createForm.discountReais}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, discountReais: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Competência</Label>
                <Input
                  type="month"
                  value={createForm.competence_month}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, competence_month: e.target.value }))
                  }
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Emitir Cobrança
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG REGISTRAR PAGAMENTO (PARCIAL OU MULTIPLAS COBRANCAS) */}
      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Registrar Recebimento</DialogTitle>
            <DialogDescription>
              Aceita pagamento total, parcial ou quitação de várias cobranças em uma única
              transação com emissão automática de recibo.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmPayment} className="space-y-4">
            <div className="space-y-2">
              {selectedCharges.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {c.charge_number} — {c.student_name}
                    </p>
                    <p className="text-muted-foreground truncate">{c.description}</p>
                    <p className="text-muted-foreground">
                      Em aberto: <strong>{formatCents(c.open_amount_cents)}</strong>
                    </p>
                  </div>
                  <div className="w-28 shrink-0">
                    <Label className="text-[10px]">Receber (R$)</Label>
                    <Input
                      value={payAmounts[c.id] ?? "0,00"}
                      onChange={(e) =>
                        setPayAmounts((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      className="h-8 text-right text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label>Forma de Pagamento *</Label>
              <div className="grid grid-cols-3 gap-2">
                {METHODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPayMethod(m)}
                    className={`rounded-md border px-2.5 py-2 text-xs font-medium cursor-pointer ${
                      payMethod === m
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-card hover:bg-secondary"
                    }`}
                  >
                    {BILLING_PAYMENT_METHOD_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <Label>Observações (opcional)</Label>
              <Input
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Ex.: Comprovante PIX enviado no WhatsApp"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirmar e Emitir Recibo
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG REGRAS FINANCEIRAS */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Regras Financeiras da Escola</DialogTitle>
            <DialogDescription>
              Todos os cálculos de multa, juros e descontos são aplicados no servidor.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveSettings} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Multa atraso (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={settingsForm.late_fee_percent}
                  onChange={(e) =>
                    setSettingsForm((f) => ({ ...f, late_fee_percent: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Juros (% ao mês)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={settingsForm.monthly_interest_percent}
                  onChange={(e) =>
                    setSettingsForm((f) => ({
                      ...f,
                      monthly_interest_percent: Number(e.target.value),
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Carência (dias)</Label>
                <Input
                  type="number"
                  value={settingsForm.grace_days}
                  onChange={(e) =>
                    setSettingsForm((f) => ({ ...f, grace_days: Number(e.target.value) }))
                  }
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Desc. Irmãos (%)</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={settingsForm.sibling_discount_percent}
                  onChange={(e) =>
                    setSettingsForm((f) => ({
                      ...f,
                      sibling_discount_percent: Number(e.target.value),
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Desc. Pontualidade (%)</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={settingsForm.punctuality_discount_percent}
                  onChange={(e) =>
                    setSettingsForm((f) => ({
                      ...f,
                      punctuality_discount_percent: Number(e.target.value),
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Dia venc. padrão</Label>
                <Input
                  type="number"
                  min={1}
                  max={28}
                  value={settingsForm.default_due_day}
                  onChange={(e) =>
                    setSettingsForm((f) => ({ ...f, default_due_day: Number(e.target.value) }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Rodapé dos recibos PDF</Label>
              <Input
                value={settingsForm.receipt_footer}
                onChange={(e) =>
                  setSettingsForm((f) => ({ ...f, receipt_footer: e.target.value }))
                }
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSettingsOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar Regras
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG ENVIAR COBRANCA HUMANIZADA (EMAIL / WHATSAPP) */}
      <Dialog open={Boolean(outreachTarget)} onOpenChange={(o) => !o && setOutreachTarget(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {outreachChannel === "email" ? (
                <Mail className="h-4 w-4 text-blue-700" />
              ) : (
                <MessageCircle className="h-4 w-4 text-emerald-600" />
              )}
              {outreachChannel === "email"
                ? "Enviar cobrança por E-mail"
                : "Enviar cobrança por WhatsApp"}
            </DialogTitle>
            <DialogDescription>
              {outreachTarget && (
                <>
                  {outreachTarget.charge_number} · {outreachTarget.student_name} (Resp.:{" "}
                  {outreachTarget.guardian_name}) · Saldo:{" "}
                  <strong>{formatCents(outreachTarget.open_amount_cents)}</strong>
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {outreachTarget && (
            <div className="space-y-4">
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={outreachChannel === "whatsapp" ? "default" : "outline"}
                  onClick={() => openOutreachModal(outreachTarget, "whatsapp")}
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={outreachChannel === "email" ? "default" : "outline"}
                  onClick={() => openOutreachModal(outreachTarget, "email")}
                >
                  <Mail className="h-3.5 w-3.5" />
                  E-mail
                </Button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">
                    {outreachChannel === "email"
                      ? "E-mail do responsável *"
                      : "WhatsApp do responsável (com DDD) *"}
                  </Label>
                  {outreachChannel === "whatsapp" && formatBrazilWhatsAppDisplay(outreachRecipient) && (
                    <Badge variant="success" className="text-[10px]">
                      {formatBrazilWhatsAppDisplay(outreachRecipient)}
                    </Badge>
                  )}
                </div>
                <Input
                  type={outreachChannel === "email" ? "email" : "text"}
                  value={outreachRecipient}
                  onChange={(e) => setOutreachRecipient(e.target.value)}
                  placeholder={
                    outreachChannel === "email" ? "responsavel@email.com" : "(21) 99999-9999"
                  }
                />
              </div>

              {outreachChannel === "email" && (
                <div className="space-y-1.5">
                  <Label className="text-xs">Assunto do e-mail *</Label>
                  <Input
                    value={outreachSubject}
                    onChange={(e) => setOutreachSubject(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs">Mensagem acolhedora (você pode personalizar antes de enviar)</Label>
                <Textarea
                  rows={9}
                  value={outreachMessage}
                  onChange={(e) => setOutreachMessage(e.target.value)}
                  className="text-sm leading-relaxed"
                />
              </div>

              {outreachChannel === "email" && !emailConfigured && (
                <p className="rounded-md bg-amber-50 p-2.5 text-xs text-amber-900">
                  O envio automático por e-mail depende de <code>RESEND_API_KEY</code> ou{" "}
                  <code>SMTP_USER/SMTP_PASS</code> no <code>.env.local</code>. Caso prefira, você
                  também pode abrir direto no seu aplicativo de e-mail abaixo.
                </p>
              )}

              {outreachFallbackMailto && (
                <Button variant="outline" size="sm" asChild className="w-full">
                  <a href={outreachFallbackMailto}>
                    <ExternalLink className="h-3.5 w-3.5" />
                    Abrir mensagem no meu aplicativo de e-mail
                  </a>
                </Button>
              )}

              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" onClick={() => setOutreachTarget(null)}>
                  Cancelar
                </Button>

                {outreachChannel === "email" ? (
                  <Button
                    type="button"
                    disabled={sendingOutreach || !outreachRecipient.trim()}
                    onClick={() => handleSendOutreach("email")}
                  >
                    {sendingOutreach ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Enviar por E-mail
                  </Button>
                ) : (
                  <>
                    {whatsappApiConfigured && (
                      <Button
                        type="button"
                        disabled={sendingOutreach || !formatBrazilWhatsAppDisplay(outreachRecipient)}
                        onClick={() => handleSendOutreach("whatsapp_api")}
                        className="bg-emerald-600 text-white hover:bg-emerald-700"
                      >
                        {sendingOutreach ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                        Enviar agora pelo WhatsApp
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant={whatsappApiConfigured ? "outline" : "default"}
                      disabled={sendingOutreach || !formatBrazilWhatsAppDisplay(outreachRecipient)}
                      onClick={() => handleSendOutreach("whatsapp_link")}
                      className={
                        whatsappApiConfigured
                          ? undefined
                          : "bg-emerald-600 text-white hover:bg-emerald-700"
                      }
                    >
                      {sendingOutreach ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ExternalLink className="h-4 w-4" />
                      )}
                      Abrir no WhatsApp Web
                    </Button>
                  </>
                )}
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* DIALOG CANCELAR COBRANCA */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancelar Cobrança {cancelTarget?.charge_number}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCancelCharge} className="space-y-3">
            <div className="space-y-1">
              <Label>Motivo do cancelamento *</Label>
              <Input
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ex.: Cobrança emitida por engano"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCancelTarget(null)}>
                Voltar
              </Button>
              <Button type="submit" variant="destructive" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirmar Cancelamento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
