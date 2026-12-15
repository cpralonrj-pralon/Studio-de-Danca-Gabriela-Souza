import { PageHeader } from "@/components/layout/page-header";
import { OnlinePaymentsManager } from "@/components/financial/online-payments-manager";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { getOnlinePaymentsOverview } from "@/lib/queries/online-payments";

export const dynamic = "force-dynamic";

export default async function PagamentosOnlinePage({
  searchParams,
}: {
  searchParams: Promise<{ chargeId?: string }>;
}) {
  const ctx = await requirePermission("billing:view");
  const { chargeId } = await searchParams;
  const overview = await getOnlinePaymentsOverview(ctx.school.id);
  const canManage = hasPermission(ctx.user.role, "billing:manage");
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pagamentos Online & Webhooks"
        description="Arquitetura independente de provedor para PIX (QR Code + Copia e Cola), Cartão, reconciliação e webhooks assinados."
      />
      <OnlinePaymentsManager
        overview={overview}
        appUrl={appUrl}
        canManage={canManage}
        initialChargeId={chargeId}
      />
    </div>
  );
}
