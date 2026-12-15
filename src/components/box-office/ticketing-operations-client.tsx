"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Armchair,
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  Gift,
  Lock,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Shuffle,
  Unlock,
  Users,
  XCircle,
} from "lucide-react";
import { toggleEventSeatBlockAction } from "@/actions/events.actions";
import { cancelSaleAction } from "@/actions/sales.actions";
import {
  adminReleaseReservationAction,
  forceExpireReservationsAction,
  issueComplimentarySeatAction,
  openWaitingRoomNowAction,
  runInitialQueueLotteryAction,
  setAdminSeatHoldAction,
} from "@/actions/ticketing-admin-ops.actions";
import {
  configureVirtualQueueAction,
  toggleVirtualQueuePauseAction,
  triggerManualQueueBatchAction,
} from "@/actions/virtual-queue.actions";
import { formatCents, formatDateBR, formatDateTimeBR, formatTimeBR } from "@/lib/formatters";
import type { TicketingOperationsDashboardData } from "@/lib/queries/ticketing-admin-ops";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface TicketingOperationsClientProps {
  data: TicketingOperationsDashboardData;
  canManageEvents: boolean;
  canManageVenue: boolean;
  canSellBoxOffice: boolean;
  canCancelSales: boolean;
}

type OpsTab = "overview" | "queue" | "seats" | "transactions";

