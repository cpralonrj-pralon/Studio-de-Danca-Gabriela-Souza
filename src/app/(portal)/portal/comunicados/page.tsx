import { PortalNotificationsClient } from "@/components/portal/portal-notifications-client";
import { requirePermission } from "@/lib/auth/session";
import { getPortalDataBundle } from "@/lib/queries/portal";

export const dynamic = "force-dynamic";

export default async function PortalComunicadosPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-tight">Comunicados e Avisos</h1>
        <p className="text-sm text-muted-foreground">
          Comunicados oficiais de <strong>{ctx.school.name}</strong> e lembretes individuais.
        </p>
      </div>

      <PortalNotificationsClient notifications={bundle.notifications} />
    </div>
  );
}
