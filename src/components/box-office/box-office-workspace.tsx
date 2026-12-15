"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ExternalLink,
  Gift,
  History,
  Loader2,
  Printer,
  Radio,
  RefreshCw,
  ShoppingBag,
  Ticket,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createSaleAction } from "@/actions/sales.actions";
import {
  EVENT_STATUS_LABELS,
  formatCents,
  formatDateBR,
  formatTimeBR,
  PAYMENT_METHOD_LABELS,
} from "@/lib/formatters";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type {
  EventRecord,
  MapFloorView,
  MapSeatView,
  PaymentMethod,
  SeatHoldKind,
  SeatStatus,
} from "@/types/domain";
import { InteractiveSeatMap } from "@/components/seat-map/interactive-seat-map";
import { SendReceiptEmailDialog } from "@/components/receipts/send-receipt-email-dialog";
import {
  formatTicketSeatDisplay,
  isGeneralAdmissionVenue,
} from "@/lib/venue-presets/lonas-culturais";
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
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type BoxOfficeMode = "box_office" | "historical" | "complimentary";

export interface BoxOfficeSchoolFamilyOption {
  student_id: string;
  student_name: string;
  guardian_id: string | null;
  guardian_name: string | null;
  buyer_name: string;
  buyer_phone: string;
  buyer_email: string;
}

const PAID_METHODS: PaymentMethod[] = ["pix", "cash", "debit_card", "credit_card", "other"];