export function TicketingOperationsClient({
  data,
  canManageEvents,
  canManageVenue,
  canSellBoxOffice,
  canCancelSales,
}: TicketingOperationsClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<OpsTab>("overview");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Controles da Fila Virtual
  const [batchSizeInput, setBatchSizeInput] = useState(
    String(data.queue.config?.batch_size ?? 25)
  );
  const [maxConcurrentInput, setMaxConcurrentInput] = useState(
    String(data.queue.config?.max_concurrent_buyers ?? 60)
  );
  const [manualReleaseCount, setManualReleaseCount] = useState(
    String(data.queue.config?.batch_size ?? 25)
  );

  // Filtros e ações de Assentos
  const [seatQuery, setSeatQuery] = useState("");
  const [seatStatusFilter, setSeatStatusFilter] = useState<string>("all");
  const [seatActionReason, setSeatActionReason] = useState("");
  const [complimentaryRecipient, setComplimentaryRecipient] = useState("");

  // Cancelamento / Liberação auditada
  const [cancelSaleId, setCancelSaleId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [releaseResId, setReleaseResId] = useState<string | null>(null);
  const [releaseResReason, setReleaseResReason] = useState("");

  const selectedEvent = data.selectedEvent;

  const filteredSeats = useMemo(() => {
    const q = seatQuery.trim().toLowerCase();
    return data.seats
      .filter((s) => {
        if (seatStatusFilter === "admin_hold") {
          return s.status === "reserved" && s.hold_kind === "admin_hold";
        }
        if (seatStatusFilter !== "all" && s.status !== seatStatusFilter) {
          return false;
        }
        if (!q) return true;
        const label = `${s.floor_name} ${s.sector_name} ${s.row_label}${s.seat_number} ${s.row_label} ${s.seat_number}`.toLowerCase();
        return label.includes(q);
      })
      .slice(0, 120);
  }, [data.seats, seatQuery, seatStatusFilter]);

  function notify(kind: "ok" | "err", message: string) {
    setFeedback({ kind, message });
  }

  function handleEventChange(newEventId: string) {
    router.push(`/admin/bilheteria/operacao?eventId=${encodeURIComponent(newEventId)}`);
  }

  function handleForceExpire() {
    if (!selectedEvent) return;
    startTransition(async () => {
      const res = await forceExpireReservationsAction(selectedEvent.id);
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify(
        "ok",
        `Varredura concluída: ${res.data.expiredReservations} reserva(s) e ${res.data.expiredAdmissions} admissão(ões) expiradas liberadas.`
      );
      router.refresh();
    });
  }

  function handleOpenWaitingRoom() {
    if (!selectedEvent) return;
    startTransition(async () => {
      const res = await openWaitingRoomNowAction(selectedEvent.id);
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify("ok", "Sala de espera aberta e fila virtual ativada com registro na auditoria.");
      router.refresh();
    });
  }

  function handleToggleQueueEnabled(enable: boolean) {
    if (!selectedEvent) return;
    const cfg = data.queue.config;
    startTransition(async () => {
      const res = await configureVirtualQueueAction({
        event_id: selectedEvent.id,
        is_enabled: enable,
        waiting_room_minutes_before: cfg?.waiting_room_minutes_before ?? 30,
        sales_open_at: cfg?.sales_open_at ?? null,
        sales_close_at: cfg?.sales_close_at ?? null,
        batch_size: Math.max(1, Number(batchSizeInput) || 25),
        max_concurrent_buyers: Math.max(1, Number(maxConcurrentInput) || 60),
        admission_ttl_minutes: cfg?.admission_ttl_minutes ?? 25,
        max_tickets_per_purchase: cfg?.max_tickets_per_purchase ?? 6,
        require_auth: cfg?.require_auth ?? true,
        is_paused: cfg?.is_paused ?? false,
      });
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify("ok", enable ? "Fila virtual ativada." : "Fila virtual desativada.");
      router.refresh();
    });
  }

  function handleSaveQueueCapacity(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEvent) return;
    const cfg = data.queue.config;
    startTransition(async () => {
      const res = await configureVirtualQueueAction({
        event_id: selectedEvent.id,
        is_enabled: cfg?.is_enabled ?? true,
        waiting_room_minutes_before: cfg?.waiting_room_minutes_before ?? 30,
        sales_open_at: cfg?.sales_open_at ?? null,
        sales_close_at: cfg?.sales_close_at ?? null,
        batch_size: Math.max(1, Number(batchSizeInput) || 25),
        max_concurrent_buyers: Math.max(1, Number(maxConcurrentInput) || 60),
        admission_ttl_minutes: cfg?.admission_ttl_minutes ?? 25,
        max_tickets_per_purchase: cfg?.max_tickets_per_purchase ?? 6,
        require_auth: cfg?.require_auth ?? true,
        is_paused: cfg?.is_paused ?? false,
      });
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify("ok", "Capacidade simultânea e tamanho do lote atualizados e auditados.");
      router.refresh();
    });
  }

  function handleTogglePause(pause: boolean) {
    if (!selectedEvent) return;
    startTransition(async () => {
      const res = await toggleVirtualQueuePauseAction(selectedEvent.id, pause);
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify("ok", pause ? "Novas admissões pausadas." : "Admissões retomadas.");
      router.refresh();
    });
  }

  function handleRunLottery() {
    if (!selectedEvent) return;
    startTransition(async () => {
      const res = await runInitialQueueLotteryAction(selectedEvent.id);
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify("ok", `Sorteio auditável executado: ${res.data.assignedCount} posição(ões) distribuídas.`);
      router.refresh();
    });
  }

  function handleReleaseBatch() {
    if (!selectedEvent) return;
    const count = Math.max(1, Number(manualReleaseCount) || 25);
    startTransition(async () => {
      const res = await triggerManualQueueBatchAction(selectedEvent.id, count);
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify("ok", `Lote liberado: ${res.data.admittedCount} usuário(s) admitidos à bilheteria.`);
      router.refresh();
    });
  }

  function handleToggleBlockSeat(seatId: string, block: boolean) {
    startTransition(async () => {
      const res = await toggleEventSeatBlockAction(
        seatId,
        block,
        seatActionReason.trim() || "Bloqueio operacional"
      );
      if (!res.success) {
        notify("err", res.error ?? "Falha ao alterar bloqueio do assento.");
        return;
      }
      notify("ok", block ? "Assento bloqueado com auditoria." : "Bloqueio liberado.");
      router.refresh();
    });
  }

  function handleToggleAdminHold(seatId: string, hold: boolean) {
    startTransition(async () => {
      const res = await setAdminSeatHoldAction({
        event_seat_id: seatId,
        hold,
        reason: seatActionReason.trim() || "Reserva administrativa da escola",
      });
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify(
        "ok",
        hold ? "Reserva administrativa aplicada no inventário único." : "Reserva administrativa liberada."
      );
      router.refresh();
    });
  }

  function handleIssueComplimentary(seatId: string) {
    if (!selectedEvent) return;
    const recipient = complimentaryRecipient.trim();
    const reason = seatActionReason.trim();
    if (recipient.length < 2 || reason.length < 3) {
      notify(
        "err",
        "Preencha os campos 'Convidado (Cortesia)' e 'Motivo / Observação' acima antes de emitir a cortesia."
      );
      return;
    }
    startTransition(async () => {
      const res = await issueComplimentarySeatAction({
        event_id: selectedEvent.id,
        event_seat_id: seatId,
        recipient_name: recipient,
        reason,
      });
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify("ok", `Cortesia emitida com sucesso — Pedido ${res.data.orderNumber}.`);
      setComplimentaryRecipient("");
      router.refresh();
    });
  }

  function handleReleaseReservation(e: React.FormEvent) {
    e.preventDefault();
    if (!releaseResId) return;
    startTransition(async () => {
      const res = await adminReleaseReservationAction({
        reservation_id: releaseResId,
        reason: releaseResReason,
      });
      if (!res.ok) {
        notify("err", res.error);
        return;
      }
      notify("ok", `Reserva liberada (${res.data.releasedSeats} assento(s) devolvido(s) ao mapa).`);
      setReleaseResId(null);
      setReleaseResReason("");
      router.refresh();
    });
  }

  function handleCancelSale(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelSaleId) return;
    startTransition(async () => {
      const res = await cancelSaleAction({
        sale_id: cancelSaleId,
        reason: cancelReason,
      });
      if (!res.success) {
        notify("err", res.error ?? "Falha ao alterar bloqueio do assento.");
        return;
      }
      notify(
        "ok",
        `Venda ${res.data?.order_number ?? ""} cancelada (${res.data?.released_seats ?? 0} assento(s) liberado(s)).`
      );
      setCancelSaleId(null);
      setCancelReason("");
      router.refresh();
    });
  }

  if (!selectedEvent) {
    return (
      <Card className="border-blue-100">
        <CardContent className="py-12 text-center">
          <p className="text-sm text-slate-600">
            Nenhum espetáculo cadastrado ainda. Cadastre um espetáculo para acompanhar a operação da
            bilheteria e da fila virtual.
          </p>
          <Button asChild className="mt-4 bg-[#1d4ed8] text-white hover:bg-[#0b2454]">
            <Link href="/admin/espetaculos/novo">Criar Espetáculo</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const pendingMigrations: string[] = [];
  if (!data.reservations.migration0016Applied) pendingMigrations.push("0016 (Reservas)");
  if (!data.queue.migration0017Applied) pendingMigrations.push("0017 (Fila Virtual)");
  if (!data.payments.migration0018Applied) pendingMigrations.push("0018 (Pagamentos Online)");

  return (
    <div className="space-y-6">
      {/* Barra superior: Seletor de Espetáculo + Ações rápidas */}
      <div className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-gradient-to-r from-[#0b2454] to-[#1d4ed8] p-5 text-white md:flex-row md:items-center md:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-200">
            Centro de Controle da Bilheteria
          </p>
          <h2 className="mt-0.5 text-xl font-bold">{selectedEvent.name}</h2>
          <p className="mt-0.5 text-xs text-blue-100">
            {selectedEvent.event_date ? formatDateBR(selectedEvent.event_date) : "Data a definir"}
            {selectedEvent.event_time ? ` às ${formatTimeBR(selectedEvent.event_time)}` : ""} ·
            Inventário único (Online + Presencial)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Selecionar espetáculo"
            value={selectedEvent.id}
            onChange={(e) => handleEventChange(e.target.value)}
            className="h-9 rounded-md border border-white/30 bg-white/10 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-white/60 [&>option]:text-slate-900"
          >
            {data.events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name} {ev.event_date ? `(${formatDateBR(ev.event_date)})` : ""}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isPending}
            onClick={() => router.refresh()}
            className="bg-white/15 text-white hover:bg-white/25 border-0"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Atualizar
          </Button>

          {canManageEvents && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isPending}
              onClick={handleForceExpire}
              className="bg-white text-[#0b2454] hover:bg-blue-50"
            >
              <Clock className="mr-1.5 h-3.5 w-3.5" />
              Varrer Expirações
            </Button>
          )}
        </div>
      </div>

      {pendingMigrations.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Migrations pendentes no Supabase</p>
            <p className="mt-0.5 text-amber-800">
              Para dados completos de reservas, fila e pagamentos online, aplique:{" "}
              <strong>{pendingMigrations.join(", ")}</strong>.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={
            feedback.kind === "ok"
              ? "flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
              : "flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          }
        >
          <div className="flex items-center gap-2">
            {feedback.kind === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 text-red-600" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline opacity-75 hover:opacity-100"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Abas Operacionais */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            { id: "overview", label: "Visão Geral & Ocupação", icon: Activity },
            {
              id: "queue",
              label: `Fila Virtual (${data.queue.waitingRoomCount + data.queue.queuedCount + data.queue.admittedCount})`,
              icon: Users,
            },
            {
              id: "seats",
              label: `Assentos & Reservas (${data.reservations.activeCount + data.reservations.inPaymentCount})`,
              icon: Armchair,
            },
            {
              id: "transactions",
              label: `Pagamentos & Vendas (${data.sales.confirmedCount})`,
              icon: CreditCard,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={
                active
                  ? "inline-flex items-center gap-2 rounded-lg bg-[#0b2454] px-4 py-2 text-sm font-semibold text-white shadow-sm"
                  : "inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-blue-50 hover:text-[#0b2454]"
              }
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: VISÃO GERAL & OCUPAÇÃO */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* KPIs Bilheteria & Financeiro (separado das mensalidades) */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-blue-100">
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase text-slate-500">Ingressos Vendidos</p>
                <p className="mt-1 text-2xl font-bold text-[#0b2454]">
                  {data.seatTotals.soldSeats}
                  <span className="ml-1.5 text-xs font-normal text-slate-500">
                    (+{data.seatTotals.complimentarySeats} cortesias)
                  </span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Ocupação: <strong>{data.seatTotals.occupancyPercent}%</strong> de{" "}
                  {data.seatTotals.totalSeats} lugares
                </p>
              </CardContent>
            </Card>

            <Card className="border-emerald-200 bg-emerald-50/30">
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase text-emerald-700">Assentos Disponíveis</p>
                <p className="mt-1 text-2xl font-bold text-emerald-800">
                  {data.seatTotals.availableSeats}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Bloqueados: {data.seatTotals.blockedSeats} · Admin Hold:{" "}
                  {data.seatTotals.adminHoldSeats}
                </p>
              </CardContent>
            </Card>

            <Card className="border-blue-100">
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase text-slate-500">
                  Receita Confirmada (Bilheteria)
                </p>
                <p className="mt-1 text-2xl font-bold text-[#1d4ed8]">
                  {formatCents(data.sales.confirmedRevenueCents)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {data.sales.confirmedCount} venda(s) confirmada(s) · {data.sales.cancelledCount}{" "}
                  cancelada(s)
                </p>
              </CardContent>
            </Card>

            <Card className="border-amber-200 bg-amber-50/30">
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase text-amber-800">
                  Reservas &amp; Pagamentos Online
                </p>
                <p className="mt-1 text-2xl font-bold text-amber-900">
                  {data.reservations.activeCount + data.reservations.inPaymentCount}
                  <span className="ml-1.5 text-xs font-normal text-amber-800">ativas</span>
                </p>
                <p className="mt-1 text-xs text-amber-800">
                  Expiradas: {data.reservations.expiredCount} · Pgtos pend.:{" "}
                  {data.payments.pendingCount} · Conflitos/Falhas:{" "}
                  {data.payments.failedOrConflictCount}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* KPIs Fila Virtual */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-slate-200">
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase text-slate-500">Sala de Espera</p>
                <p className="mt-1 text-2xl font-bold text-[#0b2454]">
                  {data.queue.waitingRoomCount}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">Aguardando sorteio de abertura</p>
              </CardContent>
            </Card>
            <Card className="border-slate-200">
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase text-slate-500">Usuários na Fila</p>
                <p className="mt-1 text-2xl font-bold text-[#1d4ed8]">{data.queue.queuedCount}</p>
                <p className="mt-0.5 text-xs text-slate-500">Com posição atribuída aguardando lote</p>
              </CardContent>
            </Card>
            <Card className="border-slate-200">
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase text-slate-500">Acesso Liberado</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700">
                  {data.queue.admittedCount}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Concluídos: {data.queue.completedCount} · Expirados: {data.queue.expiredCount}
                </p>
              </CardContent>
            </Card>
            <Card className="border-slate-200">
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase text-slate-500">Tempo Médio de Espera</p>
                <p className="mt-1 text-2xl font-bold text-[#0b2454]">
                  {data.queue.avgWaitSampleCount > 0 ? `${data.queue.avgWaitMinutes} min` : "—"}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Baseado em {data.queue.avgWaitSampleCount} admissão(ões)
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Ocupação por Setor */}
          <Card className="border-blue-100">
            <CardHeader>
              <CardTitle className="text-base text-[#0b2454]">Ocupação por Setor</CardTitle>
              <CardDescription>
                Distribuição em tempo real de assentos vendidos, cortesias, reservados, bloqueados e
                disponíveis.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.sectorOccupancy.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Nenhum assento sincronizado para este espetáculo.
                </p>
              ) : (
                data.sectorOccupancy.map((sec) => (
                  <div key={sec.sectorId} className="space-y-1.5 rounded-lg border border-slate-100 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-[#0b2454]">{sec.sectorName}</span>
                      <span className="text-xs font-semibold text-[#1d4ed8]">
                        {sec.occupancyPercent}% ocupado ({sec.sold + sec.complimentary}/{sec.total})
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#1d4ed8] transition-all"
                        style={{ width: `${Math.min(100, sec.occupancyPercent)}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                      <span>Vendidos: <strong>{sec.sold}</strong></span>
                      <span>Cortesias: <strong>{sec.complimentary}</strong></span>
                      <span>Reservados: <strong>{sec.reserved}</strong></span>
                      <span>Bloqueados: <strong>{sec.blocked}</strong></span>
                      <span className="text-emerald-700">
                        Disponíveis: <strong>{sec.available}</strong>
                      </span>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 2: CONTROLE DA FILA VIRTUAL */}
      {activeTab === "queue" && (
        <div className="space-y-6">
          <Card className="border-blue-200">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base text-[#0b2454]">
                    Controles Auditados da Fila Virtual
                  </CardTitle>
                  <CardDescription>
                    Todas as operações são gravadas em <code className="text-xs">virtual_queue_events</code>{" "}
                    e <code className="text-xs">audit_logs</code>. Posições individuais nunca podem ser
                    alteradas silenciosamente.
                  </CardDescription>
                </div>
                <Badge
                  variant="outline"
                  className={
                    data.queue.config?.is_enabled
                      ? data.queue.config.is_paused
                        ? "border-amber-300 bg-amber-50 text-amber-800"
                        : "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : "border-slate-300 bg-slate-50 text-slate-600"
                  }
                >
                  {data.queue.config?.is_enabled
                    ? data.queue.config.is_paused
                      ? "Fila Ativa (Pausada)"
                      : "Fila Ativa (Liberando)"
                    : "Fila Desativada"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {canManageEvents ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={isPending}
                      onClick={() => handleToggleQueueEnabled(!(data.queue.config?.is_enabled ?? false))}
                      className="bg-[#0b2454] text-white hover:bg-[#1d4ed8]"
                    >
                      <ShieldCheck className="mr-1.5 h-4 w-4" />
                      {data.queue.config?.is_enabled ? "Desativar Fila" : "Ativar Fila"}
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isPending}
                      onClick={handleOpenWaitingRoom}
                      className="border-blue-300 text-[#0b2454] hover:bg-blue-50"
                    >
                      <Clock className="mr-1.5 h-4 w-4" />
                      Abrir Sala de Espera Agora
                    </Button>

                    {data.queue.config && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => handleTogglePause(!data.queue.config!.is_paused)}
                          className="border-amber-300 text-amber-900 hover:bg-amber-50"
                        >
                          {data.queue.config.is_paused ? (
                            <>
                              <PlayCircle className="mr-1.5 h-4 w-4" />
                              Retomar Admissões
                            </>
                          ) : (
                            <>
                              <PauseCircle className="mr-1.5 h-4 w-4" />
                              Pausar Admissões
                            </>
                          )}
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={handleRunLottery}
                          className="border-blue-300 text-[#1d4ed8] hover:bg-blue-50"
                        >
                          <Shuffle className="mr-1.5 h-4 w-4" />
                          Executar Sorteio de Abertura
                        </Button>
                      </>
                    )}
                  </div>

                  <div className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 md:grid-cols-2">
                    <form onSubmit={handleSaveQueueCapacity} className="space-y-3">
                      <p className="text-xs font-semibold uppercase text-slate-600">
                        Capacidade Simultânea &amp; Lote Automático
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label htmlFor="ops-max-concurrent" className="text-xs">
                            Capacidade simultânea
                          </Label>
                          <Input
                            id="ops-max-concurrent"
                            type="number"
                            min={1}
                            max={5000}
                            value={maxConcurrentInput}
                            onChange={(e) => setMaxConcurrentInput(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label htmlFor="ops-batch-size" className="text-xs">
                            Usuários por lote
                          </Label>
                          <Input
                            id="ops-batch-size"
                            type="number"
                            min={1}
                            max={500}
                            value={batchSizeInput}
                            onChange={(e) => setBatchSizeInput(e.target.value)}
                          />
                        </div>
                      </div>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={isPending}
                        className="bg-[#1d4ed8] text-white hover:bg-[#0b2454]"
                      >
                        Salvar Capacidade
                      </Button>
                    </form>

                    <div className="space-y-3">
                      <p className="text-xs font-semibold uppercase text-slate-600">
                        Liberação Manual de Lote
                      </p>
                      <div className="flex items-end gap-2">
                        <div className="flex-1">
                          <Label htmlFor="ops-release-count" className="text-xs">
                            Quantidade a liberar agora
                          </Label>
                          <Input
                            id="ops-release-count"
                            type="number"
                            min={1}
                            max={500}
                            value={manualReleaseCount}
                            onChange={(e) => setManualReleaseCount(e.target.value)}
                          />
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          disabled={isPending || !data.queue.config}
                          onClick={handleReleaseBatch}
                          className="h-9 bg-emerald-700 text-white hover:bg-emerald-800"
                        >
                          Liberar Lote
                        </Button>
                      </div>
                      <p className="text-xs text-slate-500">
                        Respeita rigorosamente a ordem das posições sorteadas e a fila FIFO.
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-sm text-slate-500">
                  Seu perfil possui acesso somente leitura aos controles da fila virtual.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Usuários na Fila (somente consulta, imutável) */}
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base text-[#0b2454]">
                Usuários na Sala de Espera &amp; Fila ({data.queue.entries.length})
              </CardTitle>
              <CardDescription>
                Visualização transparente e somente leitura — sem alteração manual de posições.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.queue.entries.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  Nenhum usuário registrado na fila para este espetáculo.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-3">Posição</th>
                        <th className="py-2 pr-3">Identificador</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Origem</th>
                        <th className="py-2 pr-3">Entrada</th>
                        <th className="py-2">Admissão</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.queue.entries.map((entry) => (
                        <tr key={entry.id}>
                          <td className="py-2 pr-3 font-mono text-xs font-bold text-[#0b2454]">
                            {entry.assigned_position ?? "Sala"}
                          </td>
                          <td className="py-2 pr-3 font-mono text-xs text-slate-600">
                            {entry.identity_key.slice(0, 18)}…
                          </td>
                          <td className="py-2 pr-3">
                            <Badge variant="outline" className="text-xs">
                              {entry.status}
                            </Badge>
                          </td>
                          <td className="py-2 pr-3 text-xs text-slate-600">
                            {entry.joined_before_open ? "Pré-abertura (Sorteio)" : "Pós-abertura (FIFO)"}
                          </td>
                          <td className="py-2 pr-3 text-xs text-slate-600">
                            {formatDateTimeBR(entry.joined_at)}
                          </td>
                          <td className="py-2 text-xs text-slate-600">
                            {entry.admitted_at ? formatDateTimeBR(entry.admitted_at) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Eventos de Auditoria da Fila */}
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base text-[#0b2454]">
                Eventos de Auditoria da Fila Virtual
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.queue.events.length === 0 ? (
                <p className="py-4 text-center text-sm text-slate-500">
                  Nenhum evento de auditoria registrado ainda.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.queue.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-xs"
                    >
                      <div>
                        <Badge variant="outline" className="mr-2 font-mono">
                          {ev.event_type}
                        </Badge>
                        <span className="text-slate-600">
                          {ev.metadata ? JSON.stringify(ev.metadata) : ""}
                        </span>
                      </div>
                      <span className="text-slate-500">{formatDateTimeBR(ev.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: CONTROLE DE ASSENTOS & RESERVAS */}
      {activeTab === "seats" && (
        <div className="space-y-6">
          <Card className="border-blue-100">
            <CardHeader>
              <CardTitle className="text-base text-[#0b2454]">
                Controle Auditado de Assentos (Bloqueios, Reservas Admin &amp; Cortesias)
              </CardTitle>
              <CardDescription>
                Opera diretamente sobre o inventário único. Assentos vendidos ou sob reserva online
                ativa são protegidos contra sobrescrita.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-4">
                <div>
                  <Label htmlFor="ops-seat-search" className="text-xs">
                    Buscar assento / fileira / setor
                  </Label>
                  <Input
                    id="ops-seat-search"
                    value={seatQuery}
                    onChange={(e) => setSeatQuery(e.target.value)}
                    placeholder="Ex.: A12, Plateia, Balcão"
                  />
                </div>
                <div>
                  <Label htmlFor="ops-seat-filter" className="text-xs">
                    Filtrar por estado
                  </Label>
                  <select
                    id="ops-seat-filter"
                    value={seatStatusFilter}
                    onChange={(e) => setSeatStatusFilter(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="all">Todos ({data.seats.length})</option>
                    <option value="available">Disponíveis ({data.seatTotals.availableSeats})</option>
                    <option value="blocked">Bloqueados ({data.seatTotals.blockedSeats})</option>
                    <option value="admin_hold">
                      Reserva Administrativa ({data.seatTotals.adminHoldSeats})
                    </option>
                    <option value="reserved">Reservados ({data.seatTotals.reservedSeats})</option>
                    <option value="sold">Vendidos ({data.seatTotals.soldSeats})</option>
                    <option value="complimentary">
                      Cortesias ({data.seatTotals.complimentarySeats})
                    </option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="ops-seat-reason" className="text-xs">
                    Motivo / Observação (Auditoria)
                  </Label>
                  <Input
                    id="ops-seat-reason"
                    value={seatActionReason}
                    onChange={(e) => setSeatActionReason(e.target.value)}
                    placeholder="Ex.: Câmera, Diretoria, Convidado"
                  />
                </div>
                <div>
                  <Label htmlFor="ops-comp-recipient" className="text-xs">
                    Convidado (para emitir Cortesia)
                  </Label>
                  <Input
                    id="ops-comp-recipient"
                    value={complimentaryRecipient}
                    onChange={(e) => setComplimentaryRecipient(e.target.value)}
                    placeholder="Nome do portador da cortesia"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="py-2 pr-3">Lugar</th>
                      <th className="py-2 pr-3">Setor / Piso</th>
                      <th className="py-2 pr-3">Preço</th>
                      <th className="py-2 pr-3">Estado</th>
                      <th className="py-2 pr-3">Obs.</th>
                      <th className="py-2 text-right">Ações Auditadas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSeats.map((seat) => {
                      const isAdminHold =
                        seat.status === "reserved" && seat.hold_kind === "admin_hold";
                      return (
                        <tr key={seat.id} className="hover:bg-slate-50/70">
                          <td className="py-2 pr-3 font-semibold text-[#0b2454]">
                            Fil. {seat.row_label} · Ass. {seat.seat_number}
                          </td>
                          <td className="py-2 pr-3 text-xs text-slate-600">
                            {seat.sector_name} ({seat.floor_name})
                          </td>
                          <td className="py-2 pr-3 text-xs">{formatCents(seat.price_cents)}</td>
                          <td className="py-2 pr-3">
                            <Badge variant="outline" className="text-xs">
                              {isAdminHold ? "Reserva Admin" : seat.status}
                            </Badge>
                          </td>
                          <td className="py-2 pr-3 text-xs text-slate-500">
                            {seat.block_reason || "—"}
                          </td>
                          <td className="py-2 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {canManageVenue && seat.status === "available" && (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isPending}
                                    onClick={() => handleToggleBlockSeat(seat.id, true)}
                                    className="h-7 px-2 text-xs"
                                  >
                                    <Lock className="mr-1 h-3 w-3" />
                                    Bloquear
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isPending}
                                    onClick={() => handleToggleAdminHold(seat.id, true)}
                                    className="h-7 border-blue-200 px-2 text-xs text-[#0b2454]"
                                  >
                                    Reserva Admin
                                  </Button>
                                </>
                              )}
                              {canSellBoxOffice && seat.status === "available" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isPending}
                                  onClick={() => handleIssueComplimentary(seat.id)}
                                  className="h-7 border-emerald-200 px-2 text-xs text-emerald-800"
                                >
                                  <Gift className="mr-1 h-3 w-3" />
                                  Cortesia
                                </Button>
                              )}
                              {canManageVenue && seat.status === "blocked" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isPending}
                                  onClick={() => handleToggleBlockSeat(seat.id, false)}
                                  className="h-7 px-2 text-xs text-emerald-700"
                                >
                                  <Unlock className="mr-1 h-3 w-3" />
                                  Desbloquear
                                </Button>
                              )}
                              {canManageVenue && isAdminHold && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isPending}
                                  onClick={() => handleToggleAdminHold(seat.id, false)}
                                  className="h-7 px-2 text-xs text-blue-700"
                                >
                                  Liberar Admin Hold
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {data.seats.length > 120 && (
                  <p className="mt-2 text-xs text-slate-500">
                    Exibindo até 120 assentos por vez — utilize a busca acima para localizar qualquer
                    um dos {data.seats.length} lugares instantaneamente.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Reservas Temporárias (20 min) */}
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base text-[#0b2454]">
                Reservas Temporárias (Motor de 20 Minutos)
              </CardTitle>
              <CardDescription>
                Ativas: {data.reservations.activeCount} · Em pagamento:{" "}
                {data.reservations.inPaymentCount} · Expiradas: {data.reservations.expiredCount} ·
                Confirmadas: {data.reservations.confirmedCount}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {releaseResId && (
                <form
                  onSubmit={handleReleaseReservation}
                  className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-2"
                >
                  <p className="text-xs font-semibold text-amber-950">
                    Confirmar liberação administrativa da reserva {releaseResId.slice(0, 8)}…
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      value={releaseResReason}
                      onChange={(e) => setReleaseResReason(e.target.value)}
                      placeholder="Justificativa obrigatória para auditoria"
                      className="flex-1 bg-white"
                    />
                    <Button type="submit" size="sm" disabled={isPending} className="bg-amber-700 text-white">
                      Confirmar Liberação
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setReleaseResId(null)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </form>
              )}

              {data.reservations.recent.length === 0 ? (
                <p className="py-4 text-center text-sm text-slate-500">
                  Nenhuma reserva online registrada para este espetáculo.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-3">Reserva</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Assentos</th>
                        <th className="py-2 pr-3">Criada em</th>
                        <th className="py-2 pr-3">Expira em</th>
                        <th className="py-2 text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.reservations.recent.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2 pr-3 font-mono text-xs">{r.id.slice(0, 8)}…</td>
                          <td className="py-2 pr-3">
                            <Badge variant="outline" className="text-xs">
                              {r.status}
                            </Badge>
                          </td>
                          <td className="py-2 pr-3 text-xs text-slate-700">
                            {r.seat_labels.join(", ") || `${r.seat_count} assento(s)`}
                          </td>
                          <td className="py-2 pr-3 text-xs text-slate-600">
                            {formatDateTimeBR(r.created_at)}
                          </td>
                          <td className="py-2 pr-3 text-xs text-slate-600">
                            {formatDateTimeBR(r.payment_grace_until || r.expires_at)}
                          </td>
                          <td className="py-2 text-right">
                            {canManageEvents &&
                              (r.status === "active" || r.status === "in_payment") && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setReleaseResId(r.id)}
                                  className="h-7 border-amber-300 px-2 text-xs text-amber-900"
                                >
                                  Liberar
                                </Button>
                              )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {data.reservations.history.length > 0 && (
                <div className="pt-2">
                  <p className="mb-2 text-xs font-semibold uppercase text-slate-500">
                    Histórico Recente de Transições de Reserva
                  </p>
                  <div className="space-y-1.5">
                    {data.reservations.history.slice(0, 12).map((h) => (
                      <div
                        key={h.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-100 px-3 py-1.5 text-xs"
                      >
                        <span>
                          <strong className="font-mono">{h.reservation_id.slice(0, 8)}</strong> ·{" "}
                          {h.event_type} ({h.previous_status ?? "—"} → {h.new_status ?? "—"})
                        </span>
                        <span className="text-slate-500">{formatDateTimeBR(h.created_at)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: TRANSAÇÕES, PAGAMENTOS & VENDAS */}
      {activeTab === "transactions" && (
        <div className="space-y-6">
          {/* Pagamentos Online */}
          <Card className="border-blue-100">
            <CardHeader>
              <CardTitle className="text-base text-[#0b2454]">
                Transações de Pagamento Online (PIX / Cartão)
              </CardTitle>
              <CardDescription>
                Pendentes: {data.payments.pendingCount} · Confirmadas: {data.payments.paidCount} ·
                Falhas / Conflitos p/ Estorno: {data.payments.failedOrConflictCount}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.payments.recentTransactions.length === 0 ? (
                <p className="py-4 text-center text-sm text-slate-500">
                  Nenhuma transação online iniciada para este espetáculo ainda.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-3">Data</th>
                        <th className="py-2 pr-3">Comprador</th>
                        <th className="py-2 pr-3">Provedor / Meio</th>
                        <th className="py-2 pr-3">Valor</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Observação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.payments.recentTransactions.map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-2 pr-3 text-xs text-slate-600">
                            {formatDateTimeBR(tx.created_at)}
                          </td>
                          <td className="py-2 pr-3 text-xs">
                            <span className="font-medium text-slate-800">
                              {tx.buyer_name || "Comprador"}
                            </span>
                            {tx.buyer_email && (
                              <span className="block text-slate-500">{tx.buyer_email}</span>
                            )}
                          </td>
                          <td className="py-2 pr-3 text-xs uppercase">
                            {tx.provider_name} · {tx.payment_method}
                          </td>
                          <td className="py-2 pr-3 font-medium">{formatCents(tx.amount_cents)}</td>
                          <td className="py-2 pr-3">
                            <Badge
                              variant="outline"
                              className={
                                tx.status === "conflict_refund_required"
                                  ? "border-red-300 bg-red-50 text-red-800"
                                  : tx.status === "paid"
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                    : "text-xs"
                              }
                            >
                              {tx.status}
                            </Badge>
                          </td>
                          <td className="py-2 text-xs text-slate-600">
                            {tx.conflict_reason || (tx.paid_at ? `Pago em ${formatDateTimeBR(tx.paid_at)}` : "—")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Vendas Confirmadas & Cancelamento Auditado */}
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base text-[#0b2454]">
                Pedidos &amp; Vendas da Bilheteria ({data.sales.recent.length})
              </CardTitle>
              <CardDescription>
                Inclui vendas presenciais, online e cortesias. Cancelamentos devolvem os assentos ao
                inventário único com registro de auditoria.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {cancelSaleId && (
                <form
                  onSubmit={handleCancelSale}
                  className="rounded-lg border border-red-300 bg-red-50 p-4 space-y-2"
                >
                  <p className="text-xs font-semibold text-red-950">
                    Cancelar venda e liberar assentos no inventário
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Motivo obrigatório do cancelamento (auditoria)"
                      className="flex-1 bg-white"
                    />
                    <Button type="submit" size="sm" disabled={isPending} className="bg-red-700 text-white">
                      Confirmar Cancelamento
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setCancelSaleId(null)}
                    >
                      Voltar
                    </Button>
                  </div>
                </form>
              )}

              {data.sales.recent.length === 0 ? (
                <p className="py-4 text-center text-sm text-slate-500">
                  Nenhuma venda registrada para este espetáculo.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-3">Pedido</th>
                        <th className="py-2 pr-3">Comprador</th>
                        <th className="py-2 pr-3">Tipo / Meio</th>
                        <th className="py-2 pr-3">Assentos</th>
                        <th className="py-2 pr-3">Valor</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.sales.recent.map((sale) => (
                        <tr key={sale.id}>
                          <td className="py-2 pr-3 font-mono text-xs font-semibold text-[#0b2454]">
                            <Link href={`/admin/vendas/${sale.id}`} className="hover:underline">
                              {sale.order_number}
                            </Link>
                          </td>
                          <td className="py-2 pr-3 text-xs text-slate-700">
                            {sale.buyer_name || "Balcão"}
                            <span className="block text-[11px] text-slate-500">
                              {formatDateTimeBR(sale.sold_at)}
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-xs">
                            {sale.sale_type}
                            {sale.payment_method ? ` · ${sale.payment_method}` : ""}
                          </td>
                          <td className="py-2 pr-3 text-xs">{sale.seat_count}</td>
                          <td className="py-2 pr-3 font-medium">{formatCents(sale.total_cents)}</td>
                          <td className="py-2 pr-3">
                            <Badge
                              variant="outline"
                              className={
                                sale.status === "confirmed"
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                  : "border-red-200 bg-red-50 text-red-700"
                              }
                            >
                              {sale.status}
                            </Badge>
                          </td>
                          <td className="py-2 text-right">
                            {canCancelSales && sale.status === "confirmed" && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setCancelSaleId(sale.id)}
                                className="h-7 border-red-200 px-2 text-xs text-red-700 hover:bg-red-50"
                              >
                                <Ban className="mr-1 h-3 w-3" />
                                Cancelar
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
