"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Hourglass,
  Loader2,
  MapPin,
  PauseCircle,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { LiveOnlineSeatMap } from "@/components/ticketing/live-online-seat-map";
import type { CheckoutBuyerDefaults } from "@/components/ticketing/ticket-checkout-modal";
import { formatDateBR, formatDateTimeBR, formatTimeBR } from "@/lib/formatters";
import type { OnlinePerformanceCatalogItem } from "@/lib/ticketing/online-catalog";
import {
  computeQueuePollIntervalMs,
  QUEUE_UI_STATE_META,
  type VirtualQueueStatusPayload,
} from "@/lib/ticketing/queue-engine";
import {
  computeRemainingSeconds,
  computeServerClockOffsetMs,
  formatCountdownMMSS,
} from "@/lib/ticketing/reservation-helpers";
import type { MapFloorView } from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function VirtualQueueGate({
  performance,
  initialFloors,
  initialQueueStatus,
  whatsappUrl,
  buyerDefaults,
  onlineProviderSummary,
}: {
  performance: OnlinePerformanceCatalogItem;
  initialFloors: MapFloorView[];
  initialQueueStatus: VirtualQueueStatusPayload;
  whatsappUrl?: string | null;
  buyerDefaults?: CheckoutBuyerDefaults;
  onlineProviderSummary?: {
    active: boolean;
    pixEnabled: boolean;
    creditCardEnabled: boolean;
    maxInstallments: number;
  };
}) {
  const router = useRouter();
  const [queueStatus, setQueueStatus] = useState<VirtualQueueStatusPayload>(initialQueueStatus);
  const prevUiStateRef = useRef(initialQueueStatus.ui_state);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(() =>
    computeServerClockOffsetMs(initialQueueStatus.server_now)
  );
  const [countdownSecs, setCountdownSecs] = useState<number>(() => {
    const target =
      initialQueueStatus.ui_state === "waiting_room"
        ? initialQueueStatus.sales_open_at
        : initialQueueStatus.ui_state === "admitted"
          ? initialQueueStatus.admission_expires_at
          : null;
    if (!target) return 0;
    return computeRemainingSeconds(
      target,
      computeServerClockOffsetMs(initialQueueStatus.server_now)
    );
  });
  const [polling, setPolling] = useState(false);
  const consecutiveErrorsRef = useRef(0);

  const syncQueueFromServer = useCallback(async () => {
    setPolling(true);
    try {
      const res = await fetch(`/api/ticketing/queue/${performance.id}/status`, {
        cache: "no-store",
      });
      if (!res.ok) {
        consecutiveErrorsRef.current += 1;
        return;
      }
      const json = (await res.json()) as { ok?: boolean } & Partial<VirtualQueueStatusPayload>;
      if (!json.ok || !json.ui_state) {
        consecutiveErrorsRef.current += 1;
        return;
      }
      consecutiveErrorsRef.current = 0;
      const nextPayload: VirtualQueueStatusPayload = {
        queue_enabled: Boolean(json.queue_enabled),
        queue_id: json.queue_id ?? null,
        event_id: performance.id,
        ui_state: json.ui_state,
        entry_id: json.entry_id ?? null,
        admission_id: json.admission_id ?? null,
        assigned_position: json.assigned_position ?? null,
        ahead_count: json.ahead_count ?? null,
        estimated_wait_minutes: json.estimated_wait_minutes ?? null,
        sales_open_at: json.sales_open_at ?? null,
        sales_close_at: json.sales_close_at ?? null,
        admission_expires_at: json.admission_expires_at ?? null,
        is_paused: Boolean(json.is_paused),
        server_now: json.server_now ?? new Date().toISOString(),
      };
      const wasWaiting =
        prevUiStateRef.current === "waiting_room" ||
        prevUiStateRef.current === "queued" ||
        prevUiStateRef.current === "almost_your_turn";
      prevUiStateRef.current = nextPayload.ui_state;
      setQueueStatus(nextPayload);
      setClockOffsetMs(computeServerClockOffsetMs(nextPayload.server_now));
      if (wasWaiting && (nextPayload.ui_state === "admitted" || nextPayload.ui_state === "bypass")) {
        router.refresh();
      }
    } catch {
      consecutiveErrorsRef.current += 1;
    } finally {
      setPolling(false);
    }
  }, [performance.id, router]);

  // Polling controlado com jitter + backoff exponencial enquanto aguarda na sala/fila
  useEffect(() => {
    if (
      !queueStatus.queue_enabled ||
      queueStatus.ui_state === "bypass" ||
      queueStatus.ui_state === "admitted" ||
      queueStatus.ui_state === "sales_closed"
    ) {
      return;
    }

    const baseDelay = computeQueuePollIntervalMs(
      queueStatus.ui_state,
      consecutiveErrorsRef.current
    );
    const jitter = Math.floor(Math.random() * 1500);
    const timeoutId = setTimeout(() => {
      void syncQueueFromServer();
    }, baseDelay + jitter);

    const handleOnline = () => {
      void syncQueueFromServer();
    };
    window.addEventListener("online", handleOnline);

    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener("online", handleOnline);
    };
  }, [queueStatus, syncQueueFromServer]);

  // Cronômetro 1s para abertura da sala de espera ou validade da admissão
  useEffect(() => {
    const targetIso =
      queueStatus.ui_state === "waiting_room"
        ? queueStatus.sales_open_at
        : queueStatus.ui_state === "admitted"
          ? queueStatus.admission_expires_at
          : null;

    if (!targetIso) return;

    const tick = () => {
      const secs = computeRemainingSeconds(targetIso, clockOffsetMs);
      setCountdownSecs(secs);
      if (secs <= 0 && queueStatus.ui_state === "waiting_room") {
        void syncQueueFromServer();
      }
    };

    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [queueStatus.ui_state, queueStatus.sales_open_at, queueStatus.admission_expires_at, clockOffsetMs, syncQueueFromServer]);

  // Acesso liberado (fila desativada ou comprador admitido) -> renderiza o Mapa Interativo
  if (!queueStatus.queue_enabled || queueStatus.ui_state === "bypass" || queueStatus.ui_state === "admitted") {
    // Se a página foi carregada inicialmente durante a sala de espera (antes de 00:00),
    // o prop SSR `performance.effective_stage` ainda estava como "waiting_room" / "awaiting_open".
    // Como o servidor acabou de admitir o comprador, liberamos a seleção imediatamente sem exigir F5!
    const effectivePerformance =
      queueStatus.ui_state === "admitted" &&
      (performance.effective_stage === "waiting_room" ||
        performance.effective_stage === "awaiting_open")
        ? { ...performance, effective_stage: "open" as const }
        : performance;

    return (
      <div className="space-y-4">
        {queueStatus.queue_enabled && queueStatus.ui_state === "admitted" && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-950">
            <span className="inline-flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              Acesso liberado pela Fila Virtual! Você já pode escolher seus lugares no mapa.
            </span>
            {queueStatus.admission_expires_at && (
              <Badge variant="success" className="font-mono tabular-nums">
                Janela de acesso: {formatCountdownMMSS(countdownSecs)}
              </Badge>
            )}
          </div>
        )}

        <LiveOnlineSeatMap
          key={effectivePerformance.id}
          performance={effectivePerformance}
          initialFloors={initialFloors}
          mode="portal"
          whatsappUrl={whatsappUrl}
          buyerDefaults={buyerDefaults}
          onlineProviderSummary={onlineProviderSummary}
        />
      </div>
    );
  }

  // Sala de Espera / Fila Virtual / Expirado / Encerrado (ZERO conexão Realtime aberta ainda!)
  const meta = QUEUE_UI_STATE_META[queueStatus.ui_state];

  return (
    <Card className="mx-auto max-w-3xl overflow-hidden border-blue-200 bg-white shadow-md">
      <div className="bg-gradient-to-r from-[#0b2454] to-[#1d4ed8] p-6 text-white">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <Badge className="bg-white/15 text-white hover:bg-white/20">{meta.label}</Badge>
            <h2 className="font-serif text-2xl font-bold">
              {performance.show_title ?? performance.name}
            </h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-blue-100">
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {formatDateBR(performance.event_date)} às {formatTimeBR(performance.event_time)}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {performance.venue_name}
              </span>
            </div>
          </div>
          <ShieldCheck className="h-9 w-9 shrink-0 text-blue-200" />
        </div>
      </div>

      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg text-[#0b2454]">
          <Hourglass className="h-5 w-5 text-[#1d4ed8]" />
          {queueStatus.ui_state === "waiting_room"
            ? "Sala de Espera Oficial"
            : queueStatus.ui_state === "almost_your_turn"
              ? "Falta muito pouco para a sua vez!"
              : queueStatus.ui_state === "expired"
                ? "Seu tempo de acesso expirou"
                : queueStatus.ui_state === "sales_closed"
                  ? "Vendas encerradas"
                  : "Você está na Fila Virtual"}
        </CardTitle>
        <CardDescription className="text-sm leading-relaxed text-slate-600">
          {meta.description}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {queueStatus.is_paused && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-950">
            <PauseCircle className="h-4 w-4 shrink-0 text-amber-700" />
            A liberação de novos lotes está temporariamente pausada pela administração. Sua posição
            permanece garantida.
          </div>
        )}

        {/* Contagem regressiva da Sala de Espera */}
        {queueStatus.ui_state === "waiting_room" && queueStatus.sales_open_at && (
          <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-5 text-center space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-blue-800">
              Abertura das vendas em
            </p>
            <p className="font-mono text-4xl font-extrabold text-[#0b2454] tabular-nums">
              {formatCountdownMMSS(countdownSecs)}
            </p>
            <p className="text-xs text-slate-600">
              Horário oficial de abertura: {formatDateTimeBR(queueStatus.sales_open_at)}
            </p>
          </div>
        )}

        {/* Posição e estimativa na Fila */}
        {(queueStatus.ui_state === "queued" || queueStatus.ui_state === "almost_your_turn") && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-center">
              <p className="text-xs text-slate-600">Sua posição</p>
              <p className="mt-1 font-mono text-3xl font-extrabold text-[#0b2454] tabular-nums">
                #{queueStatus.assigned_position ?? "—"}
              </p>
            </div>
            <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-center">
              <p className="flex items-center justify-center gap-1 text-xs text-slate-600">
                <Users className="h-3.5 w-3.5 text-blue-700" /> À sua frente
              </p>
              <p className="mt-1 font-mono text-3xl font-extrabold text-[#1d4ed8] tabular-nums">
                {queueStatus.ahead_count ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-center">
              <p className="flex items-center justify-center gap-1 text-xs text-slate-600">
                <Clock className="h-3.5 w-3.5 text-blue-700" /> Estimativa
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-[#0b2454] tabular-nums">
                {queueStatus.estimated_wait_minutes
                  ? `~${queueStatus.estimated_wait_minutes} min`
                  : "Em breve"}
              </p>
            </div>
          </div>
        )}

        {/* Orientações de transparência da fila */}
        <div className="rounded-xl border bg-slate-50 p-4 text-xs text-slate-600 space-y-1.5">
          <p className="font-semibold text-slate-800">Como funciona a Fila Virtual:</p>
          <ul className="list-disc space-y-1 pl-4">
            <li>
              Todos que entram na sala de espera antes da abertura participam de um sorteio
              criptográfico auditável — atualizar a página não dá vantagem.
            </li>
            <li>
              Quem entra após o horário de abertura recebe posição ao final da fila, sem alterar
              quem já está aguardando.
            </li>
            <li>
              Se sua internet oscilar, sua posição é preservada automaticamente pelo servidor ao
              reconectar.
            </li>
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            {polling ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1d4ed8]" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-[#1d4ed8]" />
            )}
            {queueStatus.ui_state === "sales_closed"
              ? "Fila encerrada."
              : "Atualização automática ativa."}
          </span>

          {queueStatus.ui_state === "expired" && (
            <Button size="sm" onClick={() => void syncQueueFromServer()} disabled={polling}>
              Entrar novamente na fila
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
