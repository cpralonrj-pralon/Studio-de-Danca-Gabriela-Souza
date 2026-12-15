import { describe, expect, it } from "vitest";
import {
  addHomeSectionSchema,
  cmsHomeSectionTypeSchema,
  getDefaultHomeSectionConfig,
  isSafeCmsHref,
  reorderHomeSectionsSchema,
  sanitizeCmsConfigLinks,
  saveHomeSectionDraftSchema,
} from "@/lib/cms/home-blocks";

describe("CMS Fase 2 — Blocos da Página Principal e Sanitização de Links", () => {
  it("gera configuração padrão válida para todos os 12 tipos de blocos predefinidos", () => {
    const allTypes = cmsHomeSectionTypeSchema.options;
    expect(allTypes).toHaveLength(12);

    for (const type of allTypes) {
      const def = getDefaultHomeSectionConfig(type);
      expect(def.internal_label.length).toBeGreaterThanOrEqual(3);
      expect(typeof def.config).toBe("object");
      expect(Object.keys(def.config).length).toBeGreaterThan(0);
    }
  });

  it("permite links internos, âncoras e HTTPS, mas bloqueia javascript:, data: e protocol-relative", () => {
    expect(isSafeCmsHref("/site/aula-experimental")).toBe(true);
    expect(isSafeCmsHref("#encontre-sua-turma")).toBe(true);
    expect(isSafeCmsHref("https://instagram.com/escola")).toBe(true);
    expect(isSafeCmsHref("http://localhost:3000/site")).toBe(true);
    expect(isSafeCmsHref("")).toBe(true);

    expect(isSafeCmsHref("javascript:alert(1)")).toBe(false);
    expect(isSafeCmsHref("JAVASCRIPT:void(0)")).toBe(false);
    expect(isSafeCmsHref("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeCmsHref("//evil.example.com/phishing")).toBe(false);
  });

  it("sanitiza links maliciosos inclusive dentro de listas aninhadas (ex: cursos)", () => {
    const raw = {
      primary_cta_href: "javascript:alert('xss')",
      secondary_cta_href: "/site/modalidades",
      items: [
        { title: "Ballet", href: "data:text/html,evil" },
        { title: "Jazz", href: "https://escoladedanca.com.br/jazz" },
      ],
    };

    const sanitized = sanitizeCmsConfigLinks(raw);
    expect(sanitized.primary_cta_href).toBe("/site");
    expect(sanitized.secondary_cta_href).toBe("/site/modalidades");
    const items = sanitized.items as Array<{ title: string; href: string }>;
    expect(items[0].href).toBe("/site");
    expect(items[1].href).toBe("https://escoladedanca.com.br/jazz");
  });

  it("valida schemas de rascunho, adição e reordenação de seções", () => {
    const validId = "550e8400-e29b-41d4-a716-446655440000";

    expect(
      saveHomeSectionDraftSchema.safeParse({
        id: validId,
        internal_label: "Destaque Principal",
        is_visible: true,
        draft_config: { title_line_1: "Arte e Movimento" },
      }).success
    ).toBe(true);

    expect(
      saveHomeSectionDraftSchema.safeParse({
        id: "nao-e-uuid",
        internal_label: "A",
        is_visible: true,
        draft_config: {},
      }).success
    ).toBe(false);

    expect(addHomeSectionSchema.safeParse({ section_type: "testimonials" }).success).toBe(true);
    expect(addHomeSectionSchema.safeParse({ section_type: "raw_html_script" }).success).toBe(false);

    expect(
      reorderHomeSectionsSchema.safeParse({ ordered_ids: [validId] }).success
    ).toBe(true);
    expect(reorderHomeSectionsSchema.safeParse({ ordered_ids: [] }).success).toBe(false);
  });
});
