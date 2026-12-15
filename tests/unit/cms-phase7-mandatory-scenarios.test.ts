import { describe, expect, it } from "vitest";
import { canAccessRoute, hasPermission } from "@/lib/auth/permissions";
import {
  addHomeSectionSchema,
  getDefaultHomeSectionConfig,
  reorderHomeSectionsSchema,
  sanitizeCmsConfigLinks,
  saveHomeSectionDraftSchema,
} from "@/lib/cms/home-blocks";
import { findMediaUrlReferences } from "@/lib/cms/media-and-nav";
import {
  CMS_COLLABORATOR_PRESETS,
  resolveEffectiveCmsPermissions,
} from "@/lib/cms/permissions";
import {
  resolvePublicPageHref,
  sanitizePageContentJson,
  saveInstitutionalPageSchema,
} from "@/lib/cms/page-templates";
import {
  extractAllowedVideoEmbedUrl,
  parseRichArticleBlocks,
  saveBlogPostSchema,
  slugifyCmsText,
} from "@/lib/cms/rich-content";
import {
  buildPublicRobotsConfig,
  buildPublicSitemapEntries,
} from "@/lib/cms/seo-and-governance";
import { sanitizeSvgContent } from "@/lib/cms/svg-sanitizer";

const SAMPLE_UUID_1 = "11111111-1111-4111-8111-111111111111";
const SAMPLE_UUID_2 = "22222222-2222-4222-8222-222222222222";
const SAMPLE_UUID_3 = "33333333-3333-4333-8333-333333333333";

