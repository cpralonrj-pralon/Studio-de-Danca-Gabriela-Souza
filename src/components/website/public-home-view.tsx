import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  CalendarDays,
  Check,
  Clock,
  Instagram,
  Mail,
  MapPin,
  Music2,
  Phone,
  Quote,
  Sparkles,
  Star,
  Ticket,
  Users,
  X,
} from "lucide-react";
import { isSafeCmsHref } from "@/lib/cms/home-blocks";
import { formatDateBR } from "@/lib/formatters";
import type { PublicWebsiteBundle } from "@/lib/queries/website";
import type { CmsHomeSectionType, WebsiteHomeSection } from "@/types/cms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PublicScheduleMatrix } from "./public-schedule-matrix";

function SectionKicker({ label }: { label: string }) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <span className="h-7 w-1 rounded-full bg-gradient-to-b from-[#0f2d6e] to-[#3b82f6]" />
      <span className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">{label}</span>
    </div>
  );
}

function str(val: unknown, fallback = ""): string {
  return typeof val === "string" && val.trim().length > 0 ? val : fallback;
}

function safeHref(val: unknown, fallback: string): string {
  if (typeof val !== "string" || !val.trim()) return fallback;
  return isSafeCmsHref(val) ? val.trim() : fallback;
}

const DEFAULT_COMPARISON_ROWS = [
  {
    pain: "Turmas misturadas sem critério de idade ou nível técnico",
    ours: "Turmas organizadas por faixa etária e evolução pedagógica real",
  },
  {
    pain: "Comunicação desorganizada sobre ensaios, figurinos e mensalidades",
    ours: "Portal exclusivo dos responsáveis com horários, recibos e avisos centralizados",
  },
  {
    pain: "Pressão excessiva ou aulas soltas sem propósito artístico",
    ours: "Acolhimento, técnica consistente e prazer em dançar desde a primeira aula",
  },
  {
    pain: "Falta de acompanhamento próximo no desenvolvimento do aluno",
    ours: "Professores dedicados com controle de frequência e evolução contínua",
  },
];

interface RenderableSection {
  id: string;
  section_type: CmsHomeSectionType;
  internal_label: string;
  is_visible: boolean;
  config: Record<string, unknown>;
}

function buildFallbackSections(data: PublicWebsiteBundle): RenderableSection[] {
  const homePage = data.pages.home;
  const contactPage = data.pages.contato;
  const homeContent = (homePage?.content_json ?? {}) as Record<string, unknown>;
  const contactContent = (contactPage?.content_json ?? {}) as Record<string, unknown>;

  return [
    {
      id: "fallback-hero",
      section_type: "hero",
      internal_label: "Destaque Principal (Hero)",
      is_visible: true,
      config: {
        badge: str(homeContent.hero_badge, `Matrículas Abertas · ${data.school.name}`),
        title_line_1: homePage?.title || "Arte, técnica e leveza",
        title_line_2: "para dançar em cada fase da vida.",
        subtitle:
          homePage?.subtitle ||
          "Formação em dança para crianças, jovens e adultos com acolhimento, metodologia estruturada e espetáculos inesquecíveis em teatro.",
        background_image: homePage?.hero_banner_url || "/images/hero-dance-blue.jpg",
        primary_cta_label: str(homeContent.primary_cta_label, "Agendar aula experimental"),
        primary_cta_href: str(homeContent.primary_cta_href, "/site/aula-experimental"),
        secondary_cta_label: str(homeContent.secondary_cta_label, "Grade de horários"),
        secondary_cta_href: str(homeContent.secondary_cta_href, "#encontre-sua-turma"),
        seal_line_1: "Sem pressão.",
        seal_line_2: "Do zero ao palco.",
        alignment: "center",
      },
    },
    {
      id: "fallback-comparison",
      section_type: "comparison",
      internal_label: "Diferenciação da Escola",
      is_visible: true,
      config: { rows: DEFAULT_COMPARISON_ROWS },
    },
    {
      id: "fallback-modalities",
      section_type: "modalities",
      internal_label: "Modalidades",
      is_visible: true,
      config: {},
    },
    {
      id: "fallback-about",
      section_type: "about_split",
      internal_label: "Sobre a Escola",
      is_visible: true,
      config: {},
    },
    {
      id: "fallback-events",
      section_type: "events",
      internal_label: "Espetáculos",
      is_visible: true,
      config: {},
    },
    {
      id: "fallback-teachers",
      section_type: "teachers",
      internal_label: "Professores",
      is_visible: true,
      config: {},
    },
    {
      id: "fallback-gallery",
      section_type: "gallery",
      internal_label: "Galeria",
      is_visible: true,
      config: {},
    },
    {
      id: "fallback-schedule",
      section_type: "schedule",
      internal_label: "Grade de Horários",
      is_visible: true,
      config: {},
    },
    {
      id: "fallback-contact",
      section_type: "contact",
      internal_label: "Contato",
      is_visible: true,
      config: {
        address: str(contactContent.address),
        opening_hours: str(contactContent.opening_hours),
        whatsapp: str(contactContent.whatsapp_number),
      },
    },
    {
      id: "fallback-cta",
      section_type: "cta_final",
      internal_label: "Chamada Final",
      is_visible: true,
      config: {},
    },
  ];
}

