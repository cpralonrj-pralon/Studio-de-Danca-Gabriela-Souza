import { describe, expect, it } from "vitest";
import {
  buildPublicRobotsConfig,
  buildPublicSitemapEntries,
  saveCollaboratorCmsPermissionsSchema,
  savePublicationSettingsSchema,
  saveSeoSettingsSchema,
} from "@/lib/cms/seo-and-governance";

describe("CMS Fase 6 — SEO, Sitemap, Robots e Governança de Publicação", () => {
  it("gera sitemap.xml com rotas estáticas, páginas publicadas indexáveis e posts publicados/agendados vencidos", () => {
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();

    const entries = buildPublicSitemapEntries("https://studiogabrielasouza.com.br/", {
      robotsAllowIndexing: true,
      pages: [
        {
          slug: "nossa-estrutura",
          is_published: true,
          allow_indexing: true,
          updated_at: "2026-12-10T10:00:00.000Z",
        },
        {
          slug: "sobre",
          is_published: true,
          allow_indexing: true,
          updated_at: "2026-12-10T10:00:00.000Z",
        },
        {
          slug: "pagina-oculta",
          is_published: true,
          allow_indexing: false,
        },
        {
          slug: "rascunho-institucional",
          is_published: false,
          allow_indexing: true,
        },
      ],
      posts: [
        {
          slug: "festival-de-inverno",
          status: "published",
          allow_indexing: true,
          updated_at: "2026-12-11T15:00:00.000Z",
        },
        {
          slug: "post-agendado-no-ar",
          status: "scheduled",
          scheduled_for: pastIso,
          allow_indexing: true,
        },
        {
          slug: "post-agendado-futuro",
          status: "scheduled",
          scheduled_for: futureIso,
          allow_indexing: true,
        },
        {
          slug: "post-nao-indexavel",
          status: "published",
          allow_indexing: false,
        },
        {
          slug: "post-rascunho",
          status: "draft",
          allow_indexing: true,
        },
      ],
    });

    const urls = entries.map((e) => e.url);

    // Rotas estáticas e normalização da barra final
    expect(urls).toContain("https://studiogabrielasouza.com.br/");
    expect(urls).toContain("https://studiogabrielasouza.com.br/site");
    expect(urls).toContain("https://studiogabrielasouza.com.br/site/noticias");

    // Página institucional publicada e indexável
    expect(urls).toContain("https://studiogabrielasouza.com.br/site/p/nossa-estrutura");
    // Slug canônico /site/sobre não deve duplicar
    expect(urls.filter((u) => u === "https://studiogabrielasouza.com.br/site/sobre")).toHaveLength(1);

    // Posts publicados e agendados cujo horário já passou
    expect(urls).toContain("https://studiogabrielasouza.com.br/site/noticias/festival-de-inverno");
    expect(urls).toContain("https://studiogabrielasouza.com.br/site/noticias/post-agendado-no-ar");

    // Excluídos por status, agendamento futuro ou noindex
    expect(urls).not.toContain("https://studiogabrielasouza.com.br/site/p/pagina-oculta");
    expect(urls).not.toContain("https://studiogabrielasouza.com.br/site/p/rascunho-institucional");
    expect(urls).not.toContain("https://studiogabrielasouza.com.br/site/noticias/post-agendado-futuro");
    expect(urls).not.toContain("https://studiogabrielasouza.com.br/site/noticias/post-nao-indexavel");
    expect(urls).not.toContain("https://studiogabrielasouza.com.br/site/noticias/post-rascunho");
  });

  it("retorna sitemap vazio quando a indexação global (robotsAllowIndexing) está desativada", () => {
    const entries = buildPublicSitemapEntries("https://escola.com.br", {
      robotsAllowIndexing: false,
      pages: [{ slug: "quem-somos", is_published: true, allow_indexing: true }],
      posts: [{ slug: "novidade", status: "published", allow_indexing: true }],
    });

    expect(entries).toEqual([]);
  });

  it("gera robots.txt protegendo rotas administrativas, portal, API e comprovantes quando indexação está ativa", () => {
    const allowed = buildPublicRobotsConfig("https://escola.com.br/", true);
    expect(allowed.sitemap).toBe("https://escola.com.br/sitemap.xml");
    expect(allowed.rules.allow).toBe("/");
    expect(allowed.rules.disallow).toContain("/admin/");
    expect(allowed.rules.disallow).toContain("/portal/");
    expect(allowed.rules.disallow).toContain("/api/");
    expect(allowed.rules.disallow).toContain("/comprovantes/");

    const blocked = buildPublicRobotsConfig("https://escola.com.br", false);
    expect(blocked.rules.disallow).toBe("/");
    expect(blocked.sitemap).toBe("https://escola.com.br/sitemap.xml");
  });

  it("valida configurações de SEO e bloqueia protocolo perigoso na imagem Open Graph", () => {
    const valid = saveSeoSettingsSchema.safeParse({
      default_seo_title: "Studio Gabriela Souza | Escola de Dança",
      default_seo_description: "Ballet Clássico, Jazz e Dança Contemporânea para todas as idades.",
      default_og_image_url: "/images/school-logo.jpg",
      robots_allow_indexing: true,
    });
    expect(valid.success).toBe(true);

    const xss = saveSeoSettingsSchema.safeParse({
      default_seo_title: "Teste",
      default_seo_description: "Teste",
      default_og_image_url: "javascript:alert(1)",
      robots_allow_indexing: true,
    });
    expect(xss.success).toBe(false);
  });

  it("valida configurações de política de publicação e matriz de permissões por colaborador", () => {
    expect(
      savePublicationSettingsSchema.safeParse({ require_approval_to_publish: true }).success
    ).toBe(true);

    const validGrants = saveCollaboratorCmsPermissionsSchema.safeParse({
      target_user_id: "943d0766-c9ac-4662-b4d0-c289dbb6c680",
      grants: {
        "website.view": true,
        "website.edit_home": true,
        "website.publish": false,
      },
    });
    expect(validGrants.success).toBe(true);

    const invalidUser = saveCollaboratorCmsPermissionsSchema.safeParse({
      target_user_id: "nao-e-uuid",
      grants: { "website.view": true },
    });
    expect(invalidUser.success).toBe(false);
  });
});
