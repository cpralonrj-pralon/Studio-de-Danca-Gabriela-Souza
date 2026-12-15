"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Save } from "lucide-react";
import { toast } from "sonner";
import {
  syncEventSeatsAction,
  updateEventSectorPriceAction,
} from "@/actions/events.actions";
import { formatCents, parseCurrencyInputToCents } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export interface EventSectorSummary {
  sector_id: string;
  floor_name: string;
  sector_name: string;
  sector_color: string;
  total_seats: number;
  sold_seats: number;
  current_price_cents: number;
}

export function EventPricingPanel({
  eventId,
  sectors,
  canManage,
}: {
  eventId: string;
  sectors: EventSectorSummary[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);
  const [savingSector, setSavingSector] = useState<string | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      sectors.map((s) => [s.sector_id, (s.current_price_cents / 100).toFixed(2).replace(".", ",")])
    )
  );

  async function handleSync() {
    setSyncing(true);
    const res = await syncEventSeatsAction(eventId);
    setSyncing(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao sincronizar assentos.");
      return;
    }
    toast.success(
      res.data?.inserted
        ? `${res.data.inserted} novo(s) assento(s) sincronizado(s) da planta!`
        : "Todos os assentos ativos da planta já estão vinculados a este espetáculo."
    );
    router.refresh();
  }

  async function handlePriceSave(sectorId: string) {
    setSavingSector(sectorId);
    const cents = parseCurrencyInputToCents(prices[sectorId] ?? "0");
    const res = await updateEventSectorPriceAction(eventId, sectorId, cents);
    setSavingSector(null);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao atualizar preço do setor.");
      return;
    }
    toast.success(`Preço atualizado para ${formatCents(cents)} nos assentos disponíveis/bloqueados.`);
    router.refresh();
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Estoque de Assentos e Preços por Setor</CardTitle>
          <CardDescription>
            Sincronize novos assentos cadastrados na planta do teatro e defina valores específicos
            para este espetáculo.
          </CardDescription>
        </div>
        {canManage && (
          <Button variant="outline" size="sm" onClick={handleSync} disabled={syncing}>
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            Sincronizar planta do teatro
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {sectors.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            Nenhum assento vinculado ainda. Configure as fileiras e assentos em{" "}
            <strong>Mapa de Assentos → Configurar Planta</strong> e clique em{" "}
            <strong>Sincronizar planta do teatro</strong>.
          </div>
        ) : (
          <div className="divide-y divide-border rounded-lg border border-border">
            {sectors.map((sec) => (
              <div
                key={sec.sector_id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3">
                  <span
                    className="h-3.5 w-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: sec.sector_color }}
                  />
                  <div>
                    <p className="text-sm font-medium">
                      {sec.floor_name} — {sec.sector_name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {sec.total_seats} assento(s) no espetáculo · {sec.sold_seats} vendido(s)
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">R$</span>
                    <Input
                      className="w-28 text-right"
                      disabled={!canManage}
                      value={prices[sec.sector_id] ?? "0,00"}
                      onChange={(e) =>
                        setPrices((prev) => ({ ...prev, [sec.sector_id]: e.target.value }))
                      }
                    />
                  </div>
                  {canManage && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={savingSector === sec.sector_id}
                      onClick={() => handlePriceSave(sec.sector_id)}
                    >
                      <Save className="h-3.5 w-3.5" />
                      Aplicar
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
