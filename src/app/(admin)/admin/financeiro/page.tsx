import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getSchoolFinancialDashboardData } from "@/lib/queries/financial";
import { PageHeader } from "@/components/layout/page-header";
import { SchoolFinancialDashboard } from "@/components/financial/school-financial-dashboard";

export default async function SchoolFinancePage({
  searchParams,
}: {
  searchParams: Promise<{ competence?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await requirePermission("billing:view");
  const data = await getSchoolFinancialDashboardData(ctx.school.id, sp.competence);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financeiro Escolar"
        description="Consolidação de mensalidades, taxas de matrícula, eventos, figurinos, recebimentos e inadimplência."
      />

      {!data.available && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0008_financial_billing.sql</code> no
          Supabase SQL Editor para ativar o módulo Financeiro Escolar.
        </div>
      )}

      <SchoolFinancialDashboard
        summary={data.summary}
        competenceMonth={sp.competence ?? ""}
        canManage={hasPermission(ctx.user.role, "billing:manage")}
      />
    </div>
  );
}
