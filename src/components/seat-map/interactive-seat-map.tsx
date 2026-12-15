"use client";

import { useMemo, useState } from "react";
import {
  Accessibility,
  Check,
  Clock,
  CreditCard,
  EyeOff,
  Gift,
  Loader2,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Shield,
  Ticket,
  UserCheck,
  Users,
} from "lucide-react";
import {
  formatCents,
  SEAT_TYPE_LABELS,
} from "@/lib/formatters";
import {
  ONLINE_SEAT_VISUAL_META,
  resolveSeatVisualState,
} from "@/lib/ticketing/online-catalog";
import {
  countGeneralAdmissionMetrics,
  isGeneralAdmissionFloor,
} from "@/lib/venue-presets/lonas-culturais";
import { cn } from "@/lib/utils";
import type { MapFloorView, MapRowView, MapSeatView } from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface InteractiveSeatMapProps {
  floors: MapFloorView[];
  selectedSeatIds: string[];
  onToggleSeat?: (seat: MapSeatView) => void;
  onInspectSeat?: (seat: MapSeatView) => void;
  onBulkQuantityChange?: (targetQuantity: number) => void;
  maxSelectableQuantity?: number;
  quantityBusy?: boolean;
  inspectOnly?: boolean;
  allowBlockedClick?: boolean;
}

