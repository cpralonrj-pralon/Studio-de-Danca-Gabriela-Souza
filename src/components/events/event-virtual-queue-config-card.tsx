"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Loader2,
  PauseCircle,
  PlayCircle,
  Save,
  Send,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  configureVirtualQueueAction,
  toggleVirtualQueuePauseAction,
  triggerManualQueueBatchAction,
} from "@/actions/virtual-queue.actions";
import type { VirtualQueueConfigRecord } from "@/lib/ticketing/queue-engine";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function toDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function EventVirtualQueueConfigCard({
  eventId,
  initialConfig,
  canManage,
  migrationMissing,
}: {
  eventId: string;
  initialConfig: VirtualQueueConfigRecord | null;
  canManage: boolean;
  migrationMissing: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [isEnabled, setIsEnabled] = useState(Boolean(initialConfig?.is_enabled));
  const [waitingMinutes, setWaitingMinutes] = useState(
    String(initialConfig?.waiting_room_minutes_before ?? 30)
  );
  const [salesOpenAt, setSalesOpenAt] = useState(toDatetimeLocal(initialConfig?.sales_open_at));
  const [salesCloseAt, setSalesCloseAt] = useState(toDatetimeLocal(initialConfig?.sales_close_at));
  const [batchSize, setBatchSize] = useState(String(initialConfig?.batch_size ?? 25));
  const [maxConcurrent, setMaxConcurrent] = useState(
    String(initialConfig?.max_concurrent_buyers ?? 50)
  );
  const [admissionTtl, setAdmissionTtl] = useState(
    String(initialConfig?.admission_ttl_minutes ?? 25)
  );
  const [maxTickets, setMaxTickets] = useState(
    String(initialConfig?.max_tickets_per_purchase ?? 6)
  );
  const [requireAuth, setRequireAuth] = useState(initialConfig?.require_auth ?? true);
  const [isPaused, setIsPaused] = useState(Boolean(initialConfig?.is_paused));

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await configureVirtualQueueAction({
        event_id: eventId,
        is_enabled: isEnabled,
        waiting_room_minutes_before: Number(waitingMinutes) || 30,
        sales_open_at: salesOpenAt ? new Date(salesOpenAt).toISOString() : null,
        sales_close_at: salesCloseAt ? new Date(salesCloseAt).toISOString() : null,
        batch_size: Number(batchSize) || 25,
        max_concurrent_buyers: Number(maxConcurrent) || 50,
        admission_ttl_minutes: Number(admissionTtl) || 25,
        max_tickets_per_purchase: Number(maxTickets) || 6,
        require_auth: requireAuth,
        is_paused: isPaused,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      toast.success("Configuração da Fila Virtual salva com auditoria!");
      router.refresh();
    });
  }

  function handleReleaseBatch() {
    startTransition(async () => {
      const res = await triggerManualQueueBatchAction(eventId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.data.admittedCount > 0
          ? `Lote liberado: ${res.data.admittedCount} comprador(es) admitido(s)!`
          : "Nenhum comprador aguardando ou capacidade simultânea atingida."
      );
      router.refresh();
    });
  }

  function handleTogglePause() {
    const nextPaused = !isPaused;
    startTransition(async () => {
      const res = await toggleVirtualQueuePauseAction(eventId, nextPaused);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setIsPaused(nextPaused);
      toast.info(nextPaused ? "Fila virtual pausada." : "Fila virtual retomada.");
      router.refresh();
    });
  }

  return (
    <Card className="border-blue-100">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base text-[#0b2454]">
              <Users className="h-4 w-4 text-[#1d4ed8]" />
              Fila Virtual & Sala de Espera (Controle de Pico)
            </CardTitle>
            <CardDescription>
              Organize a entrada dos compradores com sala de espera (padrão 30 min antes), sorteio
              auditável na abertura, FIFO após abertura e liberação gradual por capacidade.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={isEnabled ? "success" : "secondary"}>
              {isEnabled ? "Fila ativa" : "Fila desativada"}
            </Badge>
            {isEnabled && isPaused && <Badge variant="warning">Pausada</Badge>}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {migrationMissing && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            Aplique <code>supabase/migrations/0017_virtual_queue_engine.sql</code> no Supabase SQL
            Editor para ativar a Fila Virtual.
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <label className="flex items-center gap-2 text-xs font-semibold text-[#0b2454]">
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              disabled={!canManage}
              className="h-4 w-4 rounded border-input"
            />
            Ativar Fila Virtual e Sala de Espera para esta apresentação
          </label>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Data/Hora de Abertura das Vendas</Label>
              <Input
                type="datetime-local"
                value={salesOpenAt}
                onChange={(e) => setSalesOpenAt(e.target.value)}
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Data/Hora de Fechamento (opcional)</Label>
              <Input
                type="datetime-local"
                value={salesCloseAt}
                onChange={(e) => setSalesCloseAt(e.target.value)}
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Antecedência da Sala de Espera (min)</Label>
              <Input
                type="number"
                min={5}
                max={180}
                value={waitingMinutes}
                onChange={(e) => setWaitingMinutes(e.target.value)}
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Compradores liberados por lote</Label>
              <Input
                type="number"
                min={1}
                max={500}
                value={batchSize}
                onChange={(e) => setBatchSize(e.target.value)}
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Capacidade simultânea da bilheteria</Label>
              <Input
                type="number"
                min={1}
                max={1000}
                value={maxConcurrent}
                onChange={(e) => setMaxConcurrent(e.target.value)}
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Validade do acesso liberado (min)</Label>
              <Input
                type="number"
                min={5}
                max={90}
                value={admissionTtl}
                onChange={(e) => setAdmissionTtl(e.target.value)}
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Limite de ingressos por compra</Label>
              <Input
                type="number"
                min={1}
                max={20}
                value={maxTickets}
                onChange={(e) => setMaxTickets(e.target.value)}
                disabled={!canManage}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={requireAuth}
              onChange={(e) => setRequireAuth(e.target.checked)}
              disabled={!canManage}
              className="h-4 w-4 rounded border-input"
            />
            Exigir usuário autenticado (recomendado para prevenção de fraude)
          </label>

          {canManage && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <div className="flex flex-wrap items-center gap-2">
                {initialConfig?.is_enabled && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isPending}
                      onClick={handleReleaseBatch}
                    >
                      <Send className="h-3.5 w-3.5" />
                      Liberar próximo lote
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isPending}
                      onClick={handleTogglePause}
                    >
                      {isPaused ? (
                        <PlayCircle className="h-3.5 w-3.5" />
                      ) : (
                        <PauseCircle className="h-3.5 w-3.5" />
                      )}
                      {isPaused ? "Retomar fila" : "Pausar admissões"}
                    </Button>
                  </>
                )}
              </div>

              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Salvar fila virtual
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
