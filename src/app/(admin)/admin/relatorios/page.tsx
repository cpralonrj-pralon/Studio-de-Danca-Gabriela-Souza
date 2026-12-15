import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSalesList } from "@/lib/queries/sales";
import type { EventRecord } from "@/types/domain";
import { PageHeader } from "@/components/layout/page-header";
import { ReportsView } from "@/components/reports/reports-view";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    eventId?: string;
    floorName?: string;
    paymentMethod?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
  }>;
}) {
  const sp = await searchParams;
  const ctx = await requirePermission("reports:view");
  const supabase = await createServerSupabaseClient();

  const [sales, { data: events }, { data: floors }] = await Promise.all([
    getSalesList(ctx.school.id, {
      eventId: sp.eventId,
      floorName: sp.floorName,
      paymentMethod: sp.paymentMethod,
      status: sp.status,
      dateFrom: sp.dateFrom,
      dateTo: sp.dateTo,
    }),
    supabase
      .from("events")
      .select("*")
      .eq("school_id", ctx.school.id)
      .order("event_date", { ascending: false }),
    supabase.from("venue_floors").select("name").order("display_order", { ascending: true }),
  ]);

  const floorOptions = Array.from(new Set((floors ?? []).map((f) => f.name)));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Relatórios"
        description="Filtre vendas por espetáculo, piso, período ou forma de pagamento e exporte para Excel (CSV) ou impressão."
      />
      <ReportsView
        sales={sales}
        events={(events ?? []) as EventRecord[]}
        floorOptions={floorOptions}
        initialFilters={{
          eventId: sp.eventId ?? "",
          floorName: sp.floorName ?? "",
          paymentMethod: sp.paymentMethod ?? "",
          status: sp.status ?? "",
          dateFrom: sp.dateFrom ?? "",
          dateTo: sp.dateTo ?? "",
        }}
      />
    </div>
  );
}