export function InteractiveSeatMap({
  floors,
  selectedSeatIds,
  onToggleSeat,
  onInspectSeat,
  onBulkQuantityChange,
  maxSelectableQuantity,
  quantityBusy = false,
  inspectOnly = false,
  allowBlockedClick = false,
}: InteractiveSeatMapProps) {
  const [activeFloorId, setActiveFloorId] = useState<string>(floors[0]?.id ?? "");
  const [zoom, setZoom] = useState<number>(1);
  const [hoveredSeat, setHoveredSeat] = useState<MapSeatView | null>(null);

  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);

  const currentFloor =
    floors.find((f) => f.id === activeFloorId) ?? floors[0] ?? null;

  if (floors.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
        Este espetáculo ainda não possui pisos ou assentos configurados na planta.
      </div>
    );
  }

  // Modo Lona Cultural / Entrada Livre (Sem Cadeira Marcada)
  if (currentFloor && isGeneralAdmissionFloor(currentFloor)) {
    const metrics = countGeneralAdmissionMetrics([currentFloor]);
    const selectedCount = selectedSeatIds.length;
    const effectiveMax = Math.max(
      selectedCount,
      Math.min(
        metrics.available + selectedCount,
        maxSelectableQuantity ?? metrics.available + selectedCount
      )
    );
    const occupiedPercent =
      metrics.total > 0
        ? Math.min(
            100,
            Math.round(((metrics.sold + metrics.reserved + metrics.blocked) / metrics.total) * 100)
          )
        : 0;

    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-blue-200 bg-white p-5 sm:p-6 shadow-xs space-y-5">
          {/* Cabeçalho Palco + Identificação de Entrada Livre */}
          <div className="rounded-xl bg-gradient-to-r from-[#0b2454] to-[#1d4ed8] px-5 py-4 text-center text-white shadow-xs">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-200">
              {currentFloor.layout_metadata?.top_barrier_label || "PALCO"}
            </p>
            <h3 className="mt-1 font-serif text-xl font-bold">
              {currentFloor.name}
            </h3>
            <p className="mt-1 text-xs text-blue-100">
              Este espaço cultural não possui cadeiras marcadas — a ocupação acontece por ordem de
              chegada.
            </p>
          </div>

          {/* Indicadores de Lotação em Tempo Real */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3 text-center">
              <p className="text-[11px] font-medium text-muted-foreground">Lotação Total</p>
              <p className="mt-0.5 text-xl font-bold text-[#0b2454] tabular-nums">{metrics.total}</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-center">
              <p className="text-[11px] font-medium text-emerald-800">Disponíveis</p>
              <p className="mt-0.5 text-xl font-bold text-emerald-700 tabular-nums">
                {metrics.available}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-center">
              <p className="text-[11px] font-medium text-amber-800">Reservados</p>
              <p className="mt-0.5 text-xl font-bold text-amber-700 tabular-nums">
                {metrics.reserved}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <p className="text-[11px] font-medium text-slate-600">Vendidos</p>
              <p className="mt-0.5 text-xl font-bold text-slate-800 tabular-nums">{metrics.sold}</p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/60 p-3 text-center col-span-2 sm:col-span-1">
              <p className="text-[11px] font-medium text-red-700">Bloqueados</p>
              <p className="mt-0.5 text-xl font-bold text-red-700 tabular-nums">
                {metrics.blocked}
              </p>
            </div>
          </div>

          {/* Barra de Ocupação */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#0b2454]">
                <Users className="h-3.5 w-3.5 text-[#1d4ed8]" />
                Ocupação da Lona Cultural
              </span>
              <span className="font-semibold text-[#1d4ed8] tabular-nums">
                {occupiedPercent}% ocupada · {formatCents(metrics.unitPriceCents)} / ingresso
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-100">
              <div
                className="h-full rounded-full bg-[#1d4ed8] transition-all duration-300"
                style={{ width: `${occupiedPercent}%` }}
              />
            </div>
          </div>

          {/* Seletor de Quantidade (Online Portal ou PDV Bilheteria) */}
          {!inspectOnly && onBulkQuantityChange ? (
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="flex items-center gap-2 text-sm font-bold text-[#0b2454]">
                    <Ticket className="h-4 w-4 text-[#1d4ed8]" />
                    Quantos ingressos de entrada livre deseja selecionar?
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Valor unitário: <strong>{formatCents(metrics.unitPriceCents)}</strong> ·{" "}
                    {maxSelectableQuantity
                      ? `Limite de até ${maxSelectableQuantity} ingresso(s) por pedido.`
                      : `${metrics.available + selectedCount} vaga(s) disponível(is).`}
                  </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={quantityBusy || selectedCount <= 0}
                    onClick={() => onBulkQuantityChange(Math.max(0, selectedCount - 1))}
                    aria-label="Diminuir quantidade de ingressos"
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <span className="min-w-[48px] text-center text-xl font-extrabold text-[#0b2454] tabular-nums">
                    {quantityBusy ? (
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#1d4ed8]" />
                    ) : (
                      selectedCount
                    )}
                  </span>
                  <Button
                    type="button"
                    variant="default"
                    size="icon"
                    disabled={quantityBusy || selectedCount >= effectiveMax}
                    onClick={() => onBulkQuantityChange(Math.min(effectiveMax, selectedCount + 1))}
                    aria-label="Aumentar quantidade de ingressos"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">Seleção rápida:</span>
                {[1, 2, 3, 4, 5, 6]
                  .filter((n) => n <= Math.max(1, effectiveMax))
                  .map((n) => (
                    <Button
                      key={n}
                      type="button"
                      size="sm"
                      variant={selectedCount === n ? "default" : "outline"}
                      disabled={quantityBusy || n > effectiveMax}
                      onClick={() => onBulkQuantityChange(n)}
                      className="h-7 px-3 text-xs"
                    >
                      {n} {n === 1 ? "ingresso" : "ingressos"}
                    </Button>
                  ))}
                {selectedCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={quantityBusy}
                    onClick={() => onBulkQuantityChange(0)}
                    className="h-7 px-2.5 text-xs text-muted-foreground"
                  >
                    Zerar
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-blue-200 bg-blue-50/30 p-4 text-center text-xs text-slate-600">
              <strong>Modo Entrada Livre (Sem Cadeira Marcada):</strong> os ingressos são
              controlados por lotação máxima ({metrics.total} vagas) com estoque único entre
              bilheteria presencial e compras online.
            </div>
          )}
        </div>
      </div>
    );
  }

  function handleSeatClick(seat: MapSeatView) {
    setHoveredSeat(seat);
    onInspectSeat?.(seat);

    if (inspectOnly) return;

    const visual = resolveSeatVisualState({
      status: seat.status,
      holdKind: seat.hold_kind,
      reservedUntil: seat.reserved_until,
      isSelectedByMe: selectedSet.has(seat.event_seat_id),
      isReservedByMe: seat.reserved_by_me,
      isComplimentary: seat.is_complimentary,
    });

    if (visual === "blocked" && allowBlockedClick) {
      onToggleSeat?.(seat);
      return;
    }

    if (!ONLINE_SEAT_VISUAL_META[visual].selectable) return;
    onToggleSeat?.(seat);
  }

  return (
    <div className="space-y-4">
      {/* Navegacao entre pisos + Controles de Zoom */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={currentFloor?.id}
          onValueChange={setActiveFloorId}
          className="w-full sm:w-auto"
        >
          <TabsList className="flex flex-wrap h-auto gap-1">
            {floors.map((floor) => {
              const allSeats = floor.rows.flatMap((r) => r.seats);
              const avail = allSeats.filter((s) => s.status === "available").length;
              return (
                <TabsTrigger key={floor.id} value={floor.id} className="gap-2">
                  <span>{floor.name}</span>
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    {avail} liv.
                  </span>
                </TabsTrigger>
              );
            })}
          </TabsList>
          {floors.map((f) => (
            <TabsContent key={f.id} value={f.id} className="hidden" />
          ))}
        </Tabs>

        <div className="flex items-center gap-1.5 self-end sm:self-auto">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(2))))}
            title="Diminuir zoom"
          >
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setZoom(1)}
            className="min-w-[60px] tabular-nums text-xs"
          >
            {Math.round(zoom * 100)}%
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setZoom((z) => Math.min(1.35, Number((z + 0.1).toFixed(2))))}
            title="Aumentar zoom"
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
          {zoom !== 1 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setZoom(1)}
              title="Resetar zoom"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Legenda acessível completa (8 estados + acessibilidade — nunca somente por cor) */}
      <div
        role="region"
        aria-label="Legenda dos estados dos assentos"
        className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-lg border border-border bg-card px-4 py-2.5 text-xs"
      >
        <LegendItem
          swatchClass="rounded-full border-teal-700 bg-teal-600/85"
          label="Disponível"
        />
        <LegendItem
          swatchClass="rounded-full border-[#1d4ed8] bg-[#1d4ed8]"
          label="Selecionado por você"
          icon={<Check className="h-2.5 w-2.5 text-white" />}
        />
        <LegendItem
          swatchClass="rounded-full border-dashed border-amber-600 bg-amber-100"
          label="Reservado (outro)"
          icon={<Clock className="h-2.5 w-2.5 text-amber-800" />}
        />
        <LegendItem
          swatchClass="rounded-full border-orange-500 bg-orange-100"
          label="Em pagamento"
          icon={<CreditCard className="h-2.5 w-2.5 text-orange-800" />}
        />
        <LegendItem
          swatchClass="rounded-full border-stone-400 bg-stone-200"
          label="Vendido"
        />
        <LegendItem
          swatchClass="rounded-full border-dashed border-red-500 bg-red-100"
          label="Bloqueado"
          icon={<Lock className="h-2.5 w-2.5 text-red-700" />}
        />
        <LegendItem
          swatchClass="rounded-full border-indigo-500 bg-indigo-100"
          label="Cortesia"
          icon={<Gift className="h-2.5 w-2.5 text-indigo-700" />}
        />
        <LegendItem
          swatchClass="rounded-full border-cyan-600 bg-cyan-100"
          label="Reserva adm."
          icon={<Shield className="h-2.5 w-2.5 text-cyan-800" />}
        />
        <span className="text-border">|</span>
        <LegendItem
          swatchClass="rounded-full border-sky-500 bg-sky-400"
          label="PCD"
          icon={<Accessibility className="h-2.5 w-2.5 text-white" />}
        />
        <LegendItem
          swatchClass="rounded-full border-blue-800 bg-blue-700"
          label="Acompanhante"
          icon={<UserCheck className="h-2.5 w-2.5 text-white" />}
        />
        <LegendItem
          swatchClass="rounded-full border-amber-500 bg-amber-50"
          label="Visão parcial"
          icon={<EyeOff className="h-2.5 w-2.5 text-amber-700" />}
        />
      </div>

      {/* Canvas fiel a planta do Teatro Bangu Shopping */}
      {currentFloor && (
        <FloorMapCanvas
          floor={currentFloor}
          zoom={zoom}
          selectedSet={selectedSet}
          allowBlockedClick={allowBlockedClick}
          inspectOnly={inspectOnly}
          onSeatClick={handleSeatClick}
          onSeatHover={setHoveredSeat}
        />
      )}

      {/* Barra inferior com detalhes do assento focado */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-4 py-2.5 text-xs">
        {hoveredSeat ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-foreground">
              {hoveredSeat.floor_name} · {hoveredSeat.sector_name} · Fileira{" "}
              {hoveredSeat.row_label} · Assento {hoveredSeat.seat_number}
            </span>
            <Badge variant="outline">{SEAT_TYPE_LABELS[hoveredSeat.seat_type]}</Badge>
            {(() => {
              const hoveredVisual = resolveSeatVisualState({
                status: hoveredSeat.status,
                holdKind: hoveredSeat.hold_kind,
                reservedUntil: hoveredSeat.reserved_until,
                isSelectedByMe: selectedSet.has(hoveredSeat.event_seat_id),
                isReservedByMe: hoveredSeat.reserved_by_me,
                isComplimentary: hoveredSeat.is_complimentary,
              });
              const hoveredMeta = ONLINE_SEAT_VISUAL_META[hoveredVisual];
              return (
                <Badge
                  variant={
                    hoveredVisual === "available"
                      ? "success"
                      : hoveredVisual === "selected_by_me"
                        ? "default"
                        : hoveredVisual === "sold" || hoveredVisual === "complimentary"
                          ? "secondary"
                          : hoveredVisual === "blocked"
                            ? "destructive"
                            : "warning"
                  }
                >
                  {hoveredMeta.label}
                </Badge>
              );
            })()}
            <span className="font-semibold text-primary">
              {formatCents(hoveredSeat.price_cents)}
            </span>
            {hoveredSeat.blocked_reason && (
              <span className="text-red-700">Motivo: {hoveredSeat.blocked_reason}</span>
            )}
          </div>
        ) : (
          <span className="text-muted-foreground">
            Passe o mouse ou toque em um assento para ver piso, setor, fileira, número, tipo e
            preço.
          </span>
        )}
      </div>
    </div>
  );
}