export function PublicHomeView({
  data,
  previewSections,
  selectedSectionId,
  onSelectSection,
}: {
  data: PublicWebsiteBundle;
  previewSections?: WebsiteHomeSection[];
  selectedSectionId?: string | null;
  onSelectSection?: (sectionId: string) => void;
}) {
  const isPreview = Array.isArray(previewSections);
  const contactPage = data.pages.contato;
  const contactContent = (contactPage?.content_json ?? {}) as {
    address?: string;
    opening_hours?: string;
    whatsapp_number?: string;
  };

  const sections: RenderableSection[] = isPreview
    ? previewSections
        .filter((s) => s.is_visible)
        .map((s) => ({
          id: s.id,
          section_type: s.section_type,
          internal_label: s.internal_label,
          is_visible: s.is_visible,
          config: s.draft_config ?? {},
        }))
    : data.homeSections && data.homeSections.length > 0
      ? data.homeSections
          .filter((s) => s.is_visible)
          .map((s) => ({
            id: s.id,
            section_type: s.section_type,
            internal_label: s.internal_label,
            is_visible: s.is_visible,
            config:
              s.published_config && Object.keys(s.published_config).length > 0
                ? s.published_config
                : s.draft_config ?? {},
          }))
      : buildFallbackSections(data);

  const allGalleryMedia = data.galleries.flatMap((g) => g.media);
  const featuredModalities = data.modalities.slice(0, 3);
  const extraModalities = data.modalities.slice(3, 11);
  const nextEvent = data.events[0] ?? null;

  function renderSectionContent(section: RenderableSection) {
    const cfg = section.config;

    switch (section.section_type) {
      case "hero": {
        const alignLeft = cfg.alignment === "left";
        const bgImage = str(cfg.background_image, "/images/hero-dance-blue.jpg");
        const badge = str(cfg.badge, `Matrículas Abertas · ${data.school.name}`);
        const title1 = str(cfg.title_line_1, "Arte, técnica e leveza");
        const title2 = str(cfg.title_line_2, "para dançar em cada fase da vida.");
        const subtitle = str(
          cfg.subtitle,
          "Formação em dança para crianças, jovens e adultos com acolhimento, metodologia estruturada e espetáculos inesquecíveis em teatro."
        );
        const primaryLabel = str(cfg.primary_cta_label, "Agendar aula experimental");
        const primaryHref = safeHref(cfg.primary_cta_href, "/site/aula-experimental");
        const secondaryLabel = str(cfg.secondary_cta_label, "Grade de horários");
        const secondaryHref = safeHref(cfg.secondary_cta_href, "#encontre-sua-turma");
        const seal1 = str(cfg.seal_line_1, "Sem pressão.");
        const seal2 = str(cfg.seal_line_2, "Do zero ao palco.");

        return (
          <section className="relative overflow-hidden bg-[#040d24] text-white">
            <Image
              src={bgImage}
              alt={title1}
              fill
              priority={!isPreview}
              unoptimized
              className="object-cover object-bottom opacity-60"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#040d24]/75 via-[#0a2154]/55 to-[#040d24]/92" />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#040d24]/60 via-transparent to-[#040d24]/60" />
            <div className="pointer-events-none absolute -left-24 top-10 h-80 w-80 rounded-full bg-sky-400/20 blur-[110px]" />
            <div className="pointer-events-none absolute -right-24 bottom-0 h-96 w-96 rounded-full bg-blue-300/20 blur-[120px]" />

            <div className="relative mx-auto max-w-6xl px-4 py-14 @2xl:py-24">
              <div
                className={
                  alignLeft
                    ? "flex flex-col items-start text-left"
                    : "flex flex-col items-center text-center"
                }
              >
                <span className="inline-flex items-center gap-2 rounded-full border border-sky-300/35 bg-white/10 px-4 py-1.5 text-xs font-semibold tracking-wide text-sky-100 backdrop-blur">
                  <Sparkles className="h-3.5 w-3.5 text-sky-300" />
                  {badge}
                </span>

                <h1 className="mt-6 max-w-4xl font-serif text-3xl font-bold leading-[1.12] tracking-tight @xl:text-5xl @4xl:text-6xl">
                  <span className="block text-white">{title1}</span>
                  {title2 && (
                    <span className="mt-1 block bg-gradient-to-r from-sky-200 via-white to-blue-200 bg-clip-text text-transparent">
                      {title2}
                    </span>
                  )}
                </h1>

                <p className="mt-5 max-w-2xl text-sm leading-relaxed text-blue-100/90 @2xl:text-lg">
                  {subtitle}
                </p>

                <div
                  className={`mt-8 flex flex-wrap items-center gap-3 @2xl:gap-4 ${
                    alignLeft ? "justify-start" : "justify-center"
                  }`}
                >
                  <Button
                    size="lg"
                    asChild
                    className="rounded-full bg-white px-7 text-sm font-bold text-[#0b2454] shadow-lg shadow-blue-950/30 hover:bg-blue-50"
                  >
                    <Link href={primaryHref}>
                      {primaryLabel}
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>

                  {secondaryLabel && (
                    <Button
                      size="lg"
                      variant="outline"
                      asChild
                      className="rounded-full border-white/40 bg-white/5 px-6 text-sm font-semibold text-white hover:bg-white/15 hover:text-white"
                    >
                      <Link href={secondaryHref}>{secondaryLabel}</Link>
                    </Button>
                  )}

                  {(seal1 || seal2) && (
                    <div className="hidden h-20 w-20 flex-col items-center justify-center rounded-full border border-sky-200/40 bg-white/5 px-2 text-center text-[10px] font-semibold leading-tight text-sky-100 @xl:flex">
                      <span>{seal1}</span>
                      <span className="text-sky-300">{seal2}</span>
                    </div>
                  )}
                </div>

                <p className="mt-5 text-xs text-blue-200/80">
                  Turmas para iniciantes, intermediários e avançados · Infantil, Juvenil e Adulto
                </p>

                <div className="mt-10 grid w-full max-w-3xl grid-cols-3 divide-x divide-white/15 rounded-2xl border border-white/15 bg-white/10 p-4 text-center backdrop-blur-md @2xl:mt-12 @2xl:p-5">
                  <div className="px-2 @2xl:px-3">
                    <p className="font-serif text-xl font-bold text-white @xl:text-3xl">
                      {data.modalities.length}
                    </p>
                    <p className="mt-0.5 text-[10px] text-blue-100/80 @xl:text-[11px]">
                      Modalidades ativas
                    </p>
                  </div>
                  <div className="px-2 @2xl:px-3">
                    <p className="font-serif text-xl font-bold text-white @xl:text-3xl">
                      {data.classes.length}
                    </p>
                    <p className="mt-0.5 text-[10px] text-blue-100/80 @xl:text-[11px]">
                      Turmas na grade
                    </p>
                  </div>
                  <div className="px-2 @2xl:px-3">
                    <p className="font-serif text-xl font-bold text-white @xl:text-3xl">
                      {data.teachers.length}
                    </p>
                    <p className="mt-0.5 text-[10px] text-blue-100/80 @xl:text-[11px]">
                      Professores dedicados
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      }

      case "comparison": {
        const badge = str(cfg.badge, "Nossa Proposta");
        const title = str(cfg.title, "Por que não somos só mais uma escola de dança");
        const subtitle = str(
          cfg.subtitle,
          "Unimos sensibilidade artística, organização profissional e cuidado verdadeiro com cada aluno e família."
        );
        const rawRows = Array.isArray(cfg.rows) ? cfg.rows : DEFAULT_COMPARISON_ROWS;
        const rows = rawRows
          .filter(
            (r): r is { pain: string; ours: string } =>
              Boolean(r) && typeof r === "object" && ("pain" in r || "ours" in r)
          )
          .map((r) => ({ pain: str(r.pain), ours: str(r.ours) }))
          .filter((r) => r.pain || r.ours);

        return (
          <section className="mx-auto max-w-5xl px-4 py-14 @2xl:py-20">
            <div className="mx-auto max-w-2xl text-center">
              <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-semibold text-blue-700">
                {badge}
              </span>
              <h2 className="mt-3 font-serif text-2xl font-bold tracking-tight text-[#0b2454] @2xl:text-4xl">
                {title}
              </h2>
              <p className="mt-3 text-sm text-slate-600 @2xl:text-base">{subtitle}</p>
            </div>

            <div className="mt-8 space-y-3 rounded-2xl border border-blue-100 bg-blue-50/40 p-3.5 @2xl:mt-10 @2xl:p-6">
              {(rows.length > 0 ? rows : DEFAULT_COMPARISON_ROWS).map((row, idx) => (
                <div key={idx} className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
                  <div className="flex min-w-0 items-start gap-3 rounded-xl border border-slate-200/80 bg-white/75 p-4 text-sm text-slate-500">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                      <X className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 break-words">{row.pain}</span>
                  </div>
                  <div className="flex min-w-0 items-start gap-3 rounded-xl border border-blue-200 bg-white p-4 text-sm font-medium text-[#0b2454] shadow-xs">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 break-words">{row.ours}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      }

      case "modalities": {
        const kicker = str(cfg.kicker, "Modalidades");
        const title = str(cfg.title, "Qual é o seu momento na dança?");
        const ctaLabel = str(cfg.cta_label, "Explorar todas as modalidades");
        const ctaHref = safeHref(cfg.cta_href, "/site/modalidades");

        return (
          <section className="border-y border-blue-100 bg-blue-50/50 py-14 @2xl:py-20">
            <div className="mx-auto max-w-6xl space-y-10 px-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <SectionKicker label={kicker} />
                  <h2 className="font-serif text-2xl font-bold text-[#0b2454] @2xl:text-4xl">
                    {title}
                  </h2>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="border-blue-200 bg-white text-blue-800 hover:bg-blue-50"
                >
                  <Link href={ctaHref}>{ctaLabel}</Link>
                </Button>
              </div>

              {data.modalities.length === 0 ? (
                <Card className="border-blue-100 bg-white">
                  <CardContent className="py-12 text-center text-sm text-slate-500">
                    As modalidades cadastradas em Gestão Escolar aparecerão automaticamente aqui.
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2 @4xl:grid-cols-3">
                    {featuredModalities.map((mod) => (
                      <Card
                        key={mod.id}
                        className="group border-blue-100 bg-white shadow-xs transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"
                      >
                        <CardHeader className="space-y-3">
                          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700 transition group-hover:bg-blue-600 group-hover:text-white">
                            <Music2 className="h-5 w-5" />
                          </div>
                          <CardTitle className="font-serif text-xl text-[#0b2454]">
                            {mod.name}
                          </CardTitle>
                          <CardDescription className="text-sm leading-relaxed text-slate-600">
                            {mod.description ||
                              "Aulas estruturadas com foco em postura, musicalidade, expressão e evolução contínua."}
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          <Link
                            href="#encontre-sua-turma"
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 hover:text-blue-900"
                          >
                            Ver horários de {mod.name}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </CardContent>
                      </Card>
                    ))}
                  </div>

                  {extraModalities.length > 0 && (
                    <div className="space-y-5 pt-4">
                      <h3 className="text-center font-serif text-2xl font-bold text-[#0b2454]">
                        Outras modalidades da escola
                      </h3>
                      <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2 @4xl:grid-cols-4">
                        {extraModalities.map((mod) => (
                          <Card
                            key={mod.id}
                            className="border-blue-100 bg-white transition hover:border-blue-300"
                          >
                            <CardHeader className="p-5">
                              <CardTitle className="font-serif text-base text-[#0b2454]">
                                {mod.name}
                              </CardTitle>
                              <CardDescription className="line-clamp-3 text-xs text-slate-600">
                                {mod.description ||
                                  "Turmas planejadas para sua faixa etária e nível."}
                              </CardDescription>
                            </CardHeader>
                          </Card>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        );
      }

      case "courses": {
        const kicker = str(cfg.kicker, "Cursos");
        const title = str(cfg.title, "Cursos planejados para a sua evolução");
        const subtitle = str(
          cfg.subtitle,
          "Escolha o curso ideal e agende sua aula experimental."
        );
        const items = (Array.isArray(cfg.items) ? cfg.items : []) as Array<{
          title?: string;
          description?: string;
          image_url?: string;
          href?: string;
        }>;

        return (
          <section className="mx-auto max-w-6xl space-y-8 px-4 py-14 @2xl:py-20">
            <div>
              <SectionKicker label={kicker} />
              <h2 className="font-serif text-2xl font-bold text-[#0b2454] @2xl:text-4xl">{title}</h2>
              {subtitle && <p className="mt-2 max-w-2xl text-sm text-slate-600">{subtitle}</p>}
            </div>

            {items.length === 0 ? (
              <Card className="border-blue-100 bg-blue-50/40">
                <CardContent className="py-10 text-center text-sm text-slate-500">
                  Adicione cursos neste bloco para destacá-los na Página Principal.
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2 @4xl:grid-cols-3">
                {items.map((course, idx) => (
                  <Card
                    key={idx}
                    className="overflow-hidden border-blue-100 bg-white shadow-xs transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"
                  >
                    {course.image_url ? (
                      <div className="relative aspect-[16/10] w-full bg-slate-100">
                        <Image
                          src={course.image_url}
                          alt={course.title || "Curso de dança"}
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
                    <CardHeader>
                      <CardTitle className="font-serif text-xl text-[#0b2454]">
                        {course.title || "Curso"}
                      </CardTitle>
                      <CardDescription className="text-sm leading-relaxed text-slate-600">
                        {course.description || ""}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <Link
                        href={safeHref(course.href, "/site/aula-experimental")}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 hover:text-blue-900"
                      >
                        Saiba mais
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        );
      }

      case "about_split": {
        const kicker = str(cfg.kicker, "Formação Completa");
        const title = str(cfg.title, "Técnica sólida em um ambiente acolhedor");
        const body = str(
          cfg.body,
          "Seja para iniciar do zero, desenvolver coordenação e disciplina na infância ou retomar a paixão pela dança na fase adulta, nossas turmas oferecem acompanhamento atencioso e evolução consistente."
        );
        const ctaLabel = str(cfg.cta_label, "Agendar minha aula experimental");
        const ctaHref = safeHref(cfg.cta_href, "/site/aula-experimental");
        const imageUrl = str(
          cfg.image_url,
          allGalleryMedia[0]?.public_url || "/images/metodologia-estruturada.jpg"
        );
        const imageAlt = str(
          cfg.image_alt,
          allGalleryMedia[0]?.alt_text || "Metodologia Estruturada — Aula de ballet na barra"
        );

        return (
          <section className="mx-auto max-w-6xl px-4 py-12 @2xl:py-16">
            <div className="grid grid-cols-1 items-center gap-8 @2xl:grid-cols-2 @2xl:gap-10">
              <div className="relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-[#0b2454] via-[#133b87] to-[#2563eb] p-6 text-white shadow-lg @2xl:p-8">
                {imageUrl && (
                  <Image
                    src={imageUrl}
                    alt={imageAlt}
                    fill
                    unoptimized
                    className="object-cover"
                  />
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#061534]/90 via-[#0b2454]/25 to-[#061534]/40" />
                <Badge className="relative z-10 w-fit border border-white/25 bg-[#0b2454]/55 text-white backdrop-blur-sm hover:bg-[#0b2454]/70">
                  Metodologia Estruturada
                </Badge>
                <div className="relative z-10 space-y-2">
                  <p className="font-serif text-2xl font-bold leading-snug drop-shadow-sm">
                    Do primeiro passo ao domínio técnico no palco.
                  </p>
                  <p className="text-xs text-blue-100/95">
                    Aulas pensadas para respeitar o corpo, a idade e o ritmo de cada estudante.
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <SectionKicker label={kicker} />
                <h2 className="font-serif text-3xl font-bold text-[#0b2454]">{title}</h2>
                <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600 md:text-base">
                  {body}
                </p>
                {ctaLabel && (
                  <div className="pt-2">
                    <Button
                      asChild
                      className="rounded-full bg-gradient-to-r from-[#0f2d6e] to-[#1d4ed8] px-6 text-white hover:brightness-110"
                    >
                      <Link href={ctaHref}>
                        {ctaLabel}
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      }

      case "events": {
        const kicker = str(cfg.kicker, "Palco & Bilheteria");
        const title = str(cfg.title, nextEvent ? nextEvent.title : "Espetáculos anuais em teatro");
        const body = str(
          cfg.body,
          nextEvent?.description ||
            "Nossos espetáculos celebram o trabalho de todo o ano em produções completas com figurinos, iluminação cênica e bilheteria digital organizada com assentos marcados."
        );
        const ctaLabel = str(cfg.cta_label, "Ver agenda de espetáculos");
        const ctaHref = safeHref(cfg.cta_href, "/site/espetaculos");
        const imageUrl = str(
          cfg.image_url,
          allGalleryMedia[1]?.public_url || "/images/vivencia-artistica.jpg"
        );
        const imageAlt = str(
          cfg.image_alt,
          allGalleryMedia[1]?.alt_text || "Vivência Artística — Espetáculo de dança no palco"
        );

        return (
          <section className="mx-auto max-w-6xl px-4 py-12 @2xl:py-16">
            <div className="grid grid-cols-1 items-center gap-8 @2xl:grid-cols-2 @2xl:gap-10">
              <div className="space-y-4 @2xl:order-1">
                <SectionKicker label={kicker} />
                <h2 className="font-serif text-3xl font-bold text-[#0b2454]">{title}</h2>
                <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600 md:text-base">
                  {body}
                </p>
                {nextEvent && (
                  <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-blue-800">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1">
                      <CalendarDays className="h-3.5 w-3.5" />
                      {formatDateBR(nextEvent.event_date)} às {nextEvent.event_time.slice(0, 5)}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {nextEvent.venue_name_snapshot}
                    </span>
                  </div>
                )}
                <div className="pt-2">
                  <Button
                    variant="outline"
                    asChild
                    className="rounded-full border-blue-200 px-6 text-blue-800 hover:bg-blue-50"
                  >
                    <Link href={ctaHref}>
                      <Ticket className="h-4 w-4" />
                      {ctaLabel}
                    </Link>
                  </Button>
                </div>
              </div>

              <div className="relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-tr from-[#071739] via-[#102d6b] to-[#1e40af] p-6 text-white shadow-lg @2xl:order-2 @2xl:p-8">
                {imageUrl && (
                  <Image
                    src={imageUrl}
                    alt={imageAlt}
                    fill
                    unoptimized
                    className="object-cover"
                  />
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#061534]/90 via-[#0b2454]/25 to-[#061534]/40" />
                <Badge className="relative z-10 w-fit border border-white/25 bg-[#0b2454]/55 text-white backdrop-blur-sm hover:bg-[#0b2454]/70">
                  Vivência Artística
                </Badge>
                <div className="relative z-10 space-y-2">
                  <p className="font-serif text-2xl font-bold leading-snug drop-shadow-sm">
                    E o palco existe como possibilidade. Nunca como obrigação.
                  </p>
                  <p className="text-xs text-blue-100/95">
                    Cada apresentação é preparada com carinho para criar memórias para toda a
                    família.
                  </p>
                </div>
              </div>
            </div>
          </section>
        );
      }

      case "teachers": {
        const badge = str(cfg.badge, "Corpo Docente");
        const title = str(cfg.title, "Nossos Professores");
        const subtitle = str(
          cfg.subtitle,
          "Educadores experientes que unem rigor técnico, escuta ativa e entusiasmo em sala de aula."
        );
        const customTeachers = (
          Array.isArray(cfg.custom_teachers) ? cfg.custom_teachers : []
        ) as Array<{
          full_name?: string;
          specialties?: string;
          bio?: string;
          photo_url?: string;
        }>;
        const list =
          customTeachers.length > 0
            ? customTeachers.map((t, idx) => ({
                id: `custom-${idx}`,
                full_name: str(t.full_name, "Professor(a)"),
                specialties: str(t.specialties),
                bio: str(t.bio),
                photo_url: str(t.photo_url),
              }))
            : data.teachers.slice(0, 6).map((t) => ({
                id: t.id,
                full_name: t.full_name,
                specialties: t.specialties ?? "",
                bio: t.bio ?? "",
                photo_url: "",
              }));

        return (
          <section className="border-y border-blue-100 bg-blue-50/50 py-14 @2xl:py-20">
            <div className="mx-auto max-w-6xl space-y-10 px-4">
              <div className="mx-auto max-w-2xl text-center">
                <span className="inline-flex rounded-full border border-blue-200 bg-white px-3.5 py-1 text-xs font-semibold text-blue-700">
                  {badge}
                </span>
                <h2 className="mt-3 font-serif text-2xl font-bold text-[#0b2454] @2xl:text-4xl">
                  {title}
                </h2>
                <p className="mt-3 text-sm text-slate-600">{subtitle}</p>
              </div>

              {list.length === 0 ? (
                <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-3">
                  {[
                    {
                      icon: Award,
                      title: "Formação Pedagógica",
                      text: "Metodologia clara adaptada para cada faixa etária e objetivo.",
                    },
                    {
                      icon: Star,
                      title: "Experiência de Palco",
                      text: "Vivência artística aplicada à musicalidade e expressão corporal.",
                    },
                    {
                      icon: Users,
                      title: "Acompanhamento Próximo",
                      text: "Olhar individualizado para respeitar o tempo e potencial de cada aluno.",
                    },
                  ].map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <Card key={idx} className="border-blue-100 bg-white text-center">
                        <CardHeader className="items-center space-y-3">
                          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-[#0f2d6e] to-[#2563eb] text-white shadow-sm">
                            <Icon className="h-5 w-5" />
                          </div>
                          <CardTitle className="font-serif text-lg text-[#0b2454]">
                            {item.title}
                          </CardTitle>
                          <CardDescription className="text-xs leading-relaxed">
                            {item.text}
                          </CardDescription>
                        </CardHeader>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2 @4xl:grid-cols-3">
                  {list.map((t, idx) => {
                    const Icon = idx % 3 === 0 ? Award : idx % 3 === 1 ? Star : Sparkles;
                    return (
                      <Card key={t.id} className="overflow-hidden border-blue-100 bg-white">
                        <CardHeader className="space-y-3">
                          {t.photo_url ? (
                            <div className="relative h-14 w-14 overflow-hidden rounded-full border-2 border-blue-100">
                              <Image
                                src={t.photo_url}
                                alt={t.full_name}
                                fill
                                unoptimized
                                className="object-cover"
                              />
                            </div>
                          ) : (
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#0f2d6e] to-[#2563eb] text-white shadow-xs">
                              <Icon className="h-5 w-5" />
                            </div>
                          )}
                          <div>
                            <CardTitle className="font-serif text-lg text-[#0b2454]">
                              {t.full_name}
                            </CardTitle>
                            {t.specialties && (
                              <CardDescription className="mt-0.5 text-xs font-medium text-blue-700">
                                {t.specialties}
                              </CardDescription>
                            )}
                          </div>
                        </CardHeader>
                        <CardContent className="text-xs leading-relaxed text-slate-600">
                          {t.bio || "Professor(a) integrante da equipe pedagógica da escola."}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        );
      }

      case "testimonials": {
        const badge = str(cfg.badge, "Depoimentos");
        const title = str(cfg.title, "Histórias de quem dança com a gente");
        const subtitle = str(
          cfg.subtitle,
          "Relatos autorizados de famílias e alunos da nossa escola."
        );
        const items = (
          (Array.isArray(cfg.items) ? cfg.items : []) as Array<{
            author?: string;
            role?: string;
            quote?: string;
            is_active?: boolean;
          }>
        ).filter((it) => it.is_active !== false && str(it.quote).length > 0);

        if (items.length === 0 && !isPreview) {
          return null;
        }

        return (
          <section className="mx-auto max-w-6xl space-y-10 px-4 py-14 @2xl:py-20">
            <div className="mx-auto max-w-2xl text-center">
              <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-semibold text-blue-700">
                {badge}
              </span>
              <h2 className="mt-3 font-serif text-2xl font-bold text-[#0b2454] @2xl:text-4xl">
                {title}
              </h2>
              <p className="mt-3 text-sm text-slate-600">{subtitle}</p>
            </div>

            {items.length === 0 ? (
              <Card className="border-dashed border-blue-200 bg-blue-50/40">
                <CardContent className="py-10 text-center text-xs text-slate-500">
                  Nenhum depoimento ativo neste bloco ainda. Adicione relatos autorizados no editor
                  lateral (no site público, este bloco só aparece quando há ao menos 1 depoimento
                  ativo).
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2 @4xl:grid-cols-3">
                {items.map((item, idx) => (
                  <Card key={idx} className="border-blue-100 bg-white shadow-xs">
                    <CardContent className="flex h-full flex-col justify-between gap-4 p-6">
                      <div className="space-y-3">
                        <Quote className="h-6 w-6 text-blue-600/70" />
                        <p className="text-sm italic leading-relaxed text-slate-700">
                          &ldquo;{item.quote}&rdquo;
                        </p>
                      </div>
                      <div className="border-t border-blue-50 pt-3">
                        <p className="text-sm font-bold text-[#0b2454]">
                          {item.author || "Aluno(a)"}
                        </p>
                        {item.role && <p className="text-xs text-blue-700">{item.role}</p>}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        );
      }

      case "gallery": {
        const title = str(cfg.title, "Aqui você não entra só para fazer aula.");
        const highlight = str(
          cfg.highlight,
          "Você constrói disciplina, amizades e memórias inesquecíveis."
        );
        const ctaLabel = str(cfg.cta_label, "Ver galeria completa");
        const ctaHref = safeHref(cfg.cta_href, "/site/galeria");

        if (allGalleryMedia.length === 0 && !isPreview) {
          return null;
        }

        return (
          <section className="mx-auto max-w-6xl space-y-8 px-4 py-14 @2xl:py-20">
            <div className="mx-auto max-w-2xl space-y-3 text-center">
              <h2 className="font-serif text-2xl font-bold text-[#0b2454] @2xl:text-4xl">{title}</h2>
              <p className="bg-gradient-to-r from-[#0f2d6e] to-[#2563eb] bg-clip-text text-sm font-semibold text-transparent @2xl:text-base">
                {highlight}
              </p>
            </div>

            {allGalleryMedia.length === 0 ? (
              <Card className="border-dashed border-blue-200 bg-blue-50/40">
                <CardContent className="py-10 text-center text-xs text-slate-500">
                  Envie fotos na Biblioteca de Mídia para exibi-las automaticamente aqui.
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-2 gap-4 @2xl:grid-cols-4">
                {allGalleryMedia.slice(0, 4).map((media, idx) => (
                  <div
                    key={media.id}
                    className={`relative overflow-hidden rounded-xl border border-blue-100 bg-slate-100 ${
                      idx === 0 || idx === 3 ? "aspect-[3/4]" : "aspect-square self-center"
                    }`}
                  >
                    <Image
                      src={media.public_url}
                      alt={media.alt_text || media.title}
                      fill
                      unoptimized
                      className="object-cover grayscale transition duration-500 hover:grayscale-0"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="text-center">
              <Button variant="outline" size="sm" asChild className="border-blue-200 text-blue-800">
                <Link href={ctaHref}>{ctaLabel}</Link>
              </Button>
            </div>
          </section>
        );
      }

      case "schedule": {
        const kicker = str(cfg.kicker, "Horários");
        const title = str(cfg.title, "Encontre sua turma");
        const subtitle = str(
          cfg.subtitle,
          "Filtre pela modalidade desejada e confira os dias, horários, professores e vagas disponíveis em tempo real."
        );

        return (
          <section
            id="encontre-sua-turma"
            className="scroll-mt-20 border-y border-blue-100 bg-blue-50/50 py-14 @2xl:py-20"
          >
            <div className="mx-auto max-w-6xl space-y-8 px-4">
              <div>
                <SectionKicker label={kicker} />
                <h2 className="font-serif text-2xl font-bold text-[#0b2454] @2xl:text-4xl">
                  {title}
                </h2>
                <p className="mt-2 max-w-2xl text-sm text-slate-600">{subtitle}</p>
              </div>

              <PublicScheduleMatrix classes={data.classes} />
            </div>
          </section>
        );
      }

      case "contact": {
        const kicker = str(cfg.kicker, "Localização");
        const title = str(cfg.title, "Venha nos visitar");
        const address = str(
          cfg.address,
          contactContent.address || "Configure o endereço completo da escola em Gestão do Website."
        );
        const openingHours = str(
          cfg.opening_hours,
          contactContent.opening_hours || "Segunda a Sábado em horário comercial"
        );
        const phone = str(cfg.phone, data.school.phone ?? "");
        const whatsapp = str(cfg.whatsapp, contactContent.whatsapp_number ?? "");
        const email = str(cfg.email, data.school.email ?? "");
        const instagramUrl = str(cfg.instagram_url);

        return (
          <section id="localizacao" className="mx-auto max-w-6xl space-y-8 px-4 py-14 @2xl:py-20">
            <div>
              <SectionKicker label={kicker} />
              <h2 className="font-serif text-2xl font-bold text-[#0b2454] @2xl:text-3xl">{title}</h2>
            </div>

            <div className="grid grid-cols-1 gap-5 @2xl:grid-cols-2 @2xl:gap-6">
              <Card className="min-w-0 border-blue-100 bg-white shadow-xs">
                <CardContent className="flex items-start gap-4 p-5 @2xl:p-6">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                    <MapPin className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="break-words font-serif text-lg font-bold text-[#0b2454]">
                      {data.school.name}
                    </p>
                    <p className="break-words text-sm text-slate-600">{address}</p>
                    <p className="flex items-start gap-1.5 pt-1 text-xs text-blue-700">
                      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 break-words">{openingHours}</span>
                    </p>
                  </div>
                </CardContent>
              </Card>

              <Card className="min-w-0 border-blue-100 bg-white shadow-xs">
                <CardContent className="flex items-start gap-4 p-5 @2xl:p-6">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                    <Phone className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="font-serif text-lg font-bold text-[#0b2454]">Atendimento</p>
                    {(whatsapp || phone) && (
                      <p className="break-words text-sm text-slate-700">
                        {whatsapp ? `WhatsApp: ${whatsapp}` : `Telefone: ${phone}`}
                        {whatsapp && phone && whatsapp !== phone ? ` · Tel: ${phone}` : ""}
                      </p>
                    )}
                    {email && (
                      <p className="flex items-center gap-1.5 break-all text-xs text-slate-600">
                        <Mail className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                        <span>{email}</span>
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <Link
                        href="/site/contato"
                        className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:underline"
                      >
                        Enviar mensagem online →
                      </Link>
                      {instagramUrl && isSafeCmsHref(instagramUrl) && (
                        <a
                          href={instagramUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                        >
                          <Instagram className="h-3.5 w-3.5" />
                          Instagram
                        </a>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </section>
        );
      }

      case "cta_final": {
        const title1 = str(cfg.title_line_1, "Você não precisa saber dançar");
        const title2 = str(cfg.title_line_2, "para começar.");
        const subtitle = str(
          cfg.subtitle,
          "Agende uma aula experimental, conheça nossos professores e descubra qual turma combina com a sua rotina."
        );
        const primaryLabel = str(cfg.primary_cta_label, "Agendar aula experimental");
        const primaryHref = safeHref(cfg.primary_cta_href, "/site/aula-experimental");
        const secondaryLabel = str(cfg.secondary_cta_label, "Fazer Pré-matrícula");
        const secondaryHref = safeHref(cfg.secondary_cta_href, "/site/pre-matricula");

        return (
          <section className="relative overflow-hidden bg-gradient-to-br from-[#061333] via-[#0e2a66] to-[#1d4ed8] py-14 text-white @2xl:py-20">
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-80 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-400/20 blur-[110px]" />

            <div className="relative mx-auto flex max-w-3xl flex-col items-center px-4 text-center">
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-sky-300/40 bg-white/10">
                <Sparkles className="h-5 w-5 text-sky-200" />
              </div>
              <h2 className="font-serif text-2xl font-bold leading-tight @2xl:text-5xl">
                <span className="block text-white">{title1}</span>
                {title2 && (
                  <span className="block bg-gradient-to-r from-sky-200 to-white bg-clip-text text-transparent">
                    {title2}
                  </span>
                )}
              </h2>
              <p className="mt-4 max-w-xl text-sm text-blue-100/90 @2xl:text-base">{subtitle}</p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Button
                  size="lg"
                  asChild
                  className="rounded-full bg-white px-8 text-sm font-bold text-[#0b2454] shadow-lg hover:bg-blue-50"
                >
                  <Link href={primaryHref}>
                    {primaryLabel}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                {secondaryLabel && (
                  <Button
                    size="lg"
                    variant="outline"
                    asChild
                    className="rounded-full border-white/40 bg-white/5 px-7 text-sm font-semibold text-white hover:bg-white/15 hover:text-white"
                  >
                    <Link href={secondaryHref}>{secondaryLabel}</Link>
                  </Button>
                )}
              </div>
            </div>
          </section>
        );
      }
    }
  }

  return (
    <div className="@container bg-white">
      {sections.map((section) => {
        const content = renderSectionContent(section);
        if (!content) return null;

        if (!isPreview) {
          return <div key={section.id}>{content}</div>;
        }

        const isSelected = selectedSectionId === section.id;
        return (
          <div
            key={section.id}
            onClick={(e) => {
              if (onSelectSection) {
                e.preventDefault();
                onSelectSection(section.id);
              }
            }}
            className={`relative cursor-pointer transition ${
              isSelected
                ? "ring-2 ring-inset ring-blue-600"
                : "hover:ring-2 hover:ring-inset hover:ring-blue-300"
            }`}
          >
            <div className="pointer-events-none absolute right-3 top-3 z-20 rounded-full bg-[#0b2454]/85 px-2.5 py-0.5 text-[10px] font-semibold text-white shadow">
              {section.internal_label}
            </div>
            {content}
          </div>
        );
      })}

      {/* Últimas notícias publicadas no Blog (dinâmico) */}
      {data.posts.length > 0 && (
        <section className="mx-auto max-w-6xl space-y-8 px-4 py-14 @2xl:py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <SectionKicker label="Blog & Notícias" />
              <h2 className="font-serif text-2xl font-bold text-[#0b2454] @2xl:text-3xl">
                Novidades da Escola
              </h2>
            </div>
            <Button variant="outline" size="sm" asChild className="border-blue-200 text-blue-800">
              <Link href="/site/noticias">Ler todas</Link>
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2 @4xl:grid-cols-3">
            {data.posts.slice(0, 3).map((post) => (
              <Link key={post.id} href={`/site/noticias/${post.slug}`} className="group block h-full">
                <Card className="flex h-full flex-col overflow-hidden border-blue-100 bg-white transition group-hover:-translate-y-0.5 group-hover:border-blue-300 group-hover:shadow-md">
                  {post.cover_image_url ? (
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
                      <Image
                        src={post.cover_image_url}
                        alt={post.featured_image_alt || post.title}
                        fill
                        unoptimized
                        className="object-cover transition duration-500 group-hover:scale-105"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#061534]/50 via-transparent to-transparent" />
                      <Badge className="absolute left-3 top-3 border border-white/25 bg-[#0b2454]/70 text-[10px] text-white backdrop-blur-sm hover:bg-[#0b2454]/80">
                        {post.category}
                      </Badge>
                    </div>
                  ) : (
                    <div className="flex aspect-[16/10] items-center justify-center bg-gradient-to-br from-[#0b2454] to-[#1d4ed8] px-4 text-center font-serif text-lg font-bold text-white/90">
                      {post.category}
                    </div>
                  )}
                  <CardHeader className="flex-1 space-y-2">
                    <CardTitle className="font-serif text-lg leading-snug text-[#0b2454] transition group-hover:text-blue-700">
                      {post.title}
                    </CardTitle>
                    <CardDescription className="line-clamp-3 text-xs leading-relaxed text-slate-600">
                      {post.subtitle || post.excerpt || post.content.slice(0, 140)}
                    </CardDescription>
                    <span className="inline-flex items-center gap-1 pt-2 text-xs font-semibold text-blue-700">
                      Ler artigo
                      <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                    </span>
                  </CardHeader>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
