import { PortalChargesClient } from "@/components/portal/portal-charges-client";
import { requirePermission } from "@/lib/auth/session";
import { getPortalDataBundle } from "@/lib/queries/portal";

export const dynamic = "force-dynamic";

export default async function PortalCobrancasPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-tight">Cobranças</h1>
        <p className="text-sm text-muted-foreground">
          Consulte e pague mensalidades, matrículas, eventos e figurinos dos seus alunos.
        </p>
      </div>

      <PortalChargesClient
        charges={bundle.charges}
        activeProvider={bundle.activeOnlineProvider}
      />
    </div>
  );
}
