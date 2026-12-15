import Link from "next/link";
import { Ticket } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSalesList } from "@/lib/queries/sales";
import type { EventRecord } from "@/types/domain";
import { PageHeader } from "@/components/layout/page-header";
import { SalesManager } from "@/components/sales/sales-manager";
import { Button } from "@/components/ui/button";

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    eventId?: string;
    floorName?: string;
    paymentMethod?: string;
    dateFrom?: string;
    dateTo?: string;
  }>;
}) {
  const sp = await searchParams;
  const ctx = await requirePermission("sales:view");
  const supabase = await createServerSupabaseClient();

  const [sales, { data: events }, { data: floors }] = await Promise.all([
    getSalesList(ctx.school.id, {
      search: sp.search,
      eventId: sp.eventId,
      floorName: sp.floorName,
      paymentMethod: sp.paymentMethod,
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
        title="Controle de Vendas"
        description="Consulte pedidos realizados, reimprima comprovantes e gerencie cancelamentos com trilha de auditoria."
        actions={
          hasPermission(ctx.user.role, "box_office:sell") ? (
            <Button asChild>
              <Link href="/admin/bilheteria">
                <Ticket className="h-4 w-4" />
                Nova Venda
              </Link>
            </Button>
          ) : null
        }
      />

      <SalesManager
        sales={sales}
        events={(events ?? []) as EventRecord[]}
        floorOptions={floorOptions}
        canCancel={hasPermission(ctx.user.role, "sales:cancel")}
        initialFilters={{
          search: sp.search ?? "",
          eventId: sp.eventId ?? "",
          floorName: sp.floorName ?? "",
          paymentMethod: sp.paymentMethod ?? "",
          dateFrom: sp.dateFrom ?? "",
          dateTo: sp.dateTo ?? "",
        }}
      />
    </div>
  );
}
