import { PortalReceiptsClient } from "@/components/portal/portal-receipts-client";
import { requirePermission } from "@/lib/auth/session";
import { getPortalDataBundle } from "@/lib/queries/portal";

export const dynamic = "force-dynamic";

export default async function PortalRecibosPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-tight">Recibos PDF</h1>
        <p className="text-sm text-muted-foreground">
          Todos os recibos de pagamento e documentos de estorno emitidos permanecem disponíveis
          para download.
        </p>
      </div>

      <PortalReceiptsClient receipts={bundle.receipts} />
    </div>
  );
}
