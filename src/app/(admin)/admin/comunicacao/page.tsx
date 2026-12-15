import { PageHeader } from "@/components/layout/page-header";
import { CommunicationsManager } from "@/components/communications/communications-manager";
import { hasPermission } from "@/lib/auth/permissions";
import { requireAuthenticatedContext } from "@/lib/auth/session";
import { getCommunicationsOverview } from "@/lib/queries/communications";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ComunicacaoPage() {
  const ctx = await requireAuthenticatedContext();
  const canView =
    hasPermission(ctx.user.role, "billing:view") ||
    hasPermission(ctx.user.role, "website:view") ||
    hasPermission(ctx.user.role, "students:manage");

  if (!canView) {
    redirect("/admin/dashboard");
  }

  const canManage =
    hasPermission(ctx.user.role, "billing:manage") ||
    hasPermission(ctx.user.role, "website:manage") ||
    ctx.user.role === "admin";

  const overview = await getCommunicationsOverview(ctx.school.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Comunicação Automatizada & Régua"
        description="Régua de cobrança (D-5, D0, D+3, D+7, D+15 e pós-pagamento), comunicados no Portal, E-mail e API oficial WhatsApp Business."
      />
      <CommunicationsManager overview={overview} canManage={canManage} />
    </div>
  );
}
