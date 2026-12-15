import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Music2 } from "lucide-react";
import { isSafeCmsHref } from "@/lib/cms/home-blocks";
import type { CourseShowcaseItem } from "@/lib/cms/page-templates";
import { getPublicWebsiteData } from "@/lib/queries/website";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const data = await getPublicWebsiteData();
  const page = data?.pages.modalidades;
  return {
    title: page?.seo_title || (data ? `Cursos e Modalidades | ${data.school.name}` : "Modalidades"),
    description:
      page?.seo_description ||
      page?.subtitle ||
      "Programas estruturados de dança para todas as idades e níveis técnicos.",
  };
}

export default async function SiteModalidadesPage() {
  const data = await getPublicWebsiteData();
  if (!data) return null;

  const modPage = data.pages.modalidades;
  const pageJson = (modPage?.content_json ?? {}) as { course_cards?: CourseShowcaseItem[] };
  const configuredCards = Array.isArray(pageJson.course_cards)
    ? pageJson.course_cards.filter((c) => c.is_visible !== false)
    : [];

  const cardsToRender: CourseShowcaseItem[] =
    configuredCards.length > 0
      ? configuredCards
      : data.modalities.map((mod) => ({
          modality_id: mod.id,
          custom_title: mod.name,
          description:
            mod.description || "Aulas regulares com foco em técnica, postura e musicalidade.",
          age_range: "",
          image_url: "",
          cta_label: "Quero experimentar",
          cta_href: "/site/aula-experimental",
          is_visible: true,
        }));

  return (
    <div className="bg-white">
      <section className="relative overflow-hidden bg-gradient-to-br from-[#061333] via-[#0e2a66] to-[#1d4ed8] py-16 text-white">
        {modPage?.hero_banner_url && (
          <>
            <Image
              src={modPage.hero_banner_url}
              alt={modPage.title || "Modalidades"}
              fill
              unoptimized
              className="object-cover opacity-35"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#040d24]/75 via-[#0a2154]/70 to-[#040d24]/90" />
          </>
        )}
        <div className="relative mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-4">
          <div className="space-y-2">
            <span className="inline-flex rounded-full border border-sky-300/35 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-100">
              Cursos &amp; Modalidades
            </span>
            <h1 className="font-serif text-3xl font-bold md:text-5xl">
              {modPage?.title || "Modalidades de Dança"}
            </h1>
            <p className="max-w-2xl text-sm text-blue-100/90 md:text-base">
              {modPage?.subtitle ||
                "Programas estruturados para todas as idades e níveis técnicos."}
            </p>
          </div>
          <Button
            asChild
            className="rounded-full bg-white text-xs font-bold text-[#0b2454] hover:bg-blue-50"
          >
            <Link href="/site/aula-experimental">
              Agendar Aula Experimental
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-12">
        {cardsToRender.length === 0 ? (
          <Card className="border-blue-100 bg-white">
            <CardContent className="py-12 text-center text-sm text-slate-500">
              Nenhuma modalidade publicada no momento.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {cardsToRender.map((card) => {
              const safeHref = isSafeCmsHref(card.cta_href)
                ? card.cta_href || "/site/aula-experimental"
                : "/site/aula-experimental";
              return (
                <Card
                  key={card.modality_id}
                  className="flex flex-col overflow-hidden border-blue-100 bg-white shadow-xs transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"
                >
                  {card.image_url ? (
                    <div className="relative aspect-[16/10] w-full bg-slate-100">
                      <Image
                        src={card.image_url}
                        alt={card.custom_title}
                        fill
                        unoptimized
                        className="object-cover"
                      />
                    </div>
                  ) : (
                    <div className="flex h-36 items-center justify-center bg-gradient-to-br from-[#0b2454] to-[#1d4ed8] text-white/90">
                      <Music2 className="h-9 w-9" />
                    </div>
                  )}

                  <CardHeader className="flex-1 space-y-2">
                    {card.age_range && (
                      <Badge
                        variant="outline"
                        className="w-fit border-blue-200 bg-blue-50 text-[10px] text-blue-700"
                      >
                        {card.age_range}
                      </Badge>
                    )}
                    <CardTitle className="font-serif text-xl text-[#0b2454]">
                      {card.custom_title}
                    </CardTitle>
                    <CardDescription className="text-sm leading-relaxed text-slate-600">
                      {card.description}
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="border-t border-blue-50 pt-4">
                    <Button
                      variant="outline"
                      size="sm"
                      asChild
                      className="w-full border-blue-200 text-blue-800 hover:bg-blue-50"
                    >
                      <Link href={safeHref}>
                        {card.cta_label || "Quero experimentar"}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
