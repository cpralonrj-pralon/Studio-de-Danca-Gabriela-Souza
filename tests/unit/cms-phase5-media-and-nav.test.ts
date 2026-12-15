import { describe, expect, it } from "vitest";
import {
  buildNavigationTree,
  findMediaUrlReferences,
  formatFileSizeBytes,
  saveNavigationItemSchema,
} from "@/lib/cms/media-and-nav";
import type { WebsiteNavigationItem } from "@/types/cms";

describe("CMS Fase 5 — Biblioteca de Mídia (Proteção em Uso) e Navegação com Submenus", () => {
  it("detecta todas as referências de imagem em uso para bloquear exclusão indevida", () => {
    const heroImg = "https://cdn.escola.com/banner-hero.jpg";
    const unusedImg = "https://cdn.escola.com/rascunho-antigo.jpg";

    const sources = {
      homeSections: [
        {
          internal_label: "Destaque Principal (Hero)",
          draft_config: { background_image: heroImg },
          published_config: {},
        },
      ],
      pages: [
        {
          title: "Sobre Nós",
          slug: "sobre",
          hero_banner_url: heroImg,
          content_json: {},
        },
      ],
      posts: [
        {
          title: "Estreia 2027",
          cover_image_url: null,
          content: `Confira a foto:\n\n![Palco](${heroImg})`,
        },
      ],
      defaultOgImageUrl: heroImg,
    };

    const refs = findMediaUrlReferences(heroImg, sources);
    expect(refs).toHaveLength(4);
    expect(refs.some((r) => r.includes("Página Principal"))).toBe(true);
    expect(refs.some((r) => r.includes("Sobre Nós"))).toBe(true);
    expect(refs.some((r) => r.includes("Estreia 2027"))).toBe(true);
    expect(refs.some((r) => r.includes("SEO"))).toBe(true);

    expect(findMediaUrlReferences(unusedImg, sources)).toEqual([]);
  });

  it("formata tamanhos de arquivo e monta árvore de menu/submenus ordenada", () => {
    expect(formatFileSizeBytes(512)).toBe("512 B");
    expect(formatFileSizeBytes(204800)).toBe("200.0 KB");
    expect(formatFileSizeBytes(2 * 1024 * 1024)).toBe("2.00 MB");

    const now = new Date().toISOString();
    const rawItems: WebsiteNavigationItem[] = [
      {
        id: "p2",
        school_id: "s1",
        location: "header",
        parent_id: null,
        label: "A Escola",
        href: "/site/sobre",
        is_external: false,
        open_in_new_tab: false,
        is_visible: true,
        display_order: 20,
        created_at: now,
        updated_at: now,
      },
      {
        id: "p1",
        school_id: "s1",
        location: "header",
        parent_id: null,
        label: "Início",
        href: "/site",
        is_external: false,
        open_in_new_tab: false,
        is_visible: true,
        display_order: 10,
        created_at: now,
        updated_at: now,
      },
      {
        id: "c1",
        school_id: "s1",
        location: "header",
        parent_id: "p2",
        label: "Nossa Estrutura",
        href: "/site/p/estrutura-da-escola",
        is_external: false,
        open_in_new_tab: false,
        is_visible: true,
        display_order: 30,
        created_at: now,
        updated_at: now,
      },
    ];

    const tree = buildNavigationTree(rawItems, "header");
    expect(tree.map((n) => n.label)).toEqual(["Início", "A Escola"]);
    expect(tree[1].children.map((c) => c.label)).toEqual(["Nossa Estrutura"]);
  });

  it("bloqueia URLs perigosas no schema de navegação", () => {
    expect(
      saveNavigationItemSchema.safeParse({
        location: "header",
        label: "Instagram",
        href: "https://instagram.com/escola",
      }).success
    ).toBe(true);

    expect(
      saveNavigationItemSchema.safeParse({
        location: "header",
        label: "Ataque",
        href: "javascript:alert(1)",
      }).success
    ).toBe(false);
  });
});
