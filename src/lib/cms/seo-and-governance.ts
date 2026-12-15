import { z } from "zod";
import { isSafeCmsHref } from "@/lib/cms/home-blocks";
import { CMS_PERMISSIONS } from "@/lib/cms/permissions";
import { resolvePublicPageHref } from "@/lib/cms/page-templates";

export function getPublicSiteBaseUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.trim()}` : "");

  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

export interface SitemapSourceData {
  robotsAllowIndexing: boolean;
  pages: Array<{
    slug: string;
    is_published: boolean;
    allow_indexing?: boolean;
    updated_at?: string | null;
  }>;
  posts: Array<{
    slug: string;
    status: string;
    scheduled_for?: string | null;
    allow_indexing?: boolean;
    updated_at?: string | null;
    published_at?: string | null;
  }>;
}

export interface SitemapItemEntry {
  url: string;
  lastModified: Date;
  changeFrequency: "daily" | "weekly" | "monthly";
  priority: number;
}

const STATIC_PUBLIC_PATHS: Array<{
  path: string;
  changeFrequency: "daily" | "weekly" | "monthly";
  priority: number;
}> = [
  { path: "/", changeFrequency: "daily", priority: 1.0 },
  { path: "/site", changeFrequency: "daily", priority: 0.95 },
  { path: "/site/modalidades", changeFrequency: "weekly", priority: 0.85 },
  { path: "/site/turmas", changeFrequency: "weekly", priority: 0.8 },
  { path: "/site/professores", changeFrequency: "monthly", priority: 0.75 },
  { path: "/site/espetaculos", changeFrequency: "weekly", priority: 0.85 },
  { path: "/site/galeria", changeFrequency: "weekly", priority: 0.7 },
  { path: "/site/noticias", changeFrequency: "daily", priority: 0.85 },
  { path: "/site/sobre", changeFrequency: "monthly", priority: 0.75 },
  { path: "/site/contato", changeFrequency: "monthly", priority: 0.75 },
  { path: "/site/aula-experimental", changeFrequency: "monthly", priority: 0.9 },
  { path: "/site/pre-matricula", changeFrequency: "monthly", priority: 0.9 },
];

export function buildPublicSitemapEntries(
  baseUrl: string,
  data: SitemapSourceData
): SitemapItemEntry[] {
  if (!data.robotsAllowIndexing) {
    return [];
  }

  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const now = new Date();
  const seen = new Set<string>();
  const entries: SitemapItemEntry[] = [];

  function pushEntry(
    path: string,
    lastModified: Date,
    changeFrequency: "daily" | "weekly" | "monthly",
    priority: number
  ) {
    const fullUrl = `${normalizedBase}${path.startsWith("/") ? path : `/${path}`}`;
    if (seen.has(fullUrl)) return;
    seen.add(fullUrl);
    entries.push({ url: fullUrl, lastModified, changeFrequency, priority });
  }

  for (const s of STATIC_PUBLIC_PATHS) {
    pushEntry(s.path, now, s.changeFrequency, s.priority);
  }

  for (const page of data.pages) {
    if (!page.is_published || page.allow_indexing === false) continue;
    const href = resolvePublicPageHref(page.slug);
    const mod = page.updated_at ? new Date(page.updated_at) : now;
    pushEntry(href, Number.isNaN(mod.getTime()) ? now : mod, "weekly", 0.75);
  }

  const nowMs = now.getTime();
  for (const post of data.posts) {
    if (post.allow_indexing === false) continue;
    const isVisible =
      post.status === "published" ||
      (post.status === "scheduled" &&
        Boolean(post.scheduled_for) &&
        new Date(post.scheduled_for!).getTime() <= nowMs);
    if (!isVisible) continue;
    const rawDate = post.updated_at || post.published_at;
    const mod = rawDate ? new Date(rawDate) : now;
    pushEntry(`/site/noticias/${post.slug}`, Number.isNaN(mod.getTime()) ? now : mod, "weekly", 0.8);
  }

  return entries;
}

export function buildPublicRobotsConfig(baseUrl: string, allowIndexing: boolean) {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const privateDisallow = [
    "/admin",
    "/admin/",
    "/portal",
    "/portal/",
    "/api/",
    "/login",
    "/esqueci-senha",
    "/redefinir-senha",
    "/comprovantes/",
  ];

  if (!allowIndexing) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
      sitemap: `${normalizedBase}/sitemap.xml`,
    };
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: privateDisallow,
    },
    sitemap: `${normalizedBase}/sitemap.xml`,
  };
}

export const saveSeoSettingsSchema = z.object({
  default_seo_title: z.string().trim().max(120).optional().nullable(),
  default_seo_description: z.string().trim().max(260).optional().nullable(),
  default_og_image_url: z
    .string()
    .trim()
    .max(600)
    .optional()
    .nullable()
    .refine((v) => !v || isSafeCmsHref(v), "URL da imagem Open Graph inválida."),
  robots_allow_indexing: z.boolean(),
});

export const savePublicationSettingsSchema = z.object({
  require_approval_to_publish: z.boolean(),
});

export const saveCollaboratorCmsPermissionsSchema = z.object({
  target_user_id: z.string().uuid("Usuário inválido."),
  grants: z.record(z.enum(CMS_PERMISSIONS), z.boolean()),
});
