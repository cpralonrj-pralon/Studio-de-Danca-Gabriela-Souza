import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PublicHomeView } from "@/components/website/public-home-view";
import { PublicSiteShell } from "@/components/website/public-site-shell";
import { getPublicWebsiteData } from "@/lib/queries/website";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const data = await getPublicWebsiteData();
  const home = data?.pages.home;
  return {
    title: home?.seo_title || data?.school.name || "BalletTicket — Escola de Dança",
    description:
      home?.seo_description ||
      "Conheça nossas modalidades, turmas, professores, espetáculos e agende uma aula experimental.",
  };
}

export default async function RootHomePage() {
  const data = await getPublicWebsiteData();
  if (!data) {
    redirect("/login");
  }

  return (
    <PublicSiteShell school={data.school} navigationItems={data.navigationItems}>
      <PublicHomeView data={data} />
    </PublicSiteShell>
  );
}
