"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Radio, RefreshCw, Unlock } from "lucide-react";
import { toast } from "sonner";
import { toggleEventSeatBlockAction } from "@/actions/events.actions";
import {
  formatCents,
  formatDateBR,
  formatTimeBR,
  SEAT_STATUS_LABELS,
  SEAT_TYPE_LABELS,
} from "@/lib/formatters";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { isGeneralAdmissionVenue } from "@/lib/venue-presets/lonas-culturais";
import type { EventRecord, MapFloorView, MapSeatView, SeatHoldKind, SeatStatus } from "@/types/domain";
import { InteractiveSeatMap } from "./interactive-seat-map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function SeatMapExplorer({
  events,
  selectedEvent,
  floors,
  canManage,
}: {
  events: EventRecord[];
  selectedEvent: EventRecord | null;
  floors: MapFloorView[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [liveFloors, setLiveFloors] = useState<MapFloorView[]>(floors);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [syncingMap, setSyncingMap] = useState(false);
  const [inspectedSeat, setInspectedSeat] = useState<MapSeatView | null>(null);
  const [blockReason, setBlockReason] = useState("Bloqueio administrativo");
  const [bulkBlockQty, setBulkBlockQty] = useState(5);
  const [busy, setBusy] = useState(false);

  const isGeneralAdmission = isGeneralAdmissionVenue(liveFloors);

  const applySeatPatch = useCallback((updates: Map<string, Partial<MapSeatView>>) => {
    if (updates.size === 0) return;
    setLiveFloors((prev) =>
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
    setInspectedSeat((prev) => {
      if (!prev) return null;
      const patch = updates.get(prev.event_seat_id);
      return patch ? { ...prev, ...patch } : prev;
    });
  }, []);

  const reconcileFromServer = useCallback(async () => {
    if (!selectedEvent) return;
    setSyncingMap(true);
    try {
      const res = await fetch(`/api/ticketing/events/${selectedEvent.id}/seats`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        seats?: Array<{
          event_seat_id: string;
          status: SeatStatus;
          hold_kind: SeatHoldKind | null;
          reserved_until: string | null;
          price_cents: number;
        }>;
      };
      if (!json.ok || !Array.isArray(json.seats)) return;

      const patchMap = new Map<string, Partial<MapSeatView>>();
      for (const s of json.seats) {
        patchMap.set(s.event_seat_id, {
          status: s.status,
          hold_kind: s.hold_kind,
          reserved_until: s.reserved_until,
          is_complimentary: s.hold_kind === "complimentary",
          price_cents: s.price_cents,
        });
      }
      applySeatPatch(patchMap);
    } catch {
      // Silencioso em oscilação de rede
    } finally {
      setSyncingMap(false);
    }
  }, [applySeatPatch, selectedEvent]);

  // 1. Reconciliação periódica adaptativa (4s sem Realtime / 12s com Realtime)
  useEffect(() => {
    if (!selectedEvent) return;
    const intervalId = setInterval(
      () => {
        void reconcileFromServer();
      },
      realtimeConnected ? 12_000 : 4_000
    );
    return () => clearInterval(intervalId);
  }, [realtimeConnected, reconcileFromServer, selectedEvent]);

  // 2. Supabase Realtime + BroadcastChannel (< 10ms) + foco da janela
  useEffect(() => {
    if (!selectedEvent) return;
    const eventId = selectedEvent.id;

    const handleFocusOrOnline = () => {
      void reconcileFromServer();
    };
    window.addEventListener("focus", handleFocusOrOnline);
    window.addEventListener("online", handleFocusOrOnline);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("balletticket-seat-sync");
      bc.onmessage = (ev: MessageEvent<{ eventId?: string }>) => {
        if (ev.data?.eventId === eventId) {
          void reconcileFromServer();
        }
      };
    }

    let supabaseClient: ReturnType<typeof createClient> | null = null;
    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | null = null;
    if (isSupabaseConfigured()) {
      supabaseClient = createClient();
      channel = supabaseClient
        .channel(`admin-seat-map:${eventId}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "event_seats",
            filter: `event_id=eq.${eventId}`,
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
            const patch = new Map<string, Partial<MapSeatView>>();
            patch.set(row.id, {
              status: row.status,
              hold_kind: row.hold_kind ?? null,
              reserved_until: row.reserved_until ?? null,
              is_complimentary: row.hold_kind === "complimentary",
              ...(typeof row.price_cents === "number" ? { price_cents: row.price_cents } : {}),
            });
            applySeatPatch(patch);
          }
        )
        .subscribe((status) => {
          setRealtimeConnected(status === "SUBSCRIBED");
        });
    }

    return () => {
      window.removeEventListener("focus", handleFocusOrOnline);
      window.removeEventListener("online", handleFocusOrOnline);
      bc?.close();
      if (supabaseClient && channel) {
        void supabaseClient.removeChannel(channel);
      }
    };
  }, [applySeatPatch, reconcileFromServer, selectedEvent]);

  const allSeats = liveFloors.flatMap((f) => f.rows.flatMap((r) => r.seats));
  const counts = {
    total: allSeats.length,
    available: allSeats.filter((s) => s.status === "available").length,
    reserved: allSeats.filter((s) => s.status === "reserved").length,
    sold: allSeats.filter((s) => s.status === "sold").length,
    blocked: allSeats.filter((s) => s.status === "blocked").length,
  };

  async function handleToggleBlock(block: boolean) {
    if (!inspectedSeat) return;
    setBusy(true);
    const res = await toggleEventSeatBlockAction(
      inspectedSeat.event_seat_id,
      block,
      blockReason
    );
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao alterar bloqueio.");
      return;
    }
    toast.success(block ? "Assento bloqueado neste espetáculo." : "Assento liberado.");
    const patch = new Map<string, Partial<MapSeatView>>();
    patch.set(inspectedSeat.event_seat_id, {
      status: block ? "blocked" : "available",
      hold_kind: null,
      reserved_until: null,
      blocked_reason: block ? blockReason : null,
    });
    applySeatPatch(patch);
    if (selectedEvent && typeof BroadcastChannel !== "undefined") {
      const bc = new BroadcastChannel("balletticket-seat-sync");
      bc.postMessage({ eventId: selectedEvent.id });
      bc.close();
    }
    router.refresh();
  }

  async function handleBulkGeneralAdmissionBlock(block: boolean) {
    const qty = Math.max(1, Math.floor(Number(bulkBlockQty) || 1));
    const pool = allSeats.filter((s) => s.status === (block ? "available" : "blocked"));
    if (pool.length === 0) {
      toast.info(block ? "Não há vagas disponíveis para bloquear." : "Não há vagas bloqueadas para liberar.");
      return;
    }

    const targets = pool.slice(0, qty);
    setBusy(true);
    let okCount = 0;
    const patch = new Map<string, Partial<MapSeatView>>();

    for (const seat of targets) {
      const res = await toggleEventSeatBlockAction(seat.event_seat_id, block, blockReason);
      if (res.success) {
        okCount += 1;
        patch.set(seat.event_seat_id, {
          status: block ? "blocked" : "available",
          hold_kind: null,
          reserved_until: null,
          blocked_reason: block ? blockReason : null,
        });
      }
    }
    setBusy(false);

    if (okCount > 0) {
      applySeatPatch(patch);
      if (selectedEvent && typeof BroadcastChannel !== "undefined") {
        const bc = new BroadcastChannel("balletticket-seat-sync");
        bc.postMessage({ eventId: selectedEvent.id });
        bc.close();
      }
      toast.success(
        block
          ? `${okCount} vaga(s) de entrada livre bloqueada(s).`
          : `${okCount} vaga(s) de entrada livre liberada(s).`
      );
      router.refresh();
    } else {
      toast.error("Não foi possível alterar o bloqueio das vagas.");
    }
  }

  return (
    <div className="space-y-6">
      {/* Seletor de Espetaculo + Contadores */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardContent className="p-4 space-y-2">
            <Label htmlFor="map-event-select">Espetáculo em visualização</Label>
            <select
              id="map-event-select"
              className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
              value={selectedEvent?.id ?? ""}
              onChange={(e) => {
                setInspectedSeat(null);
                router.push(`/admin/mapa-assentos?eventId=${e.target.value}`);
              }}
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name} ({formatDateBR(ev.event_date)} {formatTimeBR(ev.event_time)})
                </option>
              ))}
            </select>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 lg:col-span-7">
          <MiniStat label="Total" value={counts.total} />
          <MiniStat label="Disponíveis" value={counts.available} className="text-emerald-700" />
          <MiniStat label="Reservados" value={counts.reserved} className="text-amber-600" />
          <MiniStat label="Vendidos" value={counts.sold} className="text-slate-700" />
          <MiniStat label="Bloqueados" value={counts.blocked} className="text-red-700" />
        </div>
      </div>

      {/* Mapa + Inspetor lateral */}
      <div className="grid gap-6 xl:grid-cols-12">
        <div className="xl:col-span-9 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/50 px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-2 font-medium text-[#0b2454]">
              <Radio
                className={
                  realtimeConnected
                    ? "h-3.5 w-3.5 animate-pulse text-emerald-600"
                    : "h-3.5 w-3.5 text-amber-600"
                }
              />
              {realtimeConnected
                ? "Mapa conectado em tempo real com reservas online e bilheteria"
                : "Sincronização automática ativa a cada 4s com reservas online"}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={syncingMap}
              onClick={() => void reconcileFromServer()}
              className="h-7 px-2.5 text-xs"
            >
              <RefreshCw className={`mr-1 h-3 w-3 ${syncingMap ? "animate-spin" : ""}`} />
              Atualizar mapa
            </Button>
          </div>
          <InteractiveSeatMap
            floors={liveFloors}
            selectedSeatIds={inspectedSeat ? [inspectedSeat.event_seat_id] : []}
            onInspectSeat={setInspectedSeat}
            inspectOnly
          />
        </div>

        <div className="xl:col-span-3">
          <Card className="sticky top-6">
            <CardHeader>
              <CardTitle className="text-base">
                {isGeneralAdmission ? "Controle de Lotação" : "Detalhes do Assento"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isGeneralAdmission ? (
                <div className="space-y-4 text-sm">
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Este espetáculo acontece em espaço cultural{" "}
                    <strong>sem cadeira marcada</strong> (ocupação por ordem de chegada). Você pode
                    bloquear ou liberar vagas da lotação geral em lote.
                  </p>
                  {canManage && (
                    <div className="space-y-3 border-t border-border pt-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Quantidade de vagas</Label>
                        <Input
                          type="number"
                          min={1}
                          max={Math.max(1, counts.total)}
                          value={bulkBlockQty}
                          onChange={(e) => setBulkBlockQty(Number(e.target.value))}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Motivo do bloqueio</Label>
                        <Input
                          value={blockReason}
                          onChange={(e) => setBlockReason(e.target.value)}
                          placeholder="Ex.: Reserva para equipe técnica / convidados"
                        />
                      </div>
                      <div className="grid gap-2">
                        <Button
                          variant="destructive"
                          size="sm"
                          className="w-full"
                          disabled={busy || counts.available === 0}
                          onClick={() => void handleBulkGeneralAdmissionBlock(true)}
                        >
                          <Lock className="h-4 w-4" />
                          Bloquear {bulkBlockQty} vaga(s)
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full"
                          disabled={busy || counts.blocked === 0}
                          onClick={() => void handleBulkGeneralAdmissionBlock(false)}
                        >
                          <Unlock className="h-4 w-4" />
                          Liberar {Math.min(bulkBlockQty, counts.blocked)} bloqueada(s)
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : !inspectedSeat ? (
                <p className="text-sm text-muted-foreground">
                  Clique em qualquer assento no mapa para consultar informações detalhadas ou
                  gerenciar bloqueios.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-lg bg-muted/50 p-3 space-y-1.5 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Piso</span>
                      <span className="font-medium">{inspectedSeat.floor_name}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Setor</span>
                      <span className="font-medium">{inspectedSeat.sector_name}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Fileira / Assento</span>
                      <span className="font-semibold">
                        {inspectedSeat.row_label}-{inspectedSeat.seat_number}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Tipo</span>
                      <span>{SEAT_TYPE_LABELS[inspectedSeat.seat_type]}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Preço</span>
                      <span className="font-semibold text-primary">
                        {formatCents(inspectedSeat.price_cents)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Status</span>
                      <Badge
                        variant={
                          inspectedSeat.status === "available"
                            ? "success"
                            : inspectedSeat.status === "blocked"
                              ? "destructive"
                              : "secondary"
                        }
                      >
                        {SEAT_STATUS_LABELS[inspectedSeat.status]}
                      </Badge>
                    </div>
                  </div>

                  {canManage && inspectedSeat.status !== "sold" && (
                    <div className="space-y-3 border-t border-border pt-3">
                      {inspectedSeat.status === "available" ? (
                        <>
                          <div className="space-y-1">
                            <Label className="text-xs">Motivo do bloqueio</Label>
                            <Input
                              value={blockReason}
                              onChange={(e) => setBlockReason(e.target.value)}
                              placeholder="Ex.: Reservado para equipe técnica"
                            />
                          </div>
                          <Button
                            variant="destructive"
                            size="sm"
                            className="w-full"
                            disabled={busy}
                            onClick={() => handleToggleBlock(true)}
                          >
                            <Lock className="h-4 w-4" />
                            Bloquear assento
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full"
                          disabled={busy}
                          onClick={() => handleToggleBlock(false)}
                        >
                          <Unlock className="h-4 w-4" />
                          Liberar assento
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  className,
}: {
  label: string;
  value: number;
  className?: string;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`text-2xl font-semibold tabular-nums mt-1 ${className ?? ""}`}>{value}</p>
      </CardContent>
    </Card>
  );
}
