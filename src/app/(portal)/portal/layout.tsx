import { PortalShell } from "@/components/portal/portal-shell";
import { requirePermission } from "@/lib/auth/session";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePermission("portal:view");
  return (
    <PortalShell user={ctx.user} school={ctx.school}>
      {children}
    </PortalShell>
  );
}
