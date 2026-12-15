import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin, Shield, Ticket } from "lucide-react";
import { formatCents, formatDateBR, formatTimeBR } from "@/lib/formatters";
import { getOnlineSpectaclesCatalog } from "@/lib/queries/online-ticketing";
import { resolvePublicSchool } from "@/lib/queries/website";
import { ONLINE_SALE_STAGE_META } from "@/lib/ticketing/online-catalog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function SiteEspetaculosPage() {
  const school = await resolvePublicSchool();
  if (!school) return null;

  const catalog = await getOnlineSpectaclesCatalog(school.id);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">
            Temporada Cultural · Bilheteria Oficial
          </p>
          <h1 className="font-serif text-3xl font-bold text-[#0b2454]">Espetáculos</h1>
          <p className="text-sm text-slate-600">
            Confira as apresentações, disponibilidade real de lugares no teatro e tabela de valores
            por setor.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/login?redirect=/portal/comprar-ingressos">
            <Ticket className="h-4 w-4" /> Entrar no Portal para Comprar
          </Link>
        </Button>
      </div>

      {catalog.shows.length === 0 ? (
        <Card className="border-blue-100 bg-white">
          <CardContent className="py-12 text-center text-sm text-slate-500">
            Nenhum espetáculo publicado no momento.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {catalog.shows.map((group) => {
            const stageMeta = ONLINE_SALE_STAGE_META[group.primary_stage];
            return (
              <Card key={group.group_key} className="overflow-hidden border-blue-100 bg-white shadow-sm">
                <div className="grid md:grid-cols-3">
                  <div className="relative flex min-h-[200px] items-center justify-center bg-gradient-to-br from-[#0b2454] to-[#1d4ed8] p-6 text-white">
                    {group.cover_image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={group.cover_image_url}
                        alt={group.title}
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                    ) : (
                      <div className="text-center space-y-2">
                        <Ticket className="mx-auto h-10 w-10 text-blue-200" />
                        <p className="font-serif text-lg font-bold">{group.title}</p>
                        <p className="text-xs text-blue-200">{group.venue_name}</p>
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-2">
                    <CardHeader className="pb-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <CardTitle className="font-serif text-2xl text-[#0b2454]">
                              {group.title}
                            </CardTitle>
                            <Badge variant={stageMeta.variant}>{stageMeta.label}</Badge>
                          </div>
                          <CardDescription className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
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

                    <CardContent className="space-y-4">
                      {group.description && (
                        <p className="text-sm leading-relaxed text-slate-600">{group.description}</p>
                      )}

                      {/* Lista de apresentações (suporta 1 ou múltiplas sessões com inventário próprio) */}
                      <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {group.performances.length > 1
                            ? `Apresentações disponíveis (${group.performances.length})`
                            : "Data e disponibilidade"}
                        </p>
                        {group.performances.map((perf) => {
                          const pMeta = ONLINE_SALE_STAGE_META[perf.effective_stage];
                          return (
                            <div
                              key={perf.id}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/30 p-3 text-xs"
                            >
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-1 font-semibold text-[#0b2454]">
                                    <CalendarDays className="h-3.5 w-3.5 text-blue-700" />
                                    {formatDateBR(perf.event_date)} às {formatTimeBR(perf.event_time)}
                                  </span>
                                  {perf.performance_label && (
                                    <Badge variant="outline">{perf.performance_label}</Badge>
                                  )}
                                  <Badge variant={pMeta.variant}>{pMeta.label}</Badge>
                                </div>
                                <p className="text-slate-600">
                                  {perf.available_seats} de {perf.capacity} lugares disponíveis
                                  {perf.sectors.length > 0
                                    ? ` · Setores: ${perf.sectors
                                        .map((s) => `${s.sector_name} (${formatCents(s.price_cents)})`)
                                        .join(" / ")}`
                                    : ""}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <Button size="sm" variant="outline" asChild>
                                  <Link href={`/site/espetaculos/${perf.id}`}>
                                    Ver mapa de assentos
                                  </Link>
                                </Button>
                                {pMeta.canSelectSeats && (
                                  <Button size="sm" asChild>
                                    <Link href={`/login?redirect=/portal/comprar-ingressos?evento=${perf.id}`}>
                                      Comprar
                                      <ArrowRight className="h-3.5 w-3.5" />
                                    </Link>
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </CardContent>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
