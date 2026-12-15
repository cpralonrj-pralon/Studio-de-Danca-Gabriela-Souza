import { redirect } from "next/navigation";
import { getDefaultHomeRoute } from "@/lib/auth/permissions";
import { getAuthenticatedContext } from "@/lib/auth/session";

export default async function AdminIndexPage() {
  const ctx = await getAuthenticatedContext();
  redirect(getDefaultHomeRoute(ctx?.user.role));
}
