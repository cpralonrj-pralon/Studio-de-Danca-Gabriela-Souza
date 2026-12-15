import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  TicketGateValidator,
  type GateEventOption,
  type GateValidationLogRow,
} from "@/components/box-office/ticket-gate-validator";

export const dynamic = "force-dynamic";

export default async function TicketGateValidationPage() {
  const ctx = await requirePermission("box_office:sell");
  const supabase = await createServerSupabaseClient();

  const [eventsRes, activeItemsRes, checkedInItemsRes, logsRes] = await Promise.all([
    supabase
      .from("events")
      .select("id, name, event_date, event_time, status")
      .eq("school_id", ctx.school.id)
      .order("event_date", { ascending: false })
      .limit(30),
    supabase
      .from("sale_items")
      .select("id, sale:sales!inner(school_id, status)", { count: "exact", head: true })
      .eq("status", "active")
      .eq("sale.school_id", ctx.school.id)
      .eq("sale.status", "confirmed"),
    supabase
      .from("sale_items")
      .select("id, sale:sales!inner(school_id, status)", { count: "exact", head: true })
      .eq("status", "active")
      .not("checked_in_at", "is", null)
      .eq("sale.school_id", ctx.school.id)
      .eq("sale.status", "confirmed"),
    supabase
      .from("ticket_validation_logs")
      .select("id, event_id, ticket_code_input, result, is_admin_override, override_reason, notes, created_at")
      .eq("school_id", ctx.school.id)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const events = (eventsRes.data ?? []) as GateEventOption[];
  const totalActiveTickets = activeItemsRes.count ?? 0;
  const checkedInTickets = checkedInItemsRes.count ?? 0;
  const pendingTickets = Math.max(0, totalActiveTickets - checkedInTickets);
  const migrationReady = !logsRes.error;
  const initialLogs = (logsRes.error ? [] : (logsRes.data ?? [])) as GateValidationLogRow[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0b2454]">
          Portaria &amp; Validação de Ingressos
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Controle de acesso em tempo real com verificação criptográfica de QR Code e proteção
          transacional contra reuso de ingresso.
        </p>
      </div>

      <TicketGateValidator
        events={events}
        initialLogs={initialLogs}
        stats={{ totalActiveTickets, checkedInTickets, pendingTickets }}
        isAdmin={ctx.user.role === "admin"}
        migrationReady={migrationReady}
      />
    </div>
  );
}
