import { expect, test } from "@playwright/test";

test.describe("CMS Fase 7 — Homologação E2E (SEO, Mobile, Segurança e Isolamento)", () => {
  test("Cenário 17: sitemap.xml e robots.txt respondem dinamicamente com rotas públicas e proteção de áreas privadas", async ({
    request,
  }) => {
    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain("<urlset");
    expect(sitemapXml).toContain("/site");
    expect(sitemapXml).toContain("/site/noticias");
    expect(sitemapXml).not.toContain("/admin/");
    expect(sitemapXml).not.toContain("/portal/");

    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain("Disallow: /admin/");
    expect(robotsTxt).toContain("Disallow: /portal/");
    expect(robotsTxt).toContain("Sitemap:");
  });

  test("Cenários 13 e 17: páginas públicas do website e blog carregam dinamicamente com metadados SEO", async ({
    page,
  }) => {
    for (const path of ["/site", "/site/noticias", "/site/sobre", "/site/modalidades", "/site/contato"]) {
      const response = await page.goto(path);
      expect(response?.status()).toBeLessThan(400);
      const title = await page.title();
      expect(title.trim().length).toBeGreaterThan(3);
      await expect(page.locator("header")).toBeVisible();
      await expect(page.locator("footer")).toBeVisible();
    }
  });

  test("Cenário 16: website público é 100% responsivo no celular (390×844) sem overflow horizontal", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();

    for (const path of ["/site", "/site/modalidades", "/site/noticias"]) {
      await page.goto(path, { waitUntil: "load" });
      await expect(page.locator("header")).toBeVisible();
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
    }

    await context.close();
  });

  test("Cenários 14 e 15: bloqueia visitantes não autenticados nos submódulos do CMS e no upload do Storage", async ({
    page,
    request,
  }) => {
    const protectedCmsRoutes = [
      "/admin/website",
      "/admin/website/pagina-principal",
      "/admin/website/blog",
      "/admin/website/paginas",
      "/admin/website/midia",
      "/admin/website/navegacao",
      "/admin/website/seo",
      "/admin/website/historico",
      "/admin/website/publicacao",
    ];

    for (const route of protectedCmsRoutes) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }

    // Upload direto ao Storage sem sessão autenticada deve ser bloqueado (HTTP 403)
    const uploadRes = await request.post("/api/website/upload", {
      multipart: {
        folder: "geral",
        file: {
          name: "probe.png",
          mimeType: "image/png",
          buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        },
      },
    });
    expect(uploadRes.status()).toBe(403);
  });

  test("Cenário 18: rotas de Bilheteria, Financeiro e Alunos permanecem intactas e protegidas", async ({
    page,
  }) => {
    for (const route of ["/admin/bilheteria", "/admin/cobrancas", "/admin/alunos", "/portal"]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});
