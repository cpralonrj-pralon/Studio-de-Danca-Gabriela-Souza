import { z } from "zod";
import { isSafeCmsHref } from "@/lib/cms/home-blocks";
import type { WebsiteNavigationItem } from "@/types/cms";

export const MEDIA_CATEGORIES = [
  { value: "geral", label: "Geral" },
  { value: "banners", label: "Banners & Hero" },
  { value: "blog", label: "Blog & Artigos" },
  { value: "courses", label: "Cursos & Modalidades" },
  { value: "pages", label: "Páginas Institucionais" },
  { value: "teachers", label: "Professores" },
  { value: "events", label: "Espetáculos & Eventos" },
  { value: "gallery", label: "Galeria da Escola" },
] as const;

export interface MediaReferenceSourceData {
  homeSections: Array<{
    internal_label: string;
    draft_config?: Record<string, unknown> | null;
    published_config?: Record<string, unknown> | null;
  }>;
  pages: Array<{
    title: string;
    slug: string;
    hero_banner_url?: string | null;
    seo_og_image_url?: string | null;
    content_json?: Record<string, unknown> | null;
    draft_content_json?: Record<string, unknown> | null;
  }>;
  posts: Array<{
    title: string;
    cover_image_url?: string | null;
    content?: string | null;
    draft_content?: string | null;
  }>;
  defaultOgImageUrl?: string | null;
}

/**
 * Varre todas as entidades do CMS para detectar se uma URL de imagem está em uso.
 * Usado para impedir exclusão acidental de mídias referenciadas no site.
 */
export function findMediaUrlReferences(
  publicUrl: string,
  sources: MediaReferenceSourceData
): string[] {
  const needle = publicUrl.trim();
  if (!needle) return [];
  const refs: string[] = [];

  for (const sec of sources.homeSections) {
    const serialized = `${JSON.stringify(sec.draft_config ?? {})} ${JSON.stringify(
      sec.published_config ?? {}
    )}`;
    if (serialized.includes(needle)) {
      refs.push(`Página Principal → ${sec.internal_label}`);
    }
  }

  for (const page of sources.pages) {
    const hay = [
      page.hero_banner_url ?? "",
      page.seo_og_image_url ?? "",
      JSON.stringify(page.content_json ?? {}),
      JSON.stringify(page.draft_content_json ?? {}),
    ].join(" ");
    if (hay.includes(needle)) {
      refs.push(`Página "${page.title}" (/${page.slug})`);
    }
  }

  for (const post of sources.posts) {
    const hay = [
      post.cover_image_url ?? "",
      post.content ?? "",
      post.draft_content ?? "",
    ].join(" ");
    if (hay.includes(needle)) {
      refs.push(`Artigo do Blog "${post.title}"`);
    }
  }

  if (sources.defaultOgImageUrl && sources.defaultOgImageUrl.includes(needle)) {
    refs.push("Configurações de SEO (Imagem Open Graph padrão)");
  }

  return refs;
}

export function formatFileSizeBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface NavigationTreeNode extends WebsiteNavigationItem {
  children: WebsiteNavigationItem[];
}

/**
 * Organiza lista plana de itens de navegação em árvore de 2 níveis (pais + submenus ordenados).
 */
export function buildNavigationTree(
  items: WebsiteNavigationItem[],
  location: "header" | "footer"
): NavigationTreeNode[] {
  const scoped = items
    .filter((i) => i.location === location)
    .sort((a, b) => a.display_order - b.display_order);

  const byId = new Map(scoped.map((i) => [i.id, i]));
  const roots = scoped.filter((i) => !i.parent_id || !byId.has(i.parent_id));
  const childrenByParent = new Map<string, WebsiteNavigationItem[]>();

  for (const item of scoped) {
    if (item.parent_id && byId.has(item.parent_id) && item.parent_id !== item.id) {
      const list = childrenByParent.get(item.parent_id) ?? [];
      list.push(item);
      childrenByParent.set(item.parent_id, list);
    }
  }

  return roots.map((root) => ({
    ...root,
    children: childrenByParent.get(root.id) ?? [],
  }));
}

export const updateMediaMetadataSchema = z.object({
  id: z.string().uuid("Mídia inválida."),
  title: z.string().trim().min(2, "Informe um título para a imagem.").max(140),
  alt_text: z.string().trim().max(220).optional().nullable(),
  category: z.string().trim().min(2).max(48),
});

export const saveNavigationItemSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  location: z.enum(["header", "footer"]),
  parent_id: z.string().uuid().optional().nullable(),
  label: z.string().trim().min(1, "Informe o nome do item no menu.").max(60),
  href: z
    .string()
    .trim()
    .min(1, "Informe o destino (URL).")
    .max(300)
    .refine((v) => isSafeCmsHref(v), "URL inválida ou insegura. Use /site/... ou https://..."),
  is_external: z.boolean().optional().default(false),
  open_in_new_tab: z.boolean().optional().default(false),
  is_visible: z.boolean().optional().default(true),
});

export const reorderNavigationItemsSchema = z.object({
  ordered_ids: z.array(z.string().uuid()).min(1),
});
