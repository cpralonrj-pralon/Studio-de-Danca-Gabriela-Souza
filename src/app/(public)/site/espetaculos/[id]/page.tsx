import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Info, MapPin, Shield } from "lucide-react";
import { LiveOnlineSeatMap } from "@/components/ticketing/live-online-seat-map";
import { formatDateBR, formatTimeBR } from "@/lib/formatters";
import { getOnlinePerformanceSeatMap } from "@/lib/queries/online-ticketing";
import { resolvePublicSchool } from "@/lib/queries/website";
import { ONLINE_SALE_STAGE_META } from "@/lib/ticketing/online-catalog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function SiteEspetaculoDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const school = await resolvePublicSchool();
  if (!school) notFound();

  const data = await getOnlinePerformanceSeatMap(school.id, id, null);
  if (!data.performance) notFound();

  const { performance, siblingPerformances, floors } = data;
  const stageMeta = ONLINE_SALE_STAGE_META[performance.effective_stage];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <Button variant="ghost" size="sm" asChild className="-ml-2 text-xs">
            <Link href="/site/espetaculos">
              <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Espetáculos
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-serif text-3xl font-bold text-[#0b2454]">
              {performance.show_title ?? performance.name}
            </h1>
            <Badge variant={stageMeta.variant}>{stageMeta.label}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1 font-medium">
              <CalendarDays className="h-3.5 w-3.5 text-blue-700" />
              {formatDateBR(performance.event_date)} às {formatTimeBR(performance.event_time)}
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-blue-700" />
              {performance.venue_name}
              {performance.venue_address ? ` — ${performance.venue_address}` : ""}
            </span>
            {performance.age_rating && (
              <span className="inline-flex items-center gap-1">
                <Shield className="h-3.5 w-3.5 text-blue-700" />
                Classificação: {performance.age_rating}
              </span>
            )}
          </div>
        </div>

        <Button asChild>
          <Link href={`/login?redirect=/portal/comprar-ingressos?evento=${performance.id}`}>
            Entrar no Portal para Comprar
          </Link>
        </Button>
      </div>

      {/* Seletor de múltiplas apresentações quando houver mais de uma sessão */}
      {siblingPerformances.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/40 p-3 text-xs">
          <span className="font-semibold text-[#0b2454]">Escolha a apresentação:</span>
          {siblingPerformances.map((sib) => (
            <Button
              key={sib.id}
              size="sm"
              variant={sib.id === performance.id ? "default" : "outline"}
              asChild
            >
              <Link href={`/site/espetaculos/${sib.id}`}>
                {sib.performance_label || `${formatDateBR(sib.event_date)} ${formatTimeBR(sib.event_time)}`}
              </Link>
            </Button>
          ))}
        </div>
      )}

      {(performance.description || performance.important_info) && (
        <Card className="border-blue-100 bg-white">
          <CardContent className="space-y-2 p-4 text-sm text-slate-700">
            {performance.description && <p>{performance.description}</p>}
            {performance.important_info && (
              <p className="flex items-start gap-2 rounded-lg bg-blue-50/70 p-3 text-xs text-blue-950">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                <span>{performance.important_info}</span>
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <LiveOnlineSeatMap
        key={performance.id}
        performance={performance}
        initialFloors={floors}
        mode="public"
      />
    </div>
  );
}
