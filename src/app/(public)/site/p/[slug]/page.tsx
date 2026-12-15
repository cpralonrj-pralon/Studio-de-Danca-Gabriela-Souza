import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InstitutionalPageRenderer } from "@/components/cms/institutional-page-renderer";
import { getPublicPageBySlug } from "@/lib/queries/website";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const result = await getPublicPageBySlug(slug);
  if (!result) return { title: "Página não encontrada" };

  const { page, school } = result;
  const title = page.seo_title || `${page.title} | ${school.name}`;
  const description = page.seo_description || page.subtitle || undefined;
  const ogImg = page.seo_og_image_url || page.hero_banner_url;

  return {
    title,
    description,
    robots: page.allow_indexing === false ? { index: false, follow: false } : undefined,
    openGraph: {
      title,
      description,
      images: ogImg ? [{ url: ogImg, alt: page.title }] : undefined,
    },
  };
}

export default async function DynamicInstitutionalPublicPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await getPublicPageBySlug(slug);
  if (!result) notFound();

  const { page, school } = result;

  return (
    <InstitutionalPageRenderer
      title={page.title}
      subtitle={page.subtitle}
      heroBannerUrl={page.hero_banner_url}
      contentJson={(page.content_json ?? {}) as Record<string, unknown>}
      schoolName={school.name}
    />
  );
}
