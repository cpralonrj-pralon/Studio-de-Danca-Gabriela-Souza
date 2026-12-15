import { PublicHomeView } from "@/components/website/public-home-view";
import { getPublicWebsiteData } from "@/lib/queries/website";

export const dynamic = "force-dynamic";

export default async function SiteHomePage() {
  const data = await getPublicWebsiteData();
  if (!data) return null;
  return <PublicHomeView data={data} />;
}