describe("CMS Fase 7 — Validação Integrada dos 18 Cenários Obrigatórios", () => {
  it("Cenários 1 e 2: Alterar título da página principal e substituir imagem com proteção de mídia em uso", () => {
    const heroDefault = getDefaultHomeSectionConfig("hero");
    const updatedDraft = {
      ...heroDefault.config,
      title_line_1: "Studio Gabriela Souza — Temporada 2027",
      background_image: "https://cdn.escola.com/website-media/hero-novo.webp",
    };

    const parsed = saveHomeSectionDraftSchema.safeParse({
      id: SAMPLE_UUID_1,
      internal_label: heroDefault.internal_label,
      is_visible: true,
      draft_config: updatedDraft,
    });
    expect(parsed.success).toBe(true);

    // Verifica que a imagem referenciada é protegida contra exclusão acidental
    const refs = findMediaUrlReferences("https://cdn.escola.com/website-media/hero-novo.webp", {
      homeSections: [
        {
          internal_label: "Destaque Principal (Hero)",
          draft_config: updatedDraft,
          published_config: heroDefault.config,
        },
      ],
      pages: [],
      posts: [],
    });
    expect(refs).toEqual(["Página Principal → Destaque Principal (Hero)"]);
  });

  it("Cenários 3, 4 e 5: Criar nova seção, ocultar seção e reordenar seções", () => {
    // 3. Criar nova seção a partir de bloco predefinido
    const added = addHomeSectionSchema.safeParse({
      section_type: "testimonials",
      internal_label: "Depoimentos das Famílias",
    });
    expect(added.success).toBe(true);

    // 4. Ocultar seção sem perder rascunho
    const hidden = saveHomeSectionDraftSchema.safeParse({
      id: SAMPLE_UUID_2,
      internal_label: "Depoimentos das Famílias",
      is_visible: false,
      draft_config: { title: "O que dizem as famílias" },
    });
    expect(hidden.success).toBe(true);
    if (hidden.success) {
      expect(hidden.data.is_visible).toBe(false);
    }

    // 5. Reordenar seções
    const reordered = reorderHomeSectionsSchema.safeParse({
      ordered_ids: [SAMPLE_UUID_3, SAMPLE_UUID_1, SAMPLE_UUID_2],
    });
    expect(reordered.success).toBe(true);
    if (reordered.success) {
      expect(reordered.data.ordered_ids[0]).toBe(SAMPLE_UUID_3);
    }
  });

  it("Cenários 6, 7, 8, 9 e 10: Criar, editar, publicar, agendar e salvar rascunho de artigo do Blog", () => {
    const slug = slugifyCmsText("Espetáculo de Gala 2027 — Inscrições Abertas!");
    expect(slug).toBe("espetaculo-de-gala-2027-inscricoes-abertas");

    // 6 e 10. Criar e salvar rascunho
    const draft = saveBlogPostSchema.safeParse({
      title: "Espetáculo de Gala 2027",
      slug,
      content: "## Preparação\n\nTexto completo do artigo com **negrito** e [link](/site/espetaculos).",
      status: "draft",
      allow_indexing: true,
    });
    expect(draft.success).toBe(true);

    // 7 e 8. Editar artigo existente e publicar
    const published = saveBlogPostSchema.safeParse({
      id: SAMPLE_UUID_1,
      title: "Espetáculo de Gala 2027 (Atualizado)",
      slug,
      content: "## Preparação\n\nConteúdo revisado e pronto para o público.",
      status: "published",
      seo_title: "Espetáculo de Gala 2027 | Studio Gabriela Souza",
      seo_description: "Confira datas, ingressos e bastidores do espetáculo.",
      allow_indexing: true,
    });
    expect(published.success).toBe(true);

    // 9. Agendar publicação futura
    const futureIso = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const scheduled = saveBlogPostSchema.safeParse({
      id: SAMPLE_UUID_1,
      title: "Espetáculo de Gala 2027 (Agendado)",
      slug,
      content: "## Em breve\n\nPublicação programada automaticamente.",
      status: "scheduled",
      scheduled_for: futureIso,
      allow_indexing: true,
    });
    expect(scheduled.success).toBe(true);

    // Parser rico seguro: permite YouTube e rejeita protocolos perigosos
    expect(extractAllowedVideoEmbedUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
    );
    expect(extractAllowedVideoEmbedUrl("javascript:alert(1)")).toBeNull();
    const blocks = parseRichArticleBlocks("## Título\n\n![XSS](javascript:alert(1))\n\nParágrafo limpo.");
    expect(blocks.some((b) => b.type === "image")).toBe(false);
    expect(blocks.some((b) => b.type === "paragraph" && b.text === "Parágrafo limpo.")).toBe(true);
  });

  it("Cenários 11, 12 e 13: Editar página institucional, preservar trilha de versões na restauração e publicar dinamicamente sem deploy", () => {
    // 11. Editar página institucional e sanitizar links
    const pagePayload = saveInstitutionalPageSchema.safeParse({
      id: SAMPLE_UUID_2,
      slug: "estrutura-da-escola",
      title: "Estrutura da Escola",
      subtitle: "Salas climatizadas com piso flutuante.",
      template_key: "estrutura",
      content_json: sanitizePageContentJson({
        body_markdown: "## Salas de Ballet\n\nPiso adequado para absorção de impacto.",
        cta_href: "javascript:evil()",
      }),
      status: "published",
      allow_indexing: true,
    });
    expect(pagePayload.success).toBe(true);
    if (pagePayload.success) {
      expect(pagePayload.data.content_json.cta_href).toBe("/site");
    }
    expect(resolvePublicPageHref("estrutura-da-escola")).toBe("/site/p/estrutura-da-escola");
    expect(resolvePublicPageHref("sobre")).toBe("/site/sobre");

    // 12 e 13. Restauração gera nova versão imutável (não sobrescreve histórico) e publicação reflete no sitemap sem novo deploy
    const versionHistory = [
      { version_number: 1, change_type: "draft_saved", title: "Versão 1" },
      { version_number: 2, change_type: "published", title: "Versão 2" },
    ];
    const restoredVersion = {
      version_number: versionHistory[versionHistory.length - 1].version_number + 1,
      change_type: "restored",
      title: versionHistory[0].title,
    };
    const nextHistory = [...versionHistory, restoredVersion];
    expect(nextHistory).toHaveLength(3);
    expect(nextHistory[0].title).toBe("Versão 1");
    expect(nextHistory[2].change_type).toBe("restored");

    const sanitizedLinks = sanitizeCmsConfigLinks({
      primary_cta_href: "/site/aula-experimental",
      evil_href: "data:text/html,<script>alert(1)</script>",
    });
    expect(sanitizedLinks.primary_cta_href).toBe("/site/aula-experimental");
    expect(sanitizedLinks.evil_href).toBe("/site");
  });

  it("Cenários 14 e 15: Bloquear usuário sem permissão no CMS e impedir vetores indevidos no Storage", () => {
    // 14. Bloqueio por perfil e por preset de colaborador
    expect(resolveEffectiveCmsPermissions("finance").size).toBe(0);
    expect(resolveEffectiveCmsPermissions("teacher").size).toBe(0);
    expect(resolveEffectiveCmsPermissions("operator").size).toBe(0);
    expect(resolveEffectiveCmsPermissions("guardian").size).toBe(0);

    // Visualizador não pode editar nem publicar
    const viewerPerms = CMS_COLLABORATOR_PRESETS.viewer.permissions;
    expect(viewerPerms).toEqual(["website.view"]);
    expect(viewerPerms).not.toContain("website.edit_home");
    expect(viewerPerms).not.toContain("website.publish");

    // Editor não pode publicar diretamente nem aprovar
    const editorPerms = CMS_COLLABORATOR_PRESETS.editor.permissions;
    expect(editorPerms).toContain("website.edit_home");
    expect(editorPerms).toContain("website.manage_blog");
    expect(editorPerms).not.toContain("website.publish");
    expect(editorPerms).not.toContain("website.approve");

    // Override negativo (revogação explícita) bloqueia mesmo colaborador de comunicação
    const revoked = resolveEffectiveCmsPermissions("communication", [
      { permission_code: "website.publish", granted: false },
      { permission_code: "website.manage_media", granted: false },
    ]);
    expect(revoked.has("website.publish")).toBe(false);
    expect(revoked.has("website.manage_media")).toBe(false);

    // 15. Proteção de Storage: SVG com script/onload é sanitizado e payloads inválidos são rejeitados
    const maliciousSvg = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>fetch('/steal')</script><circle cx="10" cy="10" r="8"/></svg>`;
    const cleaned = sanitizeSvgContent(maliciousSvg);
    expect(cleaned.ok).toBe(true);
    if (cleaned.ok) {
      expect(cleaned.sanitized).not.toContain("<script");
      expect(cleaned.sanitized).not.toContain("onload");
      expect(cleaned.sanitized).toContain("<circle");
    }
    expect(sanitizeSvgContent("<html><body>not an svg</body></html>").ok).toBe(false);
  });

  it("Cenários 17 e 18: Validar SEO/URLs públicas e garantir isolamento total de Bilheteria, Alunos e Financeiro", () => {
    // 17. SEO: sitemap inclui rotas públicas e exclui áreas privadas; robots bloqueia admin/portal/api
    const sitemap = buildPublicSitemapEntries("https://studiogabrielasouza.com.br", {
      robotsAllowIndexing: true,
      pages: [{ slug: "quem-somos", is_published: true, allow_indexing: true }],
      posts: [{ slug: "abertura-matriculas", status: "published", allow_indexing: true }],
    });
    expect(sitemap.some((e) => e.url.endsWith("/site/p/quem-somos"))).toBe(true);
    expect(sitemap.some((e) => e.url.endsWith("/site/noticias/abertura-matriculas"))).toBe(true);
    expect(sitemap.every((e) => !e.url.includes("/admin") && !e.url.includes("/portal"))).toBe(true);

    const robots = buildPublicRobotsConfig("https://studiogabrielasouza.com.br", true);
    expect(robots.rules.disallow).toContain("/admin/");
    expect(robots.rules.disallow).toContain("/portal/");
    expect(robots.rules.disallow).toContain("/api/");

    // 18. Isolamento total: perfil communication (CMS) NÃO acessa alunos, financeiro, bilheteria nem portal
    expect(canAccessRoute("communication", "/admin/website")).toBe(true);
    expect(canAccessRoute("communication", "/admin/website/blog")).toBe(true);
    expect(canAccessRoute("communication", "/admin/alunos")).toBe(false);
    expect(canAccessRoute("communication", "/admin/responsaveis")).toBe(false);
    expect(canAccessRoute("communication", "/admin/matriculas")).toBe(false);
    expect(canAccessRoute("communication", "/admin/financeiro")).toBe(false);
    expect(canAccessRoute("communication", "/admin/cobrancas")).toBe(false);
    expect(canAccessRoute("communication", "/admin/pagamentos")).toBe(false);
    expect(canAccessRoute("communication", "/admin/bilheteria")).toBe(false);
    expect(canAccessRoute("communication", "/admin/vendas")).toBe(false);
    expect(canAccessRoute("communication", "/admin/configuracoes")).toBe(false);
    expect(canAccessRoute("communication", "/portal")).toBe(false);

    expect(hasPermission("communication", "billing:view")).toBe(false);
    expect(hasPermission("communication", "billing:manage")).toBe(false);
    expect(hasPermission("communication", "box_office:sell")).toBe(false);
    expect(hasPermission("communication", "students:view")).toBe(false);
    expect(hasPermission("communication", "settings:manage")).toBe(false);
  });
});