export function BoxOfficeWorkspace({
  events,
  selectedEvent,
  floors,
  schoolFamilies = [],
}: {
  events: EventRecord[];
  selectedEvent: EventRecord | null;
  floors: MapFloorView[];
  schoolFamilies?: BoxOfficeSchoolFamilyOption[];
}) {
  const router = useRouter();
  const [liveFloors, setLiveFloors] = useState<MapFloorView[]>(floors);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [syncingMap, setSyncingMap] = useState(false);
  const [mode, setMode] = useState<BoxOfficeMode>("box_office");
  const [selectedSeats, setSelectedSeats] = useState<MapSeatView[]>([]);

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

    // Se algum assento selecionado visualmente no balcão acabou de ser reservado/vendido online, remove na hora!
    setSelectedSeats((prev) => {
      const removed: string[] = [];
      const kept = prev.filter((s) => {
        const patch = updates.get(s.event_seat_id);
        if (patch && patch.status && patch.status !== "available") {
          removed.push(`${s.row_label}${s.seat_number}`);
          return false;
        }
        return true;
      });
      if (removed.length > 0) {
        toast.warning(
          `Assento(s) ${removed.join(", ")} reservado(s) ou vendido(s) em outro canal — removido(s) da seleção do balcão.`
        );
      }
      return kept;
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

  // 1. Reconciliação periódica adaptativa (4s sem Realtime, 12s com Realtime ativo)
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

  // 2. Supabase Realtime + BroadcastChannel (< 10ms) + foco da janela (conexão estável sem reconexão)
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
        .channel(`pdv-seat-map:${eventId}`)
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

  // Vinculo opcional com aluno/responsavel (Fase 7)
  const [linkedStudentId, setLinkedStudentId] = useState<string>("");
  const [linkedGuardianId, setLinkedGuardianId] = useState<string | null>(null);

  // Form state
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("pix");
  const [soldAt, setSoldAt] = useState("");
  const [complimentaryReason, setComplimentaryReason] = useState("");
  const [notes, setNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [completedSale, setCompletedSale] = useState<{
    sale_id: string;
    order_number: string;
    total_cents: number;
    seat_count: number;
    buyer_email?: string;
    email_status?: {
      sent: boolean;
      skipped?: boolean;
      recipient?: string;
      error?: string;
    };
  } | null>(null);

  const selectedIds = useMemo(
    () => selectedSeats.map((s) => s.event_seat_id),
    [selectedSeats]
  );

  const subtotalCents = useMemo(
    () => selectedSeats.reduce((sum, s) => sum + s.price_cents, 0),
    [selectedSeats]
  );

  const isGeneralAdmission = useMemo(() => isGeneralAdmissionVenue(liveFloors), [liveFloors]);

  const totalCents = mode === "complimentary" ? 0 : subtotalCents;

  function toggleSeat(seat: MapSeatView) {
    if (seat.status !== "available") return;
    setSelectedSeats((prev) => {
      const exists = prev.some((s) => s.event_seat_id === seat.event_seat_id);
      if (exists) {
        return prev.filter((s) => s.event_seat_id !== seat.event_seat_id);
      }
      return [...prev, seat];
    });
  }

  function handleGeneralAdmissionQuantityChange(targetQty: number) {
    const availablePool = liveFloors
      .flatMap((f) => f.rows.flatMap((r) => r.seats))
      .filter((s) => s.status === "available");
    const clamped = Math.max(0, Math.min(availablePool.length, targetQty));
    setSelectedSeats(availablePool.slice(0, clamped));
  }

  function handleModeChange(newMode: string) {
    const m = newMode as BoxOfficeMode;
    setMode(m);
    if (m === "complimentary") {
      setPaymentMethod("complimentary");
    } else if (paymentMethod === "complimentary") {
      setPaymentMethod("pix");
    }
  }

  function resetForm() {
    setSelectedSeats([]);
    setLinkedStudentId("");
    setLinkedGuardianId(null);
    setBuyerName("");
    setBuyerPhone("");
    setBuyerEmail("");
    setComplimentaryReason("");
    setNotes("");
    setSoldAt("");
  }

  function handleSelectSchoolFamily(studentId: string) {
    setLinkedStudentId(studentId);
    if (!studentId) {
      setLinkedGuardianId(null);
      return;
    }
    const found = schoolFamilies.find((f) => f.student_id === studentId);
    if (!found) return;
    setLinkedGuardianId(found.guardian_id);
    setBuyerName(found.buyer_name);
    setBuyerPhone(found.buyer_phone);
    setBuyerEmail(found.buyer_email);
  }

  async function handleConfirmSale(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEvent) return;
    if (selectedSeats.length === 0) {
      toast.error("Selecione pelo menos um assento disponível no mapa.");
      return;
    }

    setSubmitting(true);
    const res = await createSaleAction({
      event_id: selectedEvent.id,
      student_id: linkedStudentId || null,
      guardian_id: linkedGuardianId || null,
      event_seat_ids: selectedIds,
      sale_type: mode,
      buyer_name: buyerName || null,
      buyer_phone: buyerPhone || null,
      buyer_email: buyerEmail || null,
      payment_method: mode === "complimentary" ? "complimentary" : paymentMethod,
      discount_cents: 0,
      sold_at: mode === "historical" && soldAt ? soldAt : null,
      complimentary_reason: mode === "complimentary" ? complimentaryReason : null,
      notes: notes || null,
    });
    setSubmitting(false);

    if (!res.success || !res.data) {
      toast.error(res.error ?? "Não foi possível confirmar a venda.");
      router.refresh();
      return;
    }

    if (res.data.email_status?.sent) {
      toast.success(
        `Pedido ${res.data.order_number} confirmado e comprovante enviado para ${res.data.email_status.recipient}!`
      );
    } else if (res.data.email_status && !res.data.email_status.sent) {
      toast.warning(
        `Pedido ${res.data.order_number} confirmado, mas o e-mail não foi enviado: ${res.data.email_status.error}`
      );
    } else {
      toast.success(`Pedido ${res.data.order_number} confirmado com sucesso!`);
    }

    const usedEmail = buyerEmail.trim() || undefined;
    setCompletedSale({
      sale_id: res.data.sale_id,
      order_number: res.data.order_number,
      total_cents: res.data.total_cents,
      seat_count: selectedSeats.length,
      buyer_email: usedEmail,
      email_status: res.data.email_status,
    });
    const soldPatch = new Map<string, Partial<MapSeatView>>();
    for (const sid of selectedIds) {
      soldPatch.set(sid, {
        status: "sold",
        hold_kind: mode === "complimentary" ? "complimentary" : null,
        is_complimentary: mode === "complimentary",
        reserved_until: null,
      });
    }
    applySeatPatch(soldPatch);

    if (typeof BroadcastChannel !== "undefined") {
      const bc = new BroadcastChannel("balletticket-seat-sync");
      bc.postMessage({ eventId: selectedEvent.id });
      bc.close();
    }

    resetForm();
    router.refresh();
  }

  return (
    <div className="space-y-5">
      {/* Barra superior: Seletor de Espetaculo + Modo de Operacao */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3 flex-1">
          <Label htmlFor="pos-event" className="shrink-0 text-xs uppercase text-muted-foreground">
            Espetáculo:
          </Label>
          <select
            id="pos-event"
            className="flex h-9 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm font-medium"
            value={selectedEvent?.id ?? ""}
            onChange={(e) => {
              setSelectedSeats([]);
              router.push(`/admin/bilheteria?eventId=${e.target.value}`);
            }}
          >
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name} — {formatDateBR(ev.event_date)} {formatTimeBR(ev.event_time)} (
                {EVENT_STATUS_LABELS[ev.status]})
              </option>
            ))}
          </select>
        </div>

        <Tabs value={mode} onValueChange={handleModeChange}>
          <TabsList className="grid grid-cols-3 w-full lg:w-auto">
            <TabsTrigger value="box_office" className="gap-1.5 text-xs sm:text-sm">
              <Ticket className="h-3.5 w-3.5" />
              Venda Presencial
            </TabsTrigger>
            <TabsTrigger value="historical" className="gap-1.5 text-xs sm:text-sm">
              <History className="h-3.5 w-3.5" />
              Ingresso Físico
            </TabsTrigger>
            <TabsTrigger value="complimentary" className="gap-1.5 text-xs sm:text-sm">
              <Gift className="h-3.5 w-3.5" />
              Cortesia
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {selectedEvent && selectedEvent.status !== "open" && mode === "box_office" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Atenção: este espetáculo está com status{" "}
          <strong>{EVENT_STATUS_LABELS[selectedEvent.status]}</strong>. Para vendas presenciais
          novas, altere o status para <strong>Venda aberta</strong> em Espetáculos — ou utilize a
          aba <strong>Ingresso Físico</strong> para lançar vendas históricas.
        </div>
      )}

      {/* Workspace 2 Colunas (Mapa à esquerda + Checkout Rápido à direita) */}
      <div className="grid gap-6 xl:grid-cols-12 items-start">
        <div className="xl:col-span-8 space-y-3">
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
                ? "Inventário único em tempo real (sincronizado com compras online)"
                : "Sincronização automática ativa a cada 4s com compras online"}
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
            selectedSeatIds={selectedIds}
            onToggleSeat={toggleSeat}
            onBulkQuantityChange={
              isGeneralAdmission ? handleGeneralAdmissionQuantityChange : undefined
            }
          />
        </div>

        <div className="xl:col-span-4">
          <Card className="sticky top-6">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShoppingBag className="h-4 w-4 text-primary" />
                  {mode === "box_office"
                    ? "Resumo da Venda"
                    : mode === "historical"
                      ? "Registro de Venda Histórica"
                      : "Registro de Cortesia"}
                </CardTitle>
                {selectedSeats.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedSeats([])}
                    className="h-7 px-2 text-xs text-muted-foreground"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Limpar
                  </Button>
                )}
              </div>
              <CardDescription>
                {mode === "historical"
                  ? "Lance ingressos físicos já vendidos antes da implantação do sistema."
                  : mode === "complimentary"
                    ? "Cortesias são registradas separadamente das vendas pagas."
                    : "Selecione os assentos no mapa e confirme o pagamento."}
              </CardDescription>
            </CardHeader>

            <CardContent>
              <form onSubmit={handleConfirmSale} className="space-y-4">
                {/* Assentos / Ingressos Selecionados */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                    <span>
                      {isGeneralAdmission
                        ? "Ingressos selecionados (Entrada Livre)"
                        : "Assentos selecionados"}
                    </span>
                    <Badge variant="secondary">{selectedSeats.length}</Badge>
                  </div>

                  {selectedSeats.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      {isGeneralAdmission
                        ? "Escolha a quantidade de ingressos de entrada livre no painel ao lado."
                        : "Clique nos assentos disponíveis (verdes) no mapa para adicioná-los ao pedido."}
                    </div>
                  ) : isGeneralAdmission ? (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 px-3 py-3 text-xs space-y-1">
                      <div className="flex items-center justify-between font-semibold text-[#0b2454]">
                        <span>
                          {selectedSeats.length}{" "}
                          {selectedSeats.length === 1 ? "ingresso" : "ingressos"} · Entrada Livre
                        </span>
                        <span className="tabular-nums text-[#1d4ed8]">
                          {mode === "complimentary" ? "R$ 0,00" : formatCents(subtotalCents)}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Sem cadeira marcada — ocupação por ordem de chegada (
                        {formatCents(selectedSeats[0]?.price_cents ?? 0)} / un.)
                      </p>
                    </div>
                  ) : (
                    <div className="max-h-44 overflow-y-auto divide-y divide-border rounded-lg border border-border">
                      {selectedSeats.map((seat) => (
                        <div
                          key={seat.event_seat_id}
                          className="flex items-center justify-between px-3 py-2 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-foreground">
                              {formatTicketSeatDisplay(seat.row_label, seat.seat_number)}
                            </p>
                            <p className="text-muted-foreground">
                              {seat.floor_name} · {seat.sector_name}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium tabular-nums">
                              {mode === "complimentary"
                                ? "R$ 0,00"
                                : formatCents(seat.price_cents)}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleSeat(seat)}
                              className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
                              aria-label="Remover assento"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <Separator />

                {/* Dados do Comprador */}
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {mode === "complimentary" ? "Beneficiário (opcional)" : "Comprador"}
                  </p>
                  {schoolFamilies.length > 0 && (
                    <div className="space-y-1">
                      <Label htmlFor="school-family-link" className="text-xs">
                        Vincular Aluno / Família da Escola (opcional)
                      </Label>
                      <select
                        id="school-family-link"
                        className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-xs"
                        value={linkedStudentId}
                        onChange={(e) => handleSelectSchoolFamily(e.target.value)}
                      >
                        <option value="">Comprador externo / avulso (sem vínculo)</option>
                        {schoolFamilies.map((fam) => (
                          <option key={fam.student_id} value={fam.student_id}>
                            {fam.student_name}
                            {fam.guardian_name ? ` (Resp.: ${fam.guardian_name})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label htmlFor="buyer-name" className="text-xs">
                      Nome {mode === "box_office" ? "*" : "(opcional)"}
                    </Label>
                    <Input
                      id="buyer-name"
                      required={mode === "box_office"}
                      placeholder="Nome completo do comprador"
                      value={buyerName}
                      onChange={(e) => setBuyerName(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="buyer-phone" className="text-xs">
                        Telefone {mode === "box_office" ? "*" : "(opcional)"}
                      </Label>
                      <Input
                        id="buyer-phone"
                        required={mode === "box_office"}
                        placeholder="(21) 99999-9999"
                        value={buyerPhone}
                        onChange={(e) => setBuyerPhone(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="buyer-email" className="text-xs">
                        E-mail (envia comprovante + PDF)
                      </Label>
                      <Input
                        id="buyer-email"
                        type="email"
                        placeholder="email@exemplo.com"
                        value={buyerEmail}
                        onChange={(e) => setBuyerEmail(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* Data da venda historica */}
                {mode === "historical" && (
                  <div className="space-y-1">
                    <Label htmlFor="sold-at" className="text-xs">
                      Data e horário da venda física original
                    </Label>
                    <Input
                      id="sold-at"
                      type="datetime-local"
                      value={soldAt}
                      onChange={(e) => setSoldAt(e.target.value)}
                    />
                  </div>
                )}

                {/* Motivo da cortesia */}
                {mode === "complimentary" && (
                  <div className="space-y-1">
                    <Label htmlFor="comp-reason" className="text-xs">
                      Motivo / Autorização da cortesia
                    </Label>
                    <Input
                      id="comp-reason"
                      placeholder="Ex.: Convidado da direção / Professora"
                      value={complimentaryReason}
                      onChange={(e) => setComplimentaryReason(e.target.value)}
                    />
                  </div>
                )}

                {/* Forma de Pagamento */}
                {mode !== "complimentary" && (
                  <div className="space-y-2">
                    <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Forma de Pagamento *
                    </Label>
                    <div className="grid grid-cols-2 gap-2">
                      {PAID_METHODS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPaymentMethod(m)}
                          className={`rounded-md border px-3 py-2 text-xs font-medium text-left transition-colors cursor-pointer ${
                            paymentMethod === m
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-input bg-card hover:bg-secondary"
                          }`}
                        >
                          {PAYMENT_METHOD_LABELS[m]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <Label htmlFor="sale-notes" className="text-xs">
                    Observações (opcional)
                  </Label>
                  <Input
                    id="sale-notes"
                    placeholder="Ex.: Retirado na secretaria"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                <Separator />

                {/* Total e Confirmacao */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-muted-foreground">Total a pagar</span>
                    <span className="text-xl font-bold tabular-nums text-foreground">
                      {formatCents(totalCents)}
                    </span>
                  </div>

                  {mode === "complimentary" && subtotalCents > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Valor de referência da cortesia: {formatCents(subtotalCents)} (não soma ao
                      faturamento recebido).
                    </p>
                  )}

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full"
                    disabled={submitting || selectedSeats.length === 0}
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    {mode === "box_office"
                      ? "Confirmar Venda"
                      : mode === "historical"
                        ? "Registrar Venda Histórica"
                        : "Confirmar Cortesia"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Modal Pos-Venda com acesso direto ao Comprovante */}
      <Dialog
        open={Boolean(completedSale)}
        onOpenChange={(open) => !open && setCompletedSale(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="h-5 w-5" />
              Venda confirmada!
            </DialogTitle>
            <DialogDescription>
              Os assentos foram marcados como vendidos e bloqueados para novas vendas.
            </DialogDescription>
          </DialogHeader>

          {completedSale && (
            <div className="rounded-lg border border-border bg-muted/40 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Número do Pedido</span>
                <span className="font-bold">{completedSale.order_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Ingressos emitidos</span>
                <span className="font-medium">{completedSale.seat_count}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Valor Total</span>
                <span className="font-semibold text-primary">
                  {formatCents(completedSale.total_cents)}
                </span>
              </div>
              {completedSale.email_status?.sent && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  Comprovante HTML + PDF enviado automaticamente para{" "}
                  <strong>{completedSale.email_status.recipient}</strong>.
                </div>
              )}
              {completedSale.email_status && !completedSale.email_status.sent && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  E-mail não enviado: {completedSale.email_status.error}
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 flex-wrap">
            <Button variant="outline" onClick={() => setCompletedSale(null)}>
              Nova Venda
            </Button>
            {completedSale && (
              <SendReceiptEmailDialog
                saleId={completedSale.sale_id}
                orderNumber={completedSale.order_number}
                defaultEmail={completedSale.buyer_email}
                buttonLabel={completedSale.email_status?.sent ? "Reenviar e-mail" : "Enviar por e-mail"}
                buttonVariant="secondary"
                buttonSize="default"
              />
            )}
            {completedSale && (
              <Button asChild>
                <Link href={`/comprovantes/${completedSale.sale_id}`} target="_blank">
                  <Printer className="h-4 w-4" />
                  Comprovante / PDF
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
