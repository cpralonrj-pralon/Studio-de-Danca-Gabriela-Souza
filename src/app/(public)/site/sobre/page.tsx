import type { Metadata } from "next";
import { InstitutionalPageRenderer } from "@/components/cms/institutional-page-renderer";
import { getPublicWebsiteData } from "@/lib/queries/website";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const data = await getPublicWebsiteData();
  const page = data?.pages.sobre;
  return {
    title: page?.seo_title || (data ? `Sobre ${data.school.name}` : "Sobre a Escola"),
    description:
      page?.seo_description ||
      page?.subtitle ||
      "Tradição, cuidado pedagógico e paixão pela dança.",
    robots: page?.allow_indexing === false ? { index: false, follow: false } : undefined,
  };
}

export default async function SiteSobrePage() {
  const data = await getPublicWebsiteData();
  if (!data) return null;
  const page = data.pages.sobre;
  const content = (page?.content_json ?? {}) as Record<string, unknown>;

  const mergedContent: Record<string, unknown> = {
    body_markdown:
      content.body_markdown ||
      content.history ||
      "Nossa escola oferece ensino de dança com excelência técnica, acolhimento familiar e formação artística completa para crianças, jovens e adultos.",
    mission:
      content.mission ||
      "Desenvolver expressão artística, disciplina, postura e autoconfiança por meio da dança.",
    vision: content.vision || "Ser referência em educação artística e produção de espetáculos.",
    values: Array.isArray(content.values) ? content.values : [],
    cta_label: content.cta_label || "Agendar aula experimental",
    cta_href: content.cta_href || "/site/aula-experimental",
  };

  return (
    <InstitutionalPageRenderer
      title={page?.title || `Sobre ${data.school.name}`}
      subtitle={page?.subtitle || "Tradição, cuidado pedagógico e paixão pela dança."}
      heroBannerUrl={page?.hero_banner_url}
      contentJson={mergedContent}
      schoolName={data.school.name}
    />
  );
}
