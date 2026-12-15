import { redirect } from "next/navigation";
import { requireAuthenticatedContext } from "@/lib/auth/session";
import { isStaffRole } from "@/lib/auth/permissions";
import { AppShell } from "@/components/layout/app-shell";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, school, settings } = await requireAuthenticatedContext();

  if (!isStaffRole(user.role)) {
    redirect("/portal");
  }

  return (
    <AppShell user={user} school={school} settings={settings}>
      {children}
    </AppShell>
  );
}
