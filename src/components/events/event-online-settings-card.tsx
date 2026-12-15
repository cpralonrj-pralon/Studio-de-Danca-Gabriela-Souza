"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Globe, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { updateEventOnlineSettingsAction } from "@/actions/online-ticketing.actions";
import {
  ONLINE_SALE_STAGE_META,
  ONLINE_SALE_STAGES,
} from "@/lib/ticketing/online-catalog";
import type { OnlineSaleStage } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function EventOnlineSettingsCard({
  eventId,
  initial,
  canManage,
  migrationMissing,
}: {
  eventId: string;
  initial: {
    show_title: string;
    performance_label: string;
    cover_image_url: string;
    age_rating: string;
    important_info: string;
    online_sales_enabled: boolean;
    public_sale_stage: OnlineSaleStage;
    max_tickets_per_order: number;
    reservation_duration_minutes: number;
  };
  canManage: boolean;
  migrationMissing: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [showTitle, setShowTitle] = useState(initial.show_title);
  const [performanceLabel, setPerformanceLabel] = useState(initial.performance_label);
  const [coverImageUrl, setCoverImageUrl] = useState(initial.cover_image_url);
  const [ageRating, setAgeRating] = useState(initial.age_rating);
  const [importantInfo, setImportantInfo] = useState(initial.important_info);
  const [onlineEnabled, setOnlineEnabled] = useState(initial.online_sales_enabled);
  const [saleStage, setSaleStage] = useState<OnlineSaleStage>(initial.public_sale_stage);
  const [maxTickets, setMaxTickets] = useState(String(initial.max_tickets_per_order));
  const [reservationMinutes, setReservationMinutes] = useState(
    String(initial.reservation_duration_minutes)
  );

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateEventOnlineSettingsAction({
        event_id: eventId,
        show_title: showTitle,
        performance_label: performanceLabel,
        cover_image_url: coverImageUrl,
        age_rating: ageRating,
        important_info: importantInfo,
        online_sales_enabled: onlineEnabled,
        public_sale_stage: saleStage,
        max_tickets_per_order: Number(maxTickets) || 6,
        reservation_duration_minutes: Number(reservationMinutes) || 20,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      toast.success("Configurações de Bilheteria Online salvas com sucesso!");
      router.refresh();
    });
  }

  return (
    <Card className="border-blue-100">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base text-[#0b2454]">
          <Globe className="h-4 w-4 text-[#1d4ed8]" />
          Bilheteria Online, Múltiplas Apresentações & Catálogo
        </CardTitle>
        <CardDescription>
          Agrupe múltiplas sessões sob o mesmo espetáculo (usando o mesmo Título do Espetáculo),
          configure o status público da venda, classificação indicativa e limite de ingressos por
          compra.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {migrationMissing && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            Aplique <code>supabase/migrations/0015_online_ticketing_shows_and_map.sql</code> no
            Supabase SQL Editor para persistir estas configurações online.
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Espetáculo Agrupador (opcional — para múltiplas sessões)</Label>
              <Input
                value={showTitle}
                onChange={(e) => setShowTitle(e.target.value)}
                placeholder="Ex.: O Quebra-Nozes 2026"
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Rótulo desta Apresentação (opcional)</Label>
              <Input
                value={performanceLabel}
                onChange={(e) => setPerformanceLabel(e.target.value)}
                placeholder="Ex.: Sessão Sábado 19h · Elenco A"
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Status Público da Venda (8 estágios)</Label>
              <select
                value={saleStage}
                onChange={(e) => setSaleStage(e.target.value as OnlineSaleStage)}
                disabled={!canManage}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-2xs"
              >
                {ONLINE_SALE_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {ONLINE_SALE_STAGE_META[st].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label>Classificação Indicativa</Label>
              <Input
                value={ageRating}
                onChange={(e) => setAgeRating(e.target.value)}
                placeholder="Ex.: Livre"
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Limite de Ingressos por Pedido</Label>
              <Input
                type="number"
                min={1}
                max={20}
                value={maxTickets}
                onChange={(e) => setMaxTickets(e.target.value)}
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Duração da Reserva Online (minutos)</Label>
              <Input
                type="number"
                min={5}
                max={60}
                value={reservationMinutes}
                onChange={(e) => setReservationMinutes(e.target.value)}
                disabled={!canManage}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Imagem de Divulgação (URL opcional)</Label>
            <Input
              value={coverImageUrl}
              onChange={(e) => setCoverImageUrl(e.target.value)}
              placeholder="/images/... ou https://..."
              disabled={!canManage}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Informações Importantes para o Comprador</Label>
            <Textarea
              rows={2}
              value={importantInfo}
              onChange={(e) => setImportantInfo(e.target.value)}
              placeholder="Ex.: Abertura das portas 30 minutos antes. Crianças até 2 anos no colo não pagam."
              disabled={!canManage}
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={onlineEnabled}
              onChange={(e) => setOnlineEnabled(e.target.checked)}
              disabled={!canManage}
              className="h-4 w-4 rounded border-input"
            />
            Exibir esta apresentação no catálogo público e no Portal do Responsável
          </label>

          {canManage && (
            <div className="flex justify-end">
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Salvar configurações online
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
