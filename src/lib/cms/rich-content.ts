import { z } from "zod";
import { isSafeCmsHref } from "@/lib/cms/home-blocks";

/**
 * Converte título em slug amigável para URL (ex: "Ballet Infantil 2027!" -> "ballet-infantil-2027").
 */
export function slugifyCmsText(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
}

/**
 * Valida e converte exclusivamente URLs de vídeo permitidas (YouTube e Vimeo) em URLs seguras de embed.
 * Rejeita qualquer outro domínio ou protocolo.
 */
export function extractAllowedVideoEmbedUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");

    if (host === "youtube.com" || host === "m.youtube.com") {
      if (parsed.pathname === "/watch") {
        const id = parsed.searchParams.get("v");
        if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
          return `https://www.youtube-nocookie.com/embed/${id}`;
        }
      }
      const embedMatch = parsed.pathname.match(/^\/(?:embed|shorts)\/([a-zA-Z0-9_-]{6,20})$/);
      if (embedMatch) {
        return `https://www.youtube-nocookie.com/embed/${embedMatch[1]}`;
      }
    }

    if (host === "youtu.be") {
      const id = parsed.pathname.replace(/^\//, "").split("/")[0];
      if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return `https://www.youtube-nocookie.com/embed/${id}`;
      }
    }

    if (host === "vimeo.com" || host === "player.vimeo.com") {
      const match = parsed.pathname.match(/\/(?:video\/)?(\d{5,15})$/);
      if (match) {
        return `https://player.vimeo.com/video/${match[1]}`;
      }
    }

    return null;
  } catch {
    return null;
  }
}

export type RichBlock =
  | { type: "h2"; text: string }
  | { type: "h3"; text: string }
  | { type: "blockquote"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "image"; alt: string; url: string }
  | { type: "video"; embedUrl: string; sourceUrl: string }
  | { type: "paragraph"; text: string };

export type InlineToken =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "link"; text: string; href: string };

/**
 * Parser estruturado de texto rico (Markdown seguro), 100% livre de HTML bruto e XSS.
 */
export function parseRichArticleBlocks(markdown: string): RichBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: RichBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (!line) {
      i += 1;
      continue;
    }

    // Imagem dedicada: ![alt](url)
    const imgMatch = line.match(/^!\[([^\]]*)\]\((.+)\)$/);
    if (imgMatch) {
      const alt = imgMatch[1].trim();
      const url = imgMatch[2].trim();
      if (isSafeCmsHref(url)) {
        blocks.push({ type: "image", alt, url });
      }
      i += 1;
      continue;
    }

    // Vídeo permitido: @[video](url)
    const videoMatch = line.match(/^@\[video\]\((.+)\)$/i);
    if (videoMatch) {
      const sourceUrl = videoMatch[1].trim();
      const embedUrl = extractAllowedVideoEmbedUrl(sourceUrl);
      if (embedUrl) {
        blocks.push({ type: "video", embedUrl, sourceUrl });
      }
      i += 1;
      continue;
    }

    // Títulos H2 e H3
    if (line.startsWith("### ")) {
      blocks.push({ type: "h3", text: line.slice(4).trim() });
      i += 1;
      continue;
    }
    if (line.startsWith("## ") || line.startsWith("# ")) {
      blocks.push({ type: "h2", text: line.replace(/^#{1,2}\s+/, "").trim() });
      i += 1;
      continue;
    }

    // Citação (blockquote)
    if (line.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("> ")) {
        quoteLines.push(lines[i].trim().slice(2).trim());
        i += 1;
      }
      blocks.push({ type: "blockquote", text: quoteLines.join(" ") });
      continue;
    }

    // Lista não ordenada
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, "").trim());
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // Lista ordenada
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, "").trim());
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // Parágrafo contínuo
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith("#") ||
        next.startsWith("> ") ||
        /^[-*]\s+/.test(next) ||
        /^\d+\.\s+/.test(next) ||
        /^!\[([^\]]*)\]\((.+)\)$/.test(next) ||
        /^@\[video\]\((.+)\)$/i.test(next)
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    blocks.push({ type: "paragraph", text: paraLines.join(" ") });
  }

  return blocks;
}

/**
 * Tokeniza formatação inline segura: **negrito**, *itálico* e [link](url).
 */
export function parseInlineRichTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: "text", text: text.slice(lastIndex, match.index) });
    }
    const segment = match[0];
    if (segment.startsWith("**") && segment.endsWith("**")) {
      tokens.push({ type: "bold", text: segment.slice(2, -2) });
    } else if (segment.startsWith("*") && segment.endsWith("*")) {
      tokens.push({ type: "italic", text: segment.slice(1, -1) });
    } else if (segment.startsWith("[")) {
      const linkMatch = segment.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch && isSafeCmsHref(linkMatch[2])) {
        tokens.push({ type: "link", text: linkMatch[1], href: linkMatch[2].trim() });
      } else {
        tokens.push({ type: "text", text: segment });
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: "text", text: text.slice(lastIndex) });
  }

  return tokens;
}

export const saveBlogPostSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(3, "Informe um título com ao menos 3 caracteres.").max(180),
  subtitle: z.string().trim().max(260).optional().nullable(),
  slug: z.string().trim().max(120).optional().nullable(),
  excerpt: z.string().trim().max(400).optional().nullable(),
  content: z.string().trim().min(10, "Escreva o conteúdo do artigo."),
  cover_image_url: z.string().trim().max(600).optional().nullable(),
  featured_image_alt: z.string().trim().max(200).optional().nullable(),
  category_id: z.string().uuid().optional().nullable(),
  category_name: z.string().trim().min(2).max(80).optional().nullable(),
  author_name: z.string().trim().max(120).optional().nullable(),
  status: z.enum(["draft", "pending_approval", "scheduled", "published", "archived"]),
  scheduled_for: z.string().trim().optional().nullable(),
  seo_title: z.string().trim().max(120).optional().nullable(),
  seo_description: z.string().trim().max(260).optional().nullable(),
  allow_indexing: z.boolean().optional().default(true),
  tag_ids: z.array(z.string().uuid()).optional().default([]),
});

export const blogCategorySchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da categoria.").max(60),
  description: z.string().trim().max(200).optional().nullable(),
  color: z.string().trim().max(20).optional().nullable(),
});

export const blogTagSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da tag.").max(40),
});
