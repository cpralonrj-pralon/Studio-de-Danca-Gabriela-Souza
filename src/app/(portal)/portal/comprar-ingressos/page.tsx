import Link from "next/link";
import { Calendar, Info, MapPin, Shield, ShoppingCart, Ticket } from "lucide-react";
import { joinOrSyncVirtualQueue } from "@/actions/virtual-queue.actions";
import { VirtualQueueGate } from "@/components/ticketing/virtual-queue-gate";
import { requirePermission } from "@/lib/auth/session";
import { formatDateBR, formatTimeBR } from "@/lib/formatters";
import { getPortalDataBundle } from "@/lib/queries/portal";
import {
  getOnlinePerformanceSeatMap,
  getOnlineSpectaclesCatalog,
} from "@/lib/queries/online-ticketing";
import { ONLINE_SALE_STAGE_META } from "@/lib/ticketing/online-catalog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PortalComprarIngressosPage({
  searchParams,
}: {
  searchParams: Promise<{ evento?: string }>;
}) {
  const ctx = await requirePermission("portal:view");
  const { evento } = await searchParams;
  const [catalog, portalBundle] = await Promise.all([
    getOnlineSpectaclesCatalog(ctx.school.id),
    getPortalDataBundle(ctx.user.id, ctx.school.id),
  ]);

  const selectedPerf =
    catalog.performances.find((p) => p.id === evento) ??
    catalog.performances.find((p) => p.effective_stage === "open") ??
    catalog.performances[0] ??
    null;

  const [seatMapBundle, initialQueueStatus] = selectedPerf
    ? await Promise.all([
        getOnlinePerformanceSeatMap(ctx.school.id, selectedPerf.id, ctx.user.id),
        joinOrSyncVirtualQueue(selectedPerf.id, { setCookies: false }),
      ])
    : [null, null];

  const waDigits = (ctx.school.phone ?? "").replace(/\D/g, "");
  const whatsappUrl =
    waDigits.length >= 10
      ? `https://wa.me/${waDigits.startsWith("55") ? waDigits : `55${waDigits}`}?text=${encodeURIComponent(
          `Olá! Sou responsável cadastrado no Portal (${ctx.user.full_name}) e gostaria de reservar ingressos para ${selectedPerf?.name ?? ""} (${ctx.school.name})`
        )}`
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0b2454]">
            Comprar Ingressos — Mapa Interativo
          </h1>
          <p className="text-sm text-muted-foreground">
            Inventário único compartilhado em tempo real com a bilheteria presencial da escola.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/portal/espetaculos">Ver catálogo</Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/portal/meus-ingressos">
              <Ticket className="h-4 w-4" /> Meus Ingressos
            </Link>
          </Button>
        </div>
      </div>

      {!selectedPerf || !seatMapBundle?.performance ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <ShoppingCart className="mx-auto mb-2 h-7 w-7 opacity-50" />
            Nenhum espetáculo disponível para compra online no momento.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Seletor de apresentações */}
          {catalog.performances.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-white p-3 text-xs">
              <span className="font-semibold text-[#0b2454]">Apresentação:</span>
              {catalog.performances.map((perf) => (
                <Button
                  key={perf.id}
                  size="sm"
                  variant={perf.id === selectedPerf.id ? "default" : "outline"}
                  asChild
                >
                  <Link href={`/portal/comprar-ingressos?evento=${perf.id}`}>
                    {perf.show_title ?? perf.name} · {formatDateBR(perf.event_date)}{" "}
                    {formatTimeBR(perf.event_time)}
                  </Link>
                </Button>
              ))}
            </div>
          )}

          {/* Cabeçalho da apresentação ativa */}
          {(() => {
            const perf = seatMapBundle.performance;
            const stageMeta = ONLINE_SALE_STAGE_META[perf.effective_stage];
            return (
              <Card className="border-blue-100 bg-white">
                <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-serif text-xl font-bold text-[#0b2454]">
                        {perf.show_title ?? perf.name}
                      </h2>
                      {perf.performance_label && (
                        <Badge variant="outline">{perf.performance_label}</Badge>
                      )}
                      <Badge variant={stageMeta.variant}>{stageMeta.label}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5 text-blue-700" />
                        {formatDateBR(perf.event_date)} às {formatTimeBR(perf.event_time)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-blue-700" />
                        {perf.venue_name}
                      </span>
                      {perf.age_rating && (
                        <span className="inline-flex items-center gap-1">
                          <Shield className="h-3.5 w-3.5 text-blue-700" />
                          Classificação: {perf.age_rating}
                        </span>
                      )}
                    </div>
                    {perf.important_info && (
                      <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-blue-900">
                        <Info className="h-3.5 w-3.5 text-blue-700" />
                        {perf.important_info}
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })()}

          {/* Gate de Fila Virtual + Mapa Interativo Oficial (1º Piso 380 + 2º Piso 152) */}
          {initialQueueStatus && (
            <VirtualQueueGate
              key={seatMapBundle.performance.id}
              performance={seatMapBundle.performance}
              initialFloors={seatMapBundle.floors}
              initialQueueStatus={initialQueueStatus}
              whatsappUrl={whatsappUrl}
              buyerDefaults={{
                name: portalBundle.guardian?.full_name ?? ctx.user.full_name,
                email: portalBundle.guardian?.email ?? ctx.user.email,
                phone: portalBundle.guardian?.whatsapp ?? portalBundle.guardian?.phone ?? "",
                cpf: portalBundle.guardian?.cpf ?? "",
              }}
              onlineProviderSummary={{
                active: Boolean(portalBundle.activeOnlineProvider?.is_active),
                pixEnabled: portalBundle.activeOnlineProvider?.pix_enabled ?? true,
                creditCardEnabled: portalBundle.activeOnlineProvider?.credit_card_enabled ?? true,
                maxInstallments: portalBundle.activeOnlineProvider?.max_installments ?? 3,
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
