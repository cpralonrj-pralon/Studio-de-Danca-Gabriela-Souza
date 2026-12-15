import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/layout/page-header";
import { CustomersManager, type CustomerRow } from "@/components/customers/customers-manager";

export default async function CustomersPage() {
  const ctx = await requirePermission("customers:view");
  const supabase = await createServerSupabaseClient();

  const [{ data: customers }, { data: sales }] = await Promise.all([
    supabase
      .from("customers")
      .select("*")
      .eq("school_id", ctx.school.id)
      .order("full_name", { ascending: true }),
    supabase
      .from("sales")
      .select("customer_id, total_cents, status")
      .eq("school_id", ctx.school.id)
      .eq("status", "confirmed"),
  ]);

  const statsMap = new Map<string, { count: number; total: number }>();
  for (const s of sales ?? []) {
    if (!s.customer_id) continue;
    const prev = statsMap.get(s.customer_id) ?? { count: 0, total: 0 };
    prev.count += 1;
    prev.total += s.total_cents;
    statsMap.set(s.customer_id, prev);
  }

  const rows: CustomerRow[] = (customers ?? []).map((c) => {
    const st = statsMap.get(c.id) ?? { count: 0, total: 0 };
    return {
      id: c.id,
      full_name: c.full_name,
      phone: c.phone,
      email: c.email,
      notes: c.notes,
      orders_count: st.count,
      total_spent_cents: st.total,
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description="Compradores identificados nas vendas presenciais e histórico de compras."
      />
      <CustomersManager
        customers={rows}
        canManage={hasPermission(ctx.user.role, "customers:manage")}
      />
    </div>
  );
}
