import { hasPermission } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { getTicketingOperationsDashboard } from "@/lib/queries/ticketing-admin-ops";
import { TicketingOperationsClient } from "@/components/box-office/ticketing-operations-client";

export const dynamic = "force-dynamic";

export default async function TicketingOperationsPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string }>;
}) {
  const ctx = await requirePermission("events:view");
  const { eventId } = await searchParams;

  const data = await getTicketingOperationsDashboard(ctx.school.id, eventId ?? null);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0b2454]">
          Painel Operacional da Bilheteria &amp; Fila Virtual
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Monitoramento ao vivo de vendas, ocupação por setor, reservas de 20 minutos, fila virtual,
          pagamentos online e ações auditadas de inventário.
        </p>
      </div>

      <TicketingOperationsClient
        key={data.selectedEvent?.id ?? "empty"}
        data={data}
        canManageEvents={hasPermission(ctx.user.role, "events:manage")}
        canManageVenue={hasPermission(ctx.user.role, "venue:manage")}
        canSellBoxOffice={hasPermission(ctx.user.role, "box_office:sell")}
        canCancelSales={hasPermission(ctx.user.role, "sales:cancel")}
      />
    </div>
  );
}
