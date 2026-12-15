import Link from "next/link";
import { Settings2, Ticket } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getEventSeatMap } from "@/lib/queries/venue-and-events";
import type { EventRecord } from "@/types/domain";
import { PageHeader } from "@/components/layout/page-header";
import { SeatMapExplorer } from "@/components/seat-map/seat-map-explorer";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default async function SeatMapPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string }>;
}) {
  const { eventId } = await searchParams;
  const ctx = await requirePermission("venue:view");
  const canManageVenue = hasPermission(ctx.user.role, "venue:manage");
  const supabase = await createServerSupabaseClient();

  const { data: events } = await supabase
    .from("events")
    .select("*")
    .eq("school_id", ctx.school.id)
    .order("event_date", { ascending: false });

  const eventList = (events ?? []) as EventRecord[];
  const activeEvent =
    eventList.find((e) => e.id === eventId) ??
    eventList.find((e) => e.status === "open") ??
    eventList[0] ??
    null;

  const mapData = activeEvent
    ? await getEventSeatMap(activeEvent.id)
    : { event: null, floors: [] };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Mapa de Assentos"
        description="Visualize a ocupação real por piso, setor e fileira, ou configure a planta estrutural do teatro."
        actions={
          <div className="flex flex-wrap gap-2">
            {activeEvent && hasPermission(ctx.user.role, "box_office:sell") && (
              <Button variant="outline" asChild>
                <Link href={`/admin/bilheteria?eventId=${activeEvent.id}`}>
                  <Ticket className="h-4 w-4" />
                  Ir para Bilheteria
                </Link>
              </Button>
            )}
            {canManageVenue && (
              <Button asChild>
                <Link href="/admin/mapa-assentos/configurar">
                  <Settings2 className="h-4 w-4" />
                  Configurar Planta do Teatro
                </Link>
              </Button>
            )}
          </div>
        }
      />

      {eventList.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <p className="font-medium">Nenhum espetáculo disponível para exibir o mapa</p>
            <p className="text-sm text-muted-foreground">
              Configure a planta do Teatro Bangu Shopping e cadastre um espetáculo para visualizar
              o mapa interativo.
            </p>
            {canManageVenue && (
              <div className="flex justify-center gap-2 pt-2">
                <Button asChild>
                  <Link href="/admin/mapa-assentos/configurar">Configurar Planta</Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/admin/espetaculos/novo">Cadastrar Espetáculo</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <SeatMapExplorer
          key={activeEvent?.id ?? "empty"}
          events={eventList}
          selectedEvent={activeEvent}
          floors={mapData.floors}
          canManage={canManageVenue}
        />
      )}
    </div>
  );
}
