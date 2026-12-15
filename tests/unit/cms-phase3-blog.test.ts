import { describe, expect, it } from "vitest";
import {
  extractAllowedVideoEmbedUrl,
  parseInlineRichTokens,
  parseRichArticleBlocks,
  saveBlogPostSchema,
  slugifyCmsText,
} from "@/lib/cms/rich-content";

describe("CMS Fase 3 — Blog, Editor Rico Seguro e Allowlist de Vídeos", () => {
  it("gera slugs amigáveis removendo acentos e caracteres especiais", () => {
    expect(slugifyCmsText("Espetáculo de Ballet Clássico 2027!")).toBe(
      "espetaculo-de-ballet-classico-2027"
    );
    expect(slugifyCmsText("  Atenção: Matrículas Abertas  ")).toBe("atencao-matriculas-abertas");
  });

  it("permite somente embeds públicos de YouTube e Vimeo e rejeita domínios não autorizados", () => {
    expect(extractAllowedVideoEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
    );
    expect(extractAllowedVideoEmbedUrl("https://youtu.be/abcDEF12345")).toBe(
      "https://www.youtube-nocookie.com/embed/abcDEF12345"
    );
    expect(extractAllowedVideoEmbedUrl("https://vimeo.com/123456789")).toBe(
      "https://player.vimeo.com/video/123456789"
    );

    expect(extractAllowedVideoEmbedUrl("https://evil.example.com/embed/123")).toBeNull();
    expect(extractAllowedVideoEmbedUrl("javascript:alert(1)")).toBeNull();
  });

  it("faz parse seguro de blocos ricos descartando imagens e vídeos inseguros", () => {
    const md = [
      "## Preparação para o Palco",
      "",
      "A prática de **Ballet** traz *disciplina* e [saúde](/site/modalidades).",
      "",
      "> A dança é a linguagem escondida da alma.",
      "",
      "- Aquecimento articular",
      "- Musicalidade",
      "",
      "1. Chegar 15 minutos antes",
      "2. Trazer sapatilha",
      "",
      "![Palco azul](/images/hero-dance-blue.jpg)",
      "![Ataque XSS](javascript:alert(1))",
      "@[video](https://youtu.be/abcDEF12345)",
      "@[video](https://malicious.site/video.mp4)",
    ].join("\n");

    const blocks = parseRichArticleBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual([
      "h2",
      "paragraph",
      "blockquote",
      "ul",
      "ol",
      "image",
      "video",
    ]);

    const inline = parseInlineRichTokens(
      "Texto **forte**, *suave*, [seguro](/site) e [perigoso](javascript:alert(1))."
    );
    expect(inline.some((t) => t.type === "bold" && t.text === "forte")).toBe(true);
    expect(inline.some((t) => t.type === "italic" && t.text === "suave")).toBe(true);
    expect(inline.some((t) => t.type === "link" && t.href === "/site")).toBe(true);
    expect(inline.some((t) => t.type === "link" && t.href.includes("javascript"))).toBe(false);
  });

  it("valida todos os 5 status de artigo no schema do Blog", () => {
    const statuses = ["draft", "pending_approval", "scheduled", "published", "archived"] as const;
    for (const status of statuses) {
      const res = saveBlogPostSchema.safeParse({
        title: "Guia Completo de Sapatilhas de Ponta",
        content: "Conteúdo detalhado com recomendações dos professores para alunas iniciantes.",
        status,
        tag_ids: [],
      });
      expect(res.success).toBe(true);
    }

    const invalid = saveBlogPostSchema.safeParse({
      title: "Oi",
      content: "Curto",
      status: "unknown_status",
    });
    expect(invalid.success).toBe(false);
  });
});
