import { describe, expect, it } from "vitest";
import {
  BUILTIN_PROTECTED_PAGE_SLUGS,
  INSTITUTIONAL_PAGE_TEMPLATES,
  resolvePublicPageHref,
  sanitizePageContentJson,
  saveCoursesShowcaseSchema,
  saveInstitutionalPageSchema,
} from "@/lib/cms/page-templates";

describe("CMS Fase 4 — Páginas Institucionais, Modelos Prontos e Vitrine de Cursos", () => {
  it("disponibiliza todos os 6 modelos predefinidos completos para criação sem código", () => {
    expect(INSTITUTIONAL_PAGE_TEMPLATES).toHaveLength(6);
    for (const tpl of INSTITUTIONAL_PAGE_TEMPLATES) {
      expect(tpl.suggestedTitle.length).toBeGreaterThanOrEqual(3);
      expect(tpl.suggestedSlug.length).toBeGreaterThanOrEqual(3);
      expect(Object.keys(tpl.initialContent).length).toBeGreaterThan(0);
    }
  });

  it("mapeia corretamente slugs nativos e páginas customizadas para /site/p/[slug]", () => {
    expect(resolvePublicPageHref("home")).toBe("/site");
    expect(resolvePublicPageHref("sobre")).toBe("/site/sobre");
    expect(resolvePublicPageHref("modalidades")).toBe("/site/modalidades");
    expect(resolvePublicPageHref("perguntas-frequentes")).toBe("/site/p/perguntas-frequentes");
    expect(resolvePublicPageHref("estrutura-da-escola")).toBe("/site/p/estrutura-da-escola");

    expect(BUILTIN_PROTECTED_PAGE_SLUGS.has("sobre")).toBe(true);
    expect(BUILTIN_PROTECTED_PAGE_SLUGS.has("perguntas-frequentes")).toBe(false);
  });

  it("sanitiza links inseguros e valida schemas de páginas e cursos", () => {
    const cleaned = sanitizePageContentJson({
      cta_label: "Fale conosco",
      cta_href: "javascript:alert(1)",
      body_markdown: "Texto institucional",
    });
    expect(cleaned.cta_href).toBe("/site");

    expect(
      saveInstitutionalPageSchema.safeParse({
        slug: "perguntas-frequentes",
        title: "Perguntas Frequentes",
        template_key: "faq",
        content_json: { faq_items: [] },
        status: "published",
      }).success
    ).toBe(true);

    expect(
      saveCoursesShowcaseSchema.safeParse({
        page_title: "Cursos de Dança",
        cards: [
          {
            modality_id: "mod-1",
            custom_title: "Ballet Infantil",
            description: "Para crianças de 4 a 7 anos.",
            age_range: "4 a 7 anos",
            image_url: "",
            cta_label: "Agendar aula",
            cta_href: "/site/aula-experimental",
            is_visible: true,
          },
        ],
      }).success
    ).toBe(true);
  });
});