function FloorMapCanvas({
  floor,
  zoom,
  selectedSet,
  allowBlockedClick,
  inspectOnly,
  onSeatClick,
  onSeatHover,
}: {
  floor: MapFloorView;
  zoom: number;
  selectedSet: Set<string>;
  allowBlockedClick: boolean;
  inspectOnly: boolean;
  onSeatClick: (seat: MapSeatView) => void;
  onSeatHover: (seat: MapSeatView | null) => void;
}) {
  const leftWingSectors = floor.sectors.filter((s) => s.placement === "left_wing");
  const rightWingSectors = floor.sectors.filter((s) => s.placement === "right_wing");
  const mainSectorIds = new Set(
    floor.sectors.filter((s) => s.placement === "main").map((s) => s.id)
  );
  const leftWingIds = new Set(leftWingSectors.map((s) => s.id));
  const rightWingIds = new Set(rightWingSectors.map((s) => s.id));

  const mainRows = floor.rows.filter(
    (r) =>
      !r.sector_id ||
      mainSectorIds.has(r.sector_id) ||
      r.seats.some((s) => mainSectorIds.has(s.sector_id))
  );
  const leftWingRows = floor.rows.filter(
    (r) =>
      (r.sector_id && leftWingIds.has(r.sector_id)) ||
      r.seats.some((s) => leftWingIds.has(s.sector_id))
  );
  const rightWingRows = floor.rows.filter(
    (r) =>
      (r.sector_id && rightWingIds.has(r.sector_id)) ||
      r.seats.some((s) => rightWingIds.has(s.sector_id))
  );

  const labelPos = floor.layout_metadata?.row_label_position ?? "center";
  const isBalconyStyle = labelPos === "sides";
  const topBarrier = floor.layout_metadata?.top_barrier_label || "PALCO";
  const bottomAccess = floor.layout_metadata?.bottom_access_label;
  const sideExit = floor.layout_metadata?.side_exit_label;

  const totalSeatsInFloor = floor.rows.reduce((sum, r) => sum + r.seats.length, 0);

  // Detecta se as primeiras fileiras possuem o mesmo aviso de visao parcial (ex.: Balcao A e B)
  const partialViewRows = isBalconyStyle
    ? mainRows.filter((r) => Boolean(r.row_notice))
    : [];
  const regularBalconyRows = isBalconyStyle
    ? mainRows.filter((r) => !r.row_notice)
    : [];

  return (
    <div className="overflow-auto rounded-xl border border-border bg-white p-4 sm:p-6 shadow-xs">
      {totalSeatsInFloor === 0 ? (
        <div className="py-12 text-center text-sm text-muted-foreground">
          Nenhum assento cadastrado ainda em <strong>{floor.name}</strong>. Configure fileiras e
          assentos em <strong>Configurar Planta</strong> e sincronize o espetáculo.
        </div>
      ) : (
        <div
          className="mx-auto w-fit origin-top transition-transform pb-2"
          style={{ transform: `scale(${zoom})` }}
        >
          {isBalconyStyle ? (
            /* ======================== 2o PISO — BALCAO ======================== */
            <div className="flex flex-col items-center">
              <div className="mb-3 text-base font-bold uppercase tracking-wider text-stone-700">
                {floor.floor_number}º PISO
              </div>

              <div className="relative rounded-lg border border-stone-200 bg-[#FAFAFA] px-6 pt-3 pb-6 shadow-2xs">
                {/* Guarda Corpo Espelhado */}
                <div className="mx-8 mb-4 grid grid-cols-3 items-center rounded-full bg-stone-400/90 px-6 py-1 text-center text-[11px] font-semibold text-stone-900">
                  <span>{topBarrier}</span>
                  <span>{topBarrier}</span>
                  <span>{topBarrier}</span>
                </div>

                {/* Faixa cinza agrupada das fileiras A e B com visao parcial */}
                {partialViewRows.length > 0 && (
                  <div className="relative mb-3 space-y-1">
                    {partialViewRows.map((row, idx) => (
                      <div key={row.id}>
                        <BalconyRowLine
                          row={row}
                          inPartialBand
                          isFirstInBand={idx === 0}
                          isLastInBand={idx === partialViewRows.length - 1}
                          selectedSet={selectedSet}
                          allowBlockedClick={allowBlockedClick}
                          inspectOnly={inspectOnly}
                          onSeatClick={onSeatClick}
                          onSeatHover={onSeatHover}
                        />
                        {idx === 0 && partialViewRows.length > 1 && (
                          <div className="mx-11 bg-stone-300/90 py-0.5 text-center text-[11px] font-bold text-stone-800">
                            {row.row_notice}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Demais fileiras do Balcao (C..G) + Marca d'agua "Balcao" */}
                <div className="relative space-y-2.5">
                  <div className="pointer-events-none absolute inset-x-0 top-[34%] flex justify-center">
                    <span className="text-2xl font-bold tracking-wide text-stone-400/55 select-none">
                      Balcão
                    </span>
                  </div>

                  {regularBalconyRows.map((row) => (
                    <BalconyRowLine
                      key={row.id}
                      row={row}
                      selectedSet={selectedSet}
                      allowBlockedClick={allowBlockedClick}
                      inspectOnly={inspectOnly}
                      onSeatClick={onSeatClick}
                      onSeatHover={onSeatHover}
                    />
                  ))}
                </div>

                {/* Acesso ao setor balcao por escada */}
                {bottomAccess && (
                  <div className="mt-5 flex flex-col items-center gap-1.5 text-stone-800">
                    <BalconyStairsAccessIcon />
                    <span className="text-xs font-semibold text-stone-700">{bottomAccess}</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* ======================== 1o PISO — PLATEIA + CAMAROTES ======================== */
            <div className="flex flex-col items-center">
              {/* PALCO + Camarotes laterais inclinados */}
              <div className="relative flex items-start justify-center gap-5 w-full">
                {/* Camarote Esquerdo */}
                {leftWingRows.length > 0 && (
                  <div className="mt-8 -mr-2 -rotate-12 origin-top-right">
                    <div className="flex items-center gap-1.5 rounded-md border border-stone-200 bg-[#FAFAFA] px-2.5 py-2 shadow-xs">
                      <div className="flex flex-col items-center justify-center text-[9px] font-bold text-stone-600 leading-tight [writing-mode:vertical-rl] rotate-180">
                        <span>1º PISO</span>
                        <span>Camarote</span>
                      </div>
                      <div className="space-y-1.5">
                        {leftWingRows.map((row) => (
                          <div key={row.id} className="flex items-center gap-1">
                            {row.seats.map((seat) => (
                              <SeatCircle
                                key={seat.event_seat_id}
                                seat={seat}
                                size="sm"
                                isSelected={selectedSet.has(seat.event_seat_id)}
                                allowBlockedClick={allowBlockedClick}
                                inspectOnly={inspectOnly}
                                onClick={() => onSeatClick(seat)}
                                onHover={() => onSeatHover(seat)}
                              />
                            ))}
                            <span className="ml-0.5 w-3.5 text-center text-[11px] font-bold text-stone-700">
                              {row.label}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="self-start text-[9px] font-semibold text-stone-500 [writing-mode:vertical-rl] rotate-180">
                        Escada
                      </div>
                    </div>
                  </div>
                )}

                {/* Centro: PALCO + Quadro da Plateia */}
                <div className="flex flex-col items-center">
                  <div className="w-[680px] rounded-t-sm bg-stone-400 py-4 text-center text-2xl font-bold uppercase tracking-[0.18em] text-white shadow-2xs">
                    {topBarrier}
                  </div>
                  <div className="py-1.5 text-sm font-bold uppercase tracking-wider text-stone-700">
                    {floor.floor_number}º PISO
                  </div>

                  {/* Moldura da Plateia */}
                  <div className="relative w-[780px] rounded-sm border border-stone-200 bg-[#FAFAFA] px-8 pt-4 pb-6 shadow-2xs">
                    {/* Etiquetas laterais verticais (Saida de Emergencia + Cadeirante) */}
                    {sideExit && (
                      <>
                        <div className="pointer-events-none absolute left-1.5 top-[34%] flex flex-col items-center gap-1 text-stone-700">
                          <span className="text-[9px] font-semibold leading-tight [writing-mode:vertical-rl] rotate-180">
                            Acesso para cadeirantes
                            <br />
                            {sideExit}
                          </span>
                          <EmergencyExitBadge />
                        </div>
                        <div className="pointer-events-none absolute right-1.5 top-[38%] flex flex-col items-center gap-1 text-stone-700">
                          <span className="text-[9px] font-semibold leading-tight [writing-mode:vertical-rl]">
                            {sideExit}
                          </span>
                          <EmergencyExitBadge />
                        </div>
                      </>
                    )}

                    {/* Legendas verticais laterais Cadeirante / Acompanhante */}
                    <div className="pointer-events-none absolute left-1.5 top-[58%] flex flex-col items-center gap-2 text-[9px] font-semibold text-stone-600">
                      <span className="[writing-mode:vertical-rl] rotate-180">
                        Acompanhante de Cadeirante
                      </span>
                      <span className="h-2.5 w-2.5 rounded-full bg-blue-700" />
                      <span className="[writing-mode:vertical-rl] rotate-180">Cadeirante</span>
                      <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                    </div>
                    <div className="pointer-events-none absolute right-1.5 top-[58%] flex flex-col items-center gap-2 text-[9px] font-semibold text-stone-600">
                      <span className="[writing-mode:vertical-rl]">Acompanhante de Cadeirante</span>
                      <span className="h-2.5 w-2.5 rounded-full bg-blue-700" />
                      <span className="[writing-mode:vertical-rl]">Cadeirante</span>
                      <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                    </div>

                    {/* Fileiras A..R alinhadas exatamente pelo corredor central */}
                    <div className="space-y-1.5">
                      {mainRows.map((row) => {
                        const showCorridorBanner = row.visual_offset_y >= 20;
                        return (
                          <div key={row.id}>
                            {showCorridorBanner && (
                              <div className="flex items-center justify-center py-2">
                                <span className="text-xl font-bold tracking-wide text-stone-400/75 select-none">
                                  Plateia
                                </span>
                              </div>
                            )}
                            <PlateiaRowLine
                              row={row}
                              selectedSet={selectedSet}
                              allowBlockedClick={allowBlockedClick}
                              inspectOnly={inspectOnly}
                              onSeatClick={onSeatClick}
                              onSeatHover={onSeatHover}
                            />
                          </div>
                        );
                      })}
                    </div>

                    {/* Acesso Plateia na parte inferior */}
                    {bottomAccess && (
                      <div className="mt-4 flex flex-col items-center gap-1 text-stone-800">
                        <PlateiaAccessIcon />
                        <span className="text-[11px] font-semibold text-stone-700">
                          {bottomAccess}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Camarote Direito */}
                {rightWingRows.length > 0 && (
                  <div className="mt-8 -ml-2 rotate-12 origin-top-left">
                    <div className="flex items-center gap-1.5 rounded-md border border-stone-200 bg-[#FAFAFA] px-2.5 py-2 shadow-xs">
                      <div className="self-start text-[9px] font-semibold text-stone-500 [writing-mode:vertical-rl]">
                        Escada
                      </div>
                      <div className="space-y-1.5">
                        {rightWingRows.map((row) => (
                          <div key={row.id} className="flex items-center gap-1">
                            <span className="mr-0.5 w-3.5 text-center text-[11px] font-bold text-stone-700">
                              {row.label}
                            </span>
                            {row.seats.map((seat) => (
                              <SeatCircle
                                key={seat.event_seat_id}
                                seat={seat}
                                size="sm"
                                isSelected={selectedSet.has(seat.event_seat_id)}
                                allowBlockedClick={allowBlockedClick}
                                inspectOnly={inspectOnly}
                                onClick={() => onSeatClick(seat)}
                                onHover={() => onSeatHover(seat)}
                              />
                            ))}
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-col items-center justify-center text-[9px] font-bold text-stone-600 leading-tight [writing-mode:vertical-rl]">
                        <span>1º PISO</span>
                        <span>Camarote</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Fileira estilo 1o Piso Plateia: [bloco esquerdo -> centro] [Letra] [centro -> bloco direito] */
function PlateiaRowLine({
  row,
  selectedSet,
  allowBlockedClick,
  inspectOnly,
  onSeatClick,
  onSeatHover,
}: {
  row: MapRowView;
  selectedSet: Set<string>;
  allowBlockedClick: boolean;
  inspectOnly: boolean;
  onSeatClick: (seat: MapSeatView) => void;
  onSeatHover: (seat: MapSeatView | null) => void;
}) {
  const leftSeats = row.seats.filter((s) => s.side === "left");
  const rightSeats = row.seats.filter((s) => s.side === "right");
  const centerSeats = row.seats.filter((s) => s.side === "center");
  const extraGap = row.aisle_positions?.some((a) => a.kind === "aisle" && (a.width_units ?? 0) >= 2);

  if (centerSeats.length > 0 && leftSeats.length === 0 && rightSeats.length === 0) {
    return (
      <div className="flex items-center justify-center gap-1">
        <span className="mr-2 flex h-7 w-7 items-center justify-center rounded border border-stone-400 bg-white text-xs font-bold text-stone-800">
          {row.label}
        </span>
        {centerSeats.map((seat) => (
          <SeatCircle
            key={seat.event_seat_id}
            seat={seat}
            isSelected={selectedSet.has(seat.event_seat_id)}
            allowBlockedClick={allowBlockedClick}
            inspectOnly={inspectOnly}
            onClick={() => onSeatClick(seat)}
            onHover={() => onSeatHover(seat)}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      style={{
        transform:
          row.visual_offset_x !== 0 ? `translateX(${row.visual_offset_x * 12}px)` : undefined,
      }}
      className="grid grid-cols-[1fr_44px_1fr] items-center gap-2"
    >
      {/* Lado Esquerdo (impares terminando no 1 encostado ao corredor central) */}
      <div className={cn("flex items-center justify-end gap-[5px]", extraGap && "pr-8")}>
        {leftSeats.map((seat) => (
          <SeatCircle
            key={seat.event_seat_id}
            seat={seat}
            isSelected={selectedSet.has(seat.event_seat_id)}
            allowBlockedClick={allowBlockedClick}
            inspectOnly={inspectOnly}
            onClick={() => onSeatClick(seat)}
            onHover={() => onSeatHover(seat)}
          />
        ))}
      </div>

      {/* Caixa da Letra no Corredor Central */}
      <div className="flex justify-center">
        <span className="flex h-7 w-7 items-center justify-center rounded border border-stone-400 bg-white text-sm font-bold text-stone-800 shadow-2xs">
          {row.label}
        </span>
      </div>

      {/* Lado Direito (pares comecando no 2 encostado ao corredor central) */}
      <div className={cn("flex items-center justify-start gap-[5px]", extraGap && "pl-8")}>
        {rightSeats.map((seat) => (
          <SeatCircle
            key={seat.event_seat_id}
            seat={seat}
            isSelected={selectedSet.has(seat.event_seat_id)}
            allowBlockedClick={allowBlockedClick}
            inspectOnly={inspectOnly}
            onClick={() => onSeatClick(seat)}
            onHover={() => onSeatHover(seat)}
          />
        ))}
      </div>
    </div>
  );
}

/** Fileira estilo 2o Piso Balcao: [Letra] [bloco esq] [corredor / cabines Som e Luz] [bloco dir] [Letra] */
function BalconyRowLine({
  row,
  inPartialBand = false,
  isFirstInBand = false,
  isLastInBand = false,
  selectedSet,
  allowBlockedClick,
  inspectOnly,
  onSeatClick,
  onSeatHover,
}: {
  row: MapRowView;
  inPartialBand?: boolean;
  isFirstInBand?: boolean;
  isLastInBand?: boolean;
  selectedSet: Set<string>;
  allowBlockedClick: boolean;
  inspectOnly: boolean;
  onSeatClick: (seat: MapSeatView) => void;
  onSeatHover: (seat: MapSeatView | null) => void;
}) {
  const leftSeats = row.seats.filter((s) => s.side === "left");
  const rightSeats = row.seats.filter((s) => s.side === "right");
  const obstacles = (row.aisle_positions ?? []).filter((a) => a.kind === "obstacle");

  return (
    <div className="flex items-center justify-between gap-3">
      {/* Letra esquerda */}
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-stone-400 bg-white text-base font-bold text-stone-800">
        {row.label}
      </span>

      {/* Miolo da fileira */}
      <div
        className={cn(
          "flex flex-1 items-center justify-center gap-6 px-3 py-1.5",
          inPartialBand && "bg-stone-300/90",
          inPartialBand && isFirstInBand && "rounded-t-lg pt-2",
          inPartialBand && isLastInBand && "rounded-b-lg pb-2"
        )}
      >
        {obstacles.length > 0 ? (
          /* Fileira G com as duas cabines de Controle de Som e Luz no centro */
          <div className="flex items-center justify-center gap-3 w-full">
            <div className="flex items-center gap-[5px]">
              {leftSeats.map((seat) => (
                <SeatCircle
                  key={seat.event_seat_id}
                  seat={seat}
                  isSelected={selectedSet.has(seat.event_seat_id)}
                  allowBlockedClick={allowBlockedClick}
                  inspectOnly={inspectOnly}
                  onClick={() => onSeatClick(seat)}
                  onHover={() => onSeatHover(seat)}
                />
              ))}
            </div>

            <div className="flex items-center gap-6 mx-2">
              {obstacles.map((obs, idx) => (
                <div
                  key={`${obs.label}-${idx}`}
                  className="flex h-11 min-w-[160px] items-center justify-center rounded-md bg-stone-400/90 px-4 text-xs font-semibold text-stone-900 shadow-2xs"
                >
                  {obs.label}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-[5px]">
              {rightSeats.map((seat) => (
                <SeatCircle
                  key={seat.event_seat_id}
                  seat={seat}
                  isSelected={selectedSet.has(seat.event_seat_id)}
                  allowBlockedClick={allowBlockedClick}
                  inspectOnly={inspectOnly}
                  onClick={() => onSeatClick(seat)}
                  onHover={() => onSeatHover(seat)}
                />
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-[5px]">
              {leftSeats.map((seat) => (
                <SeatCircle
                  key={seat.event_seat_id}
                  seat={seat}
                  isSelected={selectedSet.has(seat.event_seat_id)}
                  allowBlockedClick={allowBlockedClick}
                  inspectOnly={inspectOnly}
                  onClick={() => onSeatClick(seat)}
                  onHover={() => onSeatHover(seat)}
                />
              ))}
            </div>

            <div className="w-8 shrink-0" aria-hidden="true" />

            <div className="flex items-center gap-[5px]">
              {rightSeats.map((seat) => (
                <SeatCircle
                  key={seat.event_seat_id}
                  seat={seat}
                  isSelected={selectedSet.has(seat.event_seat_id)}
                  allowBlockedClick={allowBlockedClick}
                  inspectOnly={inspectOnly}
                  onClick={() => onSeatClick(seat)}
                  onHover={() => onSeatHover(seat)}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Letra direita */}
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-stone-400 bg-white text-base font-bold text-stone-800">
        {row.label}
      </span>
    </div>
  );
}

/** Assento circular fiel a planta oficial do Teatro Bangu Shopping */
function SeatCircle({
  seat,
  size = "md",
  isSelected,
  allowBlockedClick,
  inspectOnly,
  onClick,
  onHover,
}: {
  seat: MapSeatView;
  size?: "sm" | "md";
  isSelected: boolean;
  allowBlockedClick: boolean;
  inspectOnly: boolean;
  onClick: () => void;
  onHover: () => void;
}) {
  const visualState = resolveSeatVisualState({
    status: seat.status,
    holdKind: seat.hold_kind,
    reservedUntil: seat.reserved_until,
    isSelectedByMe: isSelected,
    isReservedByMe: seat.reserved_by_me,
    isComplimentary: seat.is_complimentary,
  });
  const visualMeta = ONLINE_SEAT_VISUAL_META[visualState];

  const isDisabled =
    !inspectOnly &&
    !visualMeta.selectable &&
    !(visualState === "blocked" && allowBlockedClick);

  let stateClasses = "";
  if (visualState === "selected_by_me") {
    stateClasses =
      "border-[#1d4ed8] bg-[#1d4ed8] text-white ring-2 ring-blue-400/60 scale-110 shadow-sm z-10 cursor-pointer";
  } else if (visualState === "sold") {
    stateClasses =
      "border-stone-300 bg-stone-200 text-stone-400 cursor-not-allowed line-through";
  } else if (visualState === "complimentary") {
    stateClasses =
      "border-indigo-400 bg-indigo-100 text-indigo-800 cursor-not-allowed";
  } else if (visualState === "reserved_by_other") {
    stateClasses =
      "border-dashed border-amber-600 bg-amber-100 text-amber-900 cursor-not-allowed";
  } else if (visualState === "in_payment") {
    stateClasses =
      "border-orange-500 bg-orange-100 text-orange-900 cursor-not-allowed";
  } else if (visualState === "admin_hold") {
    stateClasses =
      "border-cyan-600 bg-cyan-100 text-cyan-900 cursor-not-allowed";
  } else if (visualState === "blocked") {
    stateClasses = cn(
      "border-dashed border-red-400 bg-red-100 text-red-700",
      allowBlockedClick || inspectOnly ? "cursor-pointer hover:bg-red-200" : "cursor-not-allowed"
    );
  } else {
    // Disponivel — cores fieis a legenda da planta + destaque claro de disponibilidade
    if (seat.seat_type === "pcd") {
      stateClasses =
        "border-sky-500 bg-sky-400 text-white hover:bg-sky-500 cursor-pointer shadow-2xs";
    } else if (seat.seat_type === "companion") {
      stateClasses =
        "border-blue-800 bg-blue-700 text-white hover:bg-blue-800 cursor-pointer shadow-2xs";
    } else if (seat.seat_type === "restricted_view") {
      stateClasses =
        "border-amber-500 bg-white text-stone-800 hover:bg-amber-50 hover:border-primary cursor-pointer shadow-2xs";
    } else {
      stateClasses =
        "border-teal-700/80 bg-teal-600/85 text-white hover:bg-teal-700 hover:scale-105 cursor-pointer shadow-2xs";
    }
  }

  const sizeClass = size === "sm" ? "h-6 w-6 text-[10px]" : "h-[24px] w-[24px] text-[10px]";

  const showPcdIcon = visualState === "available" && seat.seat_type === "pcd";
  const showCompanionIcon = visualState === "available" && seat.seat_type === "companion";

  return (
    <button
      type="button"
      disabled={isDisabled}
      onClick={onClick}
      onMouseEnter={onHover}
      onFocus={onHover}
      aria-label={`Fileira ${seat.row_label} Assento ${seat.seat_number} — ${visualMeta.label} — ${formatCents(seat.price_cents)}`}
      title={`${seat.floor_name} · ${seat.sector_name}\nFileira ${seat.row_label} · Assento ${seat.seat_number}\n${SEAT_TYPE_LABELS[seat.seat_type]} · ${visualMeta.label} · ${formatCents(seat.price_cents)}`}
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-full border font-semibold transition-all select-none leading-none",
        sizeClass,
        stateClasses
      )}
    >
      {visualState === "blocked" ? (
        <Lock className="h-2.5 w-2.5" />
      ) : visualState === "reserved_by_other" ? (
        <Clock className="h-2.5 w-2.5" />
      ) : visualState === "in_payment" ? (
        <CreditCard className="h-2.5 w-2.5" />
      ) : visualState === "complimentary" ? (
        <Gift className="h-2.5 w-2.5" />
      ) : visualState === "admin_hold" ? (
        <Shield className="h-2.5 w-2.5" />
      ) : showPcdIcon ? (
        <Accessibility className="h-3.5 w-3.5" />
      ) : showCompanionIcon ? (
        <UserCheck className="h-3.5 w-3.5" />
      ) : (
        <span>{seat.seat_number}</span>
      )}
    </button>
  );
}

function EmergencyExitBadge() {
  return (
    <div className="flex h-6 w-6 items-center justify-center rounded-[2px] bg-stone-800 text-[9px] font-bold text-white">
      SAÍ
    </div>
  );
}

function PlateiaAccessIcon() {
  return (
    <svg width="56" height="36" viewBox="0 0 64 40" fill="none" aria-hidden="true">
      <rect x="14" y="4" width="18" height="32" stroke="#292524" strokeWidth="2.5" />
      <rect x="32" y="4" width="18" height="32" stroke="#292524" strokeWidth="2.5" />
      <path d="M4 20H24M24 20L19 15M24 20L19 25" stroke="#292524" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M60 20H40M40 20L45 15M40 20L45 25" stroke="#292524" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function BalconyStairsAccessIcon() {
  return (
    <svg width="72" height="54" viewBox="0 0 80 60" fill="none" aria-hidden="true">
      <rect x="20" y="4" width="20" height="30" stroke="#292524" strokeWidth="2.5" />
      <rect x="40" y="4" width="20" height="30" stroke="#292524" strokeWidth="2.5" />
      <path d="M8 19H30M30 19L25 14M30 19L25 24" stroke="#292524" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M72 19H50M50 19L55 14M50 19L55 24" stroke="#292524" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 36L22 41L18 41L18 46L14 46L14 51L10 51L10 56" stroke="#292524" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M58 36L58 41L62 41L62 46L66 46L66 51L70 51L70 56" stroke="#292524" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LegendItem({
  swatchClass,
  label,
  icon,
}: {
  swatchClass: string;
  label: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="inline-flex items-center gap-1.5 text-muted-foreground">
      <span
        className={cn(
          "inline-flex h-4 w-4 items-center justify-center border",
          swatchClass
        )}
      >
        {icon}
      </span>
      <span>{label}</span>
    </div>
  );
}
