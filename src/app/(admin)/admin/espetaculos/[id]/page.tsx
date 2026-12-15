import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Grid2x2, Ticket } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getEventSeatMap } from "@/lib/queries/venue-and-events";
import type { EventRecord, Venue } from "@/types/domain";
import { PageHeader } from "@/components/layout/page-header";
import { EventForm } from "@/components/events/event-form";
import { EventOnlineSettingsCard } from "@/components/events/event-online-settings-card";
import { EventVirtualQueueConfigCard } from "@/components/events/event-virtual-queue-config-card";
import {
  EventPricingPanel,
  type EventSectorSummary,
} from "@/components/events/event-pricing-panel";
import { getEventVirtualQueueConfig } from "@/actions/virtual-queue.actions";
import { getOnlineSpectaclesCatalog } from "@/lib/queries/online-ticketing";
import type { OnlineSaleStage } from "@/types/domain";
import { Button } from "@/components/ui/button";

export default async function EventDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requirePermission("events:view");
  const canManage = hasPermission(ctx.user.role, "events:manage");
  const supabase = await createServerSupabaseClient();

  const [{ data: event }, { data: venues }, mapData, onlineCatalog, queueCfgRes] = await Promise.all([
    supabase
      .from("events")
      .select("*")
      .eq("id", id)
      .eq("school_id", ctx.school.id)
      .single(),
    supabase
      .from("venues")
      .select("*")
      .eq("school_id", ctx.school.id)
      .order("created_at", { ascending: true }),
    getEventSeatMap(id),
    getOnlineSpectaclesCatalog(ctx.school.id, { includeHidden: true }),
    getEventVirtualQueueConfig(id),
  ]);

  if (!event) {
    notFound();
  }

  const onlinePerf = onlineCatalog.performances.find((p) => p.id === id);

  const sectorSummaries: EventSectorSummary[] = [];
  for (const floor of mapData.floors) {
    for (const sector of floor.sectors) {
      const sectorSeats = floor.rows
        .flatMap((r) => r.seats)
        .filter((s) => s.sector_id === sector.id);
      if (sectorSeats.length > 0) {
        sectorSummaries.push({
          sector_id: sector.id,
          floor_name: floor.name,
          sector_name: sector.name,
          sector_color: sector.color,
          total_seats: sectorSeats.length,
          sold_seats: sectorSeats.filter((s) => s.status === "sold").length,
          current_price_cents: sectorSeats[0]?.price_cents ?? sector.default_price_cents,
        });
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={(event as EventRecord).name}
        description="Edição de informações do espetáculo, preços por setor e sincronização do estoque de assentos."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/admin/espetaculos">
                <ArrowLeft className="h-4 w-4" />
                Espetáculos
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/admin/mapa-assentos?eventId=${id}`}>
                <Grid2x2 className="h-4 w-4" />
                Ver Mapa
              </Link>
            </Button>
            {hasPermission(ctx.user.role, "box_office:sell") && (
              <Button asChild>
                <Link href={`/admin/bilheteria?eventId=${id}`}>
                  <Ticket className="h-4 w-4" />
                  Abrir Bilheteria
                </Link>
              </Button>
            )}
          </div>
        }
      />

      <EventPricingPanel eventId={id} sectors={sectorSummaries} canManage={canManage} />

      <EventOnlineSettingsCard
        eventId={id}
        canManage={canManage}
        migrationMissing={!onlineCatalog.migration0015Applied}
        initial={{
          show_title: onlinePerf?.show_title ?? "",
          performance_label: onlinePerf?.performance_label ?? "",
          cover_image_url: onlinePerf?.cover_image_url ?? "",
          age_rating: onlinePerf?.age_rating ?? "",
          important_info: onlinePerf?.important_info ?? "",
          online_sales_enabled: onlinePerf?.online_sales_enabled ?? true,
          public_sale_stage: (onlinePerf?.configured_stage ?? "open") as OnlineSaleStage,
          max_tickets_per_order: onlinePerf?.max_tickets_per_order ?? 6,
          reservation_duration_minutes: onlinePerf?.reservation_duration_minutes ?? 20,
        }}
      />

      <EventVirtualQueueConfigCard
        eventId={id}
        initialConfig={queueCfgRes.config}
        canManage={canManage}
        migrationMissing={!queueCfgRes.migration0017Applied}
      />

      {canManage && (
        <EventForm
          schoolName={ctx.school.name}
          venues={(venues ?? []) as Venue[]}
          event={event as EventRecord}
        />
      )}
    </div>
  );
}
