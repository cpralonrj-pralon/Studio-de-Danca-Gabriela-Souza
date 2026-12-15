"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  CreditCard,
  Loader2,
  Lock,
  MessageCircle,
  Radio,
  RefreshCw,
  ShoppingCart,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  cancelTicketReservationAction,
  getMyActiveReservationAction,
  removeSeatFromReservationAction,
  reserveSeatsAction,
} from "@/actions/ticket-reservation.actions";
import { InteractiveSeatMap } from "@/components/seat-map/interactive-seat-map";
import {
  TicketCheckoutModal,
  type CheckoutBuyerDefaults,
} from "@/components/ticketing/ticket-checkout-modal";
import { formatCents } from "@/lib/formatters";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  ONLINE_SALE_STAGE_META,
  type OnlinePerformanceCatalogItem,
} from "@/lib/ticketing/online-catalog";
import {
  computeRemainingSeconds,
  computeServerClockOffsetMs,
  formatCountdownMMSS,
  formatSeatCodeList,
  type ActiveTicketReservation,
} from "@/lib/ticketing/reservation-helpers";
import {
  formatTicketSeatDisplay,
  isGeneralAdmissionVenue,
} from "@/lib/venue-presets/lonas-culturais";
import type { MapFloorView, MapSeatView, SeatHoldKind, SeatStatus } from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface ReconciledSeatRow {
  event_seat_id: string;
  status: SeatStatus;
  hold_kind: SeatHoldKind | null;
  reserved_until: string | null;
  reserved_by_me: boolean;
  price_cents: number;
}

