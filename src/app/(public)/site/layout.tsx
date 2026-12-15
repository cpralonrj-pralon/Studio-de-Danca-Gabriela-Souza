import { redirect } from "next/navigation";
import { PublicSiteShell } from "@/components/website/public-site-shell";
import { getPublicWebsiteData } from "@/lib/queries/website";

export default async function PublicSiteLayout({ children }: { children: React.ReactNode }) {
  const data = await getPublicWebsiteData();
  if (!data) {
    redirect("/login");
  }
  return (
    <PublicSiteShell school={data.school} navigationItems={data.navigationItems}>
      {children}
    </PublicSiteShell>
  );
}
