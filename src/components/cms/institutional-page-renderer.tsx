import Image from "next/image";
import Link from "next/link";
import { ArrowRight, HelpCircle, Sparkles } from "lucide-react";
import { isSafeCmsHref } from "@/lib/cms/home-blocks";
import { RichArticleRenderer } from "@/components/cms/rich-article-renderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function str(val: unknown, fallback = ""): string {
  return typeof val === "string" && val.trim().length > 0 ? val : fallback;
}

export function InstitutionalPageRenderer({
  title,
  subtitle,
  heroBannerUrl,
  contentJson,
  schoolName,
}: {
  title: string;
  subtitle?: string | null;
  heroBannerUrl?: string | null;
  contentJson: Record<string, unknown>;
  schoolName: string;
}) {
  const bodyMarkdown = str(contentJson.body_markdown, str(contentJson.history));
  const mission = str(contentJson.mission);
  const vision = str(contentJson.vision);
  const values = Array.isArray(contentJson.values)
    ? (contentJson.values as unknown[]).filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    : [];
  const highlights = Array.isArray(contentJson.highlights)
    ? (contentJson.highlights as Array<{ title?: string; description?: string; image_url?: string }>)
    : [];
  const faqItems = Array.isArray(contentJson.faq_items)
    ? (contentJson.faq_items as Array<{ question?: string; answer?: string }>).filter(
        (f) => str(f.question) || str(f.answer)
      )
    : [];
  const ctaLabel = str(contentJson.cta_label);
  const rawCtaHref = str(contentJson.cta_href, "/site/aula-experimental");
  const ctaHref = isSafeCmsHref(rawCtaHref) ? rawCtaHref : "/site/aula-experimental";

  return (
    <div className="@container bg-white">
      {/* Cabeçalho institucional Azul e Branco */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#061333] via-[#0e2a66] to-[#1d4ed8] py-12 text-white @2xl:py-16">
        {heroBannerUrl && (
          <>
            <Image
              src={heroBannerUrl}
              alt={title}
              fill
              unoptimized
              className="object-cover opacity-35"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#040d24]/75 via-[#0a2154]/70 to-[#040d24]/90" />
          </>
        )}
        <div className="relative mx-auto max-w-5xl space-y-3 px-4">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/35 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-100">
            <Sparkles className="h-3.5 w-3.5 text-sky-300" />
            {schoolName}
          </span>
          <h1 className="font-serif text-3xl font-bold tracking-tight @2xl:text-5xl">{title}</h1>
          {subtitle && (
            <p className="max-w-2xl text-sm leading-relaxed text-blue-100/90 @2xl:text-base">
              {subtitle}
            </p>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-5xl space-y-10 px-4 py-10 @2xl:py-12">
        {/* Conteúdo rico principal */}
        {bodyMarkdown && (
          <Card className="border-blue-100 bg-white shadow-xs">
            <CardContent className="p-5 @2xl:p-8">
              <RichArticleRenderer content={bodyMarkdown} />
            </CardContent>
          </Card>
        )}

        {/* Missão, Visão e Valores (Quem Somos / Nossa História) */}
        {(mission || vision) && (
          <div className="grid grid-cols-1 gap-5 @2xl:grid-cols-2">
            {mission && (
              <Card className="border-blue-100 bg-blue-50/40">
                <CardHeader>
                  <CardTitle className="font-serif text-xl text-[#0b2454]">Missão</CardTitle>
                </CardHeader>
                <CardContent className="text-sm leading-relaxed text-slate-700">
                  {mission}
                </CardContent>
              </Card>
            )}
            {vision && (
              <Card className="border-blue-100 bg-blue-50/40">
                <CardHeader>
                  <CardTitle className="font-serif text-xl text-[#0b2454]">Visão</CardTitle>
                </CardHeader>
                <CardContent className="text-sm leading-relaxed text-slate-700">
                  {vision}
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {values.length > 0 && (
          <Card className="border-blue-100 bg-white">
            <CardHeader>
              <CardTitle className="font-serif text-xl text-[#0b2454]">Nossos Valores</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {values.map((val, idx) => (
                <Badge
                  key={idx}
                  variant="secondary"
                  className="bg-blue-50 px-3.5 py-1.5 text-xs font-semibold text-blue-800"
                >
                  {val}
                </Badge>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Destaques / Estrutura da Escola */}
        {highlights.length > 0 && (
          <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2">
            {highlights.map((item, idx) => (
              <Card key={idx} className="overflow-hidden border-blue-100 bg-white shadow-xs">
                {item.image_url && (
                  <div className="relative aspect-[16/10] w-full bg-slate-100">
                    <Image
                      src={item.image_url}
                      alt={item.title || "Estrutura da escola"}
                      fill
                      unoptimized
                      className="object-cover"
                    />
                  </div>
                )}
                <CardHeader>
                  <CardTitle className="font-serif text-xl text-[#0b2454]">
                    {item.title || `Destaque ${idx + 1}`}
                  </CardTitle>
                  <CardDescription className="text-sm leading-relaxed text-slate-600">
                    {item.description || ""}
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        )}

        {/* Perguntas Frequentes (FAQ) */}
        {faqItems.length > 0 && (
          <div className="space-y-3">
            <h2 className="font-serif text-2xl font-bold text-[#0b2454]">
              Perguntas Frequentes
            </h2>
            <div className="space-y-3">
              {faqItems.map((faq, idx) => (
                <Card key={idx} className="border-blue-100 bg-white">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-start gap-2 font-serif text-lg text-[#0b2454]">
                      <HelpCircle className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
                      <span>{faq.question}</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pl-12 text-sm leading-relaxed text-slate-600">
                    {faq.answer}
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Chamada para ação (CTA) */}
        {ctaLabel && (
          <Card className="border-blue-200 bg-gradient-to-r from-[#0b2454] to-[#1d4ed8] text-white">
            <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
              <div>
                <p className="font-serif text-xl font-bold">Pronto para dar o próximo passo?</p>
                <p className="text-xs text-blue-100/90">
                  Nossa equipe está pronta para receber você na {schoolName}.
                </p>
              </div>
              <Button
                asChild
                className="rounded-full bg-white text-xs font-bold text-[#0b2454] hover:bg-blue-50"
              >
                <Link href={ctaHref}>
                  {ctaLabel}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