export function LiveOnlineSeatMap({
  performance,
  initialFloors,
  mode,
  whatsappUrl,
  buyerDefaults,
  onlineProviderSummary,
}: {
  performance: OnlinePerformanceCatalogItem;
  initialFloors: MapFloorView[];
  mode: "portal" | "public";
  whatsappUrl?: string | null;
  buyerDefaults?: CheckoutBuyerDefaults;
  onlineProviderSummary?: {
    active: boolean;
    pixEnabled: boolean;
    creditCardEnabled: boolean;
    maxInstallments: number;
  };
}) {
  const [floors, setFloors] = useState<MapFloorView[]>(initialFloors);
  const [activeReservation, setActiveReservation] = useState<ActiveTicketReservation | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [expiredNotice, setExpiredNotice] = useState<boolean>(false);
  const [mutatingSeatId, setMutatingSeatId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<boolean>(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const expirationHandledRef = useRef<string | null>(null);

  const stageMeta = ONLINE_SALE_STAGE_META[performance.effective_stage];
  const allowSelection = mode === "portal" && stageMeta.canSelectSeats;

  const reservedSeatIds = useMemo(
    () => (activeReservation ? activeReservation.seats.map((s) => s.event_seat_id) : []),
    [activeReservation]
  );

  const applySeatPatch = useCallback((updates: Map<string, Partial<MapSeatView>>) => {
    if (updates.size === 0) return;

    setFloors((prev) =>
      prev.map((floor) => ({
        ...floor,
        rows: floor.rows.map((row) => ({
          ...row,
          seats: row.seats.map((seat) => {
            const patch = updates.get(seat.event_seat_id);
            return patch ? { ...seat, ...patch } : seat;
          }),
        })),
      }))
    );
  }, []);

  const syncReservationState = useCallback(
    (res: ActiveTicketReservation | null) => {
      setActiveReservation(res);
      if (res) {
        expirationHandledRef.current = null;
        setExpiredNotice(false);
        const offset = computeServerClockOffsetMs(res.server_now);
        setClockOffsetMs(offset);
        setRemainingSeconds(computeRemainingSeconds(res.expires_at, offset));
      } else {
        setRemainingSeconds(0);
      }
    },
    []
  );

  const reconcileFromServer = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await fetch(`/api/ticketing/events/${performance.id}/seats`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        server_now?: string;
        seats?: ReconciledSeatRow[];
      };
      if (!json.ok || !Array.isArray(json.seats)) return;

      const patchMap = new Map<string, Partial<MapSeatView>>();
      for (const s of json.seats) {
        patchMap.set(s.event_seat_id, {
          status: s.status,
          hold_kind: s.hold_kind,
          reserved_until: s.reserved_until,
          reserved_by_me: s.reserved_by_me,
          is_complimentary: s.hold_kind === "complimentary",
          price_cents: s.price_cents,
        });
      }
      applySeatPatch(patchMap);
      setLastSyncedAt(json.server_now ?? new Date().toISOString());
    } catch {
      // Mantém último estado conhecido em caso de oscilação de rede
    } finally {
      setSyncing(false);
    }
  }, [applySeatPatch, performance.id]);

  // Recupera reserva ativa do servidor ao carregar e ao reconectar a rede
  const recoverActiveReservation = useCallback(async () => {
    if (mode !== "portal") return;
    const result = await getMyActiveReservationAction(performance.id);
    if (result.ok) {
      syncReservationState(result.data);
    }
  }, [mode, performance.id, syncReservationState]);

  useEffect(() => {
    let active = true;
    // Sincroniza assentos logo após montar (especialmente útil ao sair da Sala de Espera)
    const initialSyncTimer = setTimeout(() => {
      if (active) {
        void reconcileFromServer();
      }
    }, 50);
    if (mode === "portal") {
      void getMyActiveReservationAction(performance.id).then((res) => {
        if (active && res.ok) {
          syncReservationState(res.data);
        }
      });
    }

    const handleOnline = () => {
      void recoverActiveReservation();
      void reconcileFromServer();
    };
    window.addEventListener("online", handleOnline);
    return () => {
      active = false;
      clearTimeout(initialSyncTimer);
      window.removeEventListener("online", handleOnline);
    };
  }, [mode, performance.id, reconcileFromServer, recoverActiveReservation, syncReservationState]);

  // Cronômetro regressivo sincronizado com o relógio oficial do PostgreSQL (atualiza a cada 1s)
  useEffect(() => {
    if (!activeReservation) return;
    const resId = activeReservation.reservation_id;
    const expiresAt = activeReservation.expires_at;

    const timer = setInterval(() => {
      const secs = computeRemainingSeconds(expiresAt, clockOffsetMs);
      setRemainingSeconds(secs);

      if (secs <= 0 && expirationHandledRef.current !== resId) {
        expirationHandledRef.current = resId;
        setActiveReservation(null);
        setExpiredNotice(true);
        toast.warning(
          "O tempo de 20 minutos da sua reserva expirou e os lugares foram liberados. Você pode iniciar uma nova compra."
        );
        void reconcileFromServer();
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [activeReservation, clockOffsetMs, reconcileFromServer]);

  const notifyOtherTabs = useCallback(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel("balletticket-seat-sync");
    bc.postMessage({ eventId: performance.id });
    bc.close();
  }, [performance.id]);

  // 1. Reconciliação periódica adaptativa (4s sem Realtime / 15s com Realtime)
  useEffect(() => {
    const intervalId = setInterval(
      () => {
        void reconcileFromServer();
      },
      realtimeConnected ? 15_000 : 4_000
    );
    return () => clearInterval(intervalId);
  }, [realtimeConnected, reconcileFromServer]);

  // 2. Canal Supabase Realtime + BroadcastChannel (< 10ms) + foco da janela (conexão estável)
  useEffect(() => {
    const handleFocus = () => {
      void reconcileFromServer();
    };
    window.addEventListener("focus", handleFocus);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("balletticket-seat-sync");
      bc.onmessage = (ev: MessageEvent<{ eventId?: string }>) => {
        if (ev.data?.eventId === performance.id) {
          void reconcileFromServer();
        }
      };
    }

    if (!isSupabaseConfigured()) {
      return () => {
        window.removeEventListener("focus", handleFocus);
        bc?.close();
      };
    }

    const supabase = createClient();
    const channel = supabase
      .channel(`online-seat-map:${performance.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "event_seats",
          filter: `event_id=eq.${performance.id}`,
        },
        (payload) => {
          const row = payload.new as {
            id?: string;
            status?: SeatStatus;
            hold_kind?: SeatHoldKind | null;
            reserved_until?: string | null;
            price_cents?: number;
          };
          if (!row.id || !row.status) return;
          const map = new Map<string, Partial<MapSeatView>>();
          map.set(row.id, {
            status: row.status,
            hold_kind: row.hold_kind ?? null,
            reserved_until: row.reserved_until ?? null,
            is_complimentary: row.hold_kind === "complimentary",
            ...(typeof row.price_cents === "number" ? { price_cents: row.price_cents } : {}),
          });
          applySeatPatch(map);
          setLastSyncedAt(new Date().toISOString());
        }
      )
      .subscribe((status) => {
        setRealtimeConnected(status === "SUBSCRIBED");
      });

    return () => {
      window.removeEventListener("focus", handleFocus);
      bc?.close();
      void supabase.removeChannel(channel);
    };
  }, [applySeatPatch, performance.id, reconcileFromServer]);

  const liveCounts = useMemo(() => {
    let available = 0;
    let total = 0;
    for (const floor of floors) {
      for (const row of floor.rows) {
        for (const seat of row.seats) {
          total += 1;
          if (seat.status === "available") available += 1;
        }
      }
    }
    return { available, total };
  }, [floors]);

  // Operação atômica no servidor ao clicar em qualquer assento no Portal
  async function handleToggleSeat(seat: MapSeatView) {
    if (!allowSelection || mutatingSeatId || cancelling) return;

    const alreadyMine = reservedSeatIds.includes(seat.event_seat_id);
    setMutatingSeatId(seat.event_seat_id);

    try {
      if (alreadyMine && activeReservation) {
        const res = await removeSeatFromReservationAction({
          reservation_id: activeReservation.reservation_id,
          event_seat_id: seat.event_seat_id,
        });
        if (!res.ok) {
          toast.error(res.error);
          void reconcileFromServer();
          return;
        }
        syncReservationState(res.data);
        const patch = new Map<string, Partial<MapSeatView>>();
        patch.set(seat.event_seat_id, {
          status: "available",
          hold_kind: null,
          reserved_until: null,
          reserved_by_me: false,
        });
        applySeatPatch(patch);
        notifyOtherTabs();
        toast.info(`Assento ${seat.row_label}${seat.seat_number} liberado.`);
        return;
      }

      // Reserva atômica no servidor (nunca considera reservado só por clique local!)
      const res = await reserveSeatsAction({
        event_id: performance.id,
        event_seat_ids: [seat.event_seat_id],
        reservation_id: activeReservation?.reservation_id ?? null,
      });

      if (!res.ok) {
        if (res.code === "SEAT_UNAVAILABLE") {
          toast.warning(res.error);
        } else {
          toast.error(res.error);
        }
        void reconcileFromServer();
        return;
      }

      syncReservationState(res.data);
      const patch = new Map<string, Partial<MapSeatView>>();
      for (const s of res.data.seats) {
        patch.set(s.event_seat_id, {
          status: "reserved",
          hold_kind: "online_reservation",
          reserved_until: res.data.expires_at,
          reserved_by_me: true,
        });
      }
      applySeatPatch(patch);
      notifyOtherTabs();
      toast.success(
        `Assento ${seat.row_label}${seat.seat_number} reservado! Finalize antes do tempo terminar.`
      );
    } finally {
      setMutatingSeatId(null);
    }
  }

  async function handleCancelReservation() {
    if (!activeReservation || cancelling) return;
    setCancelling(true);
    try {
      const seatIdsToFree = activeReservation.seats.map((s) => s.event_seat_id);
      const res = await cancelTicketReservationAction({
        reservation_id: activeReservation.reservation_id,
        reason: "user_cancelled",
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      syncReservationState(null);
      const patch = new Map<string, Partial<MapSeatView>>();
      for (const id of seatIdsToFree) {
        patch.set(id, {
          status: "available",
          hold_kind: null,
          reserved_until: null,
          reserved_by_me: false,
        });
      }
      applySeatPatch(patch);
      notifyOtherTabs();
      toast.info("Reserva cancelada. Todos os assentos foram liberados imediatamente.");
    } finally {
      setCancelling(false);
    }
  }

  const isGeneralAdmission = useMemo(() => isGeneralAdmissionVenue(floors), [floors]);

  // Seleção por quantidade para Lonas Culturais sem cadeira marcada (reserva atômica no servidor)
  async function handleGeneralAdmissionQuantityChange(targetQty: number) {
    if (!allowSelection || mutatingSeatId || cancelling) return;
    const currentCount = activeReservation?.seats.length ?? 0;
    const clampedTarget = Math.max(0, Math.min(performance.max_tickets_per_order, targetQty));
    if (clampedTarget === currentCount) return;

    if (clampedTarget === 0 && activeReservation) {
      await handleCancelReservation();
      return;
    }

    setMutatingSeatId("ga-bulk");
    try {
      if (clampedTarget > currentCount) {
        const diff = clampedTarget - currentCount;
        const availablePool = floors
          .flatMap((f) => f.rows.flatMap((r) => r.seats))
          .filter((s) => s.status === "available" && !reservedSeatIds.includes(s.event_seat_id));

        if (availablePool.length < diff) {
          toast.warning("Não há vagas suficientes disponíveis no momento.");
          void reconcileFromServer();
          return;
        }

        const seatIdsToReserve = availablePool.slice(0, diff).map((s) => s.event_seat_id);
        const res = await reserveSeatsAction({
          event_id: performance.id,
          event_seat_ids: seatIdsToReserve,
          reservation_id: activeReservation?.reservation_id ?? null,
        });

        if (!res.ok) {
          toast.warning(res.error);
          void reconcileFromServer();
          return;
        }

        syncReservationState(res.data);
        const patch = new Map<string, Partial<MapSeatView>>();
        for (const s of res.data.seats) {
          patch.set(s.event_seat_id, {
            status: "reserved",
            hold_kind: "online_reservation",
            reserved_until: res.data.expires_at,
            reserved_by_me: true,
          });
        }
        applySeatPatch(patch);
        notifyOtherTabs();
        toast.success(
          `${res.data.seats.length} ingresso(s) de entrada livre reservado(s)! Finalize antes do tempo terminar.`
        );
      } else if (activeReservation) {
        const toRemove = activeReservation.seats.slice(clampedTarget);
        let latestRes: ActiveTicketReservation | null = activeReservation;
        const patch = new Map<string, Partial<MapSeatView>>();

        for (const seat of toRemove) {
          if (!latestRes) break;
          const res = await removeSeatFromReservationAction({
            reservation_id: latestRes.reservation_id,
            event_seat_id: seat.event_seat_id,
          });
          if (!res.ok) {
            toast.error(res.error);
            void reconcileFromServer();
            break;
          }
          latestRes = res.data;
          patch.set(seat.event_seat_id, {
            status: "available",
            hold_kind: null,
            reserved_until: null,
            reserved_by_me: false,
          });
        }

        syncReservationState(latestRes);
        applySeatPatch(patch);
        notifyOtherTabs();
        toast.info("Quantidade de ingressos atualizada.");
      }
    } finally {
      setMutatingSeatId(null);
    }
  }

  const isLowTime = activeReservation !== null && remainingSeconds > 0 && remainingSeconds <= 180;
  const formattedSeatList = activeReservation ? formatSeatCodeList(activeReservation.seats) : "";

  return (
    <div className="space-y-4">
      {/* Banner oficial do Cronômetro de 20 Minutos (PARTE 5.3) */}
      {activeReservation && activeReservation.seats.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-2xl border p-4 shadow-sm transition-colors ${
            isLowTime
              ? "border-amber-400 bg-amber-50 text-amber-950"
              : "border-blue-300 bg-gradient-to-r from-[#0b2454] to-[#1d4ed8] text-white"
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p
                className={`text-[11px] font-bold uppercase tracking-[0.14em] ${
                  isLowTime ? "text-amber-800" : "text-blue-200"
                }`}
              >
                Tempo restante para finalizar a compra
              </p>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="inline-flex items-center gap-2 font-mono text-3xl font-extrabold tabular-nums">
                  <Clock className="h-6 w-6" />
                  {formatCountdownMMSS(remainingSeconds)}
                </span>
                <span
                  className={`text-sm font-medium ${isLowTime ? "text-amber-900" : "text-blue-100"}`}
                >
                  Assentos reservados: <strong>{formattedSeatList}</strong>
                </span>
              </div>
              <p className={`text-xs ${isLowTime ? "text-amber-900/90" : "text-blue-100/90"}`}>
                Seus lugares estão reservados temporariamente. Finalize sua compra antes que o tempo
                termine.
              </p>
            </div>

            <Button
              type="button"
              size="sm"
              variant={isLowTime ? "outline" : "secondary"}
              disabled={cancelling}
              onClick={() => void handleCancelReservation()}
              className="shrink-0"
            >
              {cancelling ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              Cancelar reserva
            </Button>
          </div>
        </div>
      )}

      {/* Aviso de expiração com possibilidade de nova seleção */}
      {expiredNotice && !activeReservation && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold">Seu tempo de reserva expirou</p>
            <p className="mt-0.5">
              Os lugares foram liberados automaticamente no mapa. Selecione novamente os assentos
              disponíveis para iniciar uma nova reserva de{" "}
              {performance.reservation_duration_minutes} minutos.
            </p>
          </div>
        </div>
      )}

      {/* Barra de status ao vivo */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-white px-4 py-3 text-xs shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={realtimeConnected ? "success" : "outline"} className="gap-1.5">
            <Radio className={`h-3 w-3 ${realtimeConnected ? "animate-pulse" : ""}`} />
            {realtimeConnected ? "Mapa ao vivo (Tempo real)" : "Sincronização automática"}
          </Badge>
          <span className="font-medium text-slate-700">
            {liveCounts.available} de {liveCounts.total} lugares disponíveis
          </span>
          {mutatingSeatId && (
            <span className="inline-flex items-center gap-1 font-medium text-[#1d4ed8]">
              <Loader2 className="h-3 w-3 animate-spin" /> Validando no servidor...
            </span>
          )}
          {lastSyncedAt && !mutatingSeatId && (
            <span className="text-muted-foreground">
              · Atualizado às {new Date(lastSyncedAt).toLocaleTimeString("pt-BR")}
            </span>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={syncing}
          onClick={() => void reconcileFromServer()}
          className="h-7 text-xs"
        >
          <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
          Atualizar disponibilidade
        </Button>
      </div>

      {/* Valores por setor */}
      {performance.sectors.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {performance.sectors.map((sec) => (
            <div
              key={sec.sector_id}
              className="flex items-center justify-between gap-2 rounded-lg border border-blue-100 bg-white px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold text-[#0b2454]">{sec.sector_name}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {sec.floor_name} · {sec.available_count}/{sec.total_count} liv.
                </p>
              </div>
              <span className="shrink-0 font-bold text-[#1d4ed8] tabular-nums">
                {formatCents(sec.price_cents)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Grade: Mapa Interativo + Carrinho da Reserva Confirmada */}
      <div className="grid gap-6 xl:grid-cols-4">
        <div className="xl:col-span-3">
          <InteractiveSeatMap
            floors={floors}
            selectedSeatIds={reservedSeatIds}
            onToggleSeat={allowSelection ? (s) => void handleToggleSeat(s) : undefined}
            onBulkQuantityChange={
              allowSelection && isGeneralAdmission
                ? (qty) => void handleGeneralAdmissionQuantityChange(qty)
                : undefined
            }
            maxSelectableQuantity={performance.max_tickets_per_order}
            quantityBusy={Boolean(mutatingSeatId) || cancelling}
            inspectOnly={!allowSelection}
          />
        </div>

        <Card className="h-fit border-blue-100 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base text-[#0b2454]">
              <ShoppingCart className="h-4 w-4 text-[#1d4ed8]" />
              {isGeneralAdmission ? "Ingressos Reservados" : "Lugares Reservados"}
            </CardTitle>
            <CardDescription className="text-xs">
              Reserva atômica de {performance.reservation_duration_minutes} min · até{" "}
              {performance.max_tickets_per_order} ingresso(s) por compra.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            {mode === "public" ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-blue-950">
                  <p className="flex items-center gap-1.5 font-semibold">
                    <Lock className="h-3.5 w-3.5 text-[#1d4ed8]" />
                    Visualização ao vivo do teatro
                  </p>
                  <p className="mt-1 leading-relaxed text-blue-900/90">
                    Entre no Portal do Responsável para reservar seus assentos por{" "}
                    {performance.reservation_duration_minutes} minutos e concluir a compra.
                  </p>
                </div>
                <Button className="w-full" asChild>
                  <Link href={`/login?redirect=/portal/comprar-ingressos?evento=${performance.id}`}>
                    Entrar para reservar lugares
                  </Link>
                </Button>
              </div>
            ) : !stageMeta.canSelectSeats ? (
              <div className="rounded-lg border bg-muted/30 p-3 text-muted-foreground">
                <p className="font-semibold text-foreground">{stageMeta.label}</p>
                <p className="mt-1">{stageMeta.description}</p>
              </div>
            ) : !activeReservation || activeReservation.seats.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground">
                {isGeneralAdmission
                  ? `Escolha a quantidade de ingressos de entrada livre ao lado. A reserva de ${performance.reservation_duration_minutes} minutos inicia imediatamente após a confirmação do servidor.`
                  : `Clique nos assentos disponíveis no mapa. A reserva de ${performance.reservation_duration_minutes} minutos inicia imediatamente após a confirmação do servidor.`}
              </p>
            ) : (
              <>
                <div className="space-y-1.5">
                  {activeReservation.seats.map((s, idx) => (
                    <div
                      key={s.event_seat_id}
                      className="flex items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50/50 px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0b2454]">
                          {isGeneralAdmission
                            ? `Ingresso #${idx + 1} · Entrada Livre`
                            : formatTicketSeatDisplay(s.row_label, s.seat_number)}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {isGeneralAdmission
                            ? "Sem cadeira marcada · Ordem de chegada"
                            : `${s.floor_name} · ${s.sector_name}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="font-semibold tabular-nums">
                          {formatCents(s.unit_price_cents)}
                        </span>
                        <button
                          type="button"
                          disabled={mutatingSeatId === s.event_seat_id}
                          onClick={() => {
                            const match = floors
                              .flatMap((f) => f.rows)
                              .flatMap((r) => r.seats)
                              .find((seat) => seat.event_seat_id === s.event_seat_id);
                            if (match) void handleToggleSeat(match);
                          }}
                          aria-label={`Liberar assento ${s.row_label}${s.seat_number}`}
                          className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between border-t pt-3 text-sm font-bold text-[#0b2454]">
                  <span>Total calculado pelo servidor</span>
                  <span className="tabular-nums">{formatCents(activeReservation.total_cents)}</span>
                </div>

                <Button
                  type="button"
                  className="w-full"
                  onClick={() => setCheckoutOpen(true)}
                >
                  <CreditCard className="h-4 w-4" />
                  Revisar e Ir para Pagamento
                </Button>

                {whatsappUrl && (
                  <Button variant="outline" size="sm" className="w-full" asChild>
                    <a
                      href={`${whatsappUrl}${encodeURIComponent(
                        ` — Reserva ativa #${activeReservation.reservation_id.slice(0, 8)} — Assentos: ${formattedSeatList} (${formatCents(activeReservation.total_cents)})`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Atendimento via WhatsApp
                    </a>
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={cancelling}
                  className="w-full text-destructive hover:bg-red-50 hover:text-destructive"
                  onClick={() => void handleCancelReservation()}
                >
                  {cancelling ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" />
                  )}
                  Cancelar reserva e liberar lugares
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {activeReservation && activeReservation.seats.length > 0 && (
        <TicketCheckoutModal
          open={checkoutOpen}
          onOpenChange={setCheckoutOpen}
          performance={performance}
          reservation={activeReservation}
          remainingSeconds={remainingSeconds}
          buyerDefaults={
            buyerDefaults ?? { name: "", email: "", phone: "", cpf: "" }
          }
          onlineProviderSummary={
            onlineProviderSummary ?? {
              active: false,
              pixEnabled: true,
              creditCardEnabled: true,
              maxInstallments: 3,
            }
          }
          onPaymentConfirmed={() => {
            syncReservationState(null);
            void reconcileFromServer();
          }}
        />
      )}
    </div>
  );
}
