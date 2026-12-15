import Link from "next/link";
import { ArrowRight, Calendar, MapPin, Shield, Sparkles, Ticket } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { formatCents, formatDateBR, formatTimeBR } from "@/lib/formatters";
import { getOnlineSpectaclesCatalog } from "@/lib/queries/online-ticketing";
import { ONLINE_SALE_STAGE_META } from "@/lib/ticketing/online-catalog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PortalEspetaculosPage() {
  const ctx = await requirePermission("portal:view");
  const catalog = await getOnlineSpectaclesCatalog(ctx.school.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0b2454]">
            Espetáculos
          </h1>
          <p className="text-sm text-muted-foreground">
            Catálogo oficial de espetáculos e apresentações com disponibilidade em tempo real no
            mapa do teatro.
          </p>
        </div>
        <Button size="sm" variant="outline" asChild>
          <Link href="/portal/meus-ingressos">
            <Ticket className="h-4 w-4" /> Meus Ingressos
          </Link>
        </Button>
      </div>

      {catalog.shows.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Sparkles className="mx-auto mb-2 h-7 w-7 opacity-50" />
            Nenhum espetáculo programado no momento.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {catalog.shows.map((group) => {
            const stageMeta = ONLINE_SALE_STAGE_META[group.primary_stage];
            return (
              <Card key={group.group_key} className="border-blue-100 shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="font-serif text-xl text-[#0b2454]">
                          {group.title}
                        </CardTitle>
                        <Badge variant={stageMeta.variant}>{stageMeta.label}</Badge>
                      </div>
                      <CardDescription className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-blue-700" />
                          {group.venue_name}
                        </span>
                        {group.age_rating && (
                          <span className="inline-flex items-center gap-1">
                            <Shield className="h-3.5 w-3.5 text-blue-700" />
                            Classificação: {group.age_rating}
                          </span>
                        )}
                        {group.min_price_cents !== null && (
                          <span className="font-semibold text-[#1d4ed8]">
                            A partir de {formatCents(group.min_price_cents)}
                          </span>
                        )}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 text-xs">
                  {group.description && (
                    <p className="leading-relaxed text-muted-foreground">{group.description}</p>
                  )}

                  <div className="space-y-2">
                    {group.performances.map((perf) => {
                      const pMeta = ONLINE_SALE_STAGE_META[perf.effective_stage];
                      return (
                        <div
                          key={perf.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/30 p-3.5"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1 font-semibold text-sm text-[#0b2454]">
                                <Calendar className="h-3.5 w-3.5 text-blue-700" />
                                {formatDateBR(perf.event_date)} às {formatTimeBR(perf.event_time)}
                              </span>
                              {perf.performance_label && (
                                <Badge variant="outline">{perf.performance_label}</Badge>
                              )}
                              <Badge variant={pMeta.variant}>{pMeta.label}</Badge>
                            </div>
                            <p className="text-muted-foreground">
                              <strong>{perf.available_seats}</strong> de {perf.capacity} lugares
                              disponíveis · Limite de {perf.max_tickets_per_order} ingresso(s) por
                              pedido
                            </p>
                            {perf.sectors.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {perf.sectors.map((s) => (
                                  <Badge key={s.sector_id} variant="outline" className="bg-white">
                                    {s.sector_name}: {formatCents(s.price_cents)} ({s.available_count}{" "}
                                    liv.)
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </div>

                          <Button size="sm" asChild>
                            <Link href={`/portal/comprar-ingressos?evento=${perf.id}`}>
                              {pMeta.canSelectSeats ? "Abrir mapa e escolher lugares" : "Ver mapa"}
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
