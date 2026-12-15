import {
  MediaLibraryManager,
  type MediaLibraryRecord,
} from "@/components/cms/media-library-manager";
import { PageHeader } from "@/components/layout/page-header";
import { findMediaUrlReferences } from "@/lib/cms/media-and-nav";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WebsiteMediaLibraryPage() {
  const ctx = await requireCmsPermission("website.view");
  const supabase = await createServerSupabaseClient();

  const [mediaRes, homeRes, pagesRes, postsRes, settingsRes] = await Promise.all([
    supabase
      .from("website_media")
      .select(
        "id, title, alt_text, category, mime_type, file_size_bytes, width, height, public_url, created_at"
      )
      .eq("school_id", ctx.school.id)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("website_home_sections")
      .select("internal_label, draft_config, published_config")
      .eq("school_id", ctx.school.id),
    supabase
      .from("website_pages")
      .select("title, slug, hero_banner_url, seo_og_image_url, content_json, draft_content_json")
      .eq("school_id", ctx.school.id),
    supabase
      .from("website_posts")
      .select("title, cover_image_url, content, draft_content")
      .eq("school_id", ctx.school.id),
    supabase
      .from("website_cms_settings")
      .select("default_og_image_url")
      .eq("school_id", ctx.school.id)
      .maybeSingle(),
  ]);

  const refSources = {
    homeSections: (homeRes.data ?? []) as Array<{
      internal_label: string;
      draft_config?: Record<string, unknown> | null;
      published_config?: Record<string, unknown> | null;
    }>,
    pages: (pagesRes.data ?? []) as Array<{
      title: string;
      slug: string;
      hero_banner_url?: string | null;
      seo_og_image_url?: string | null;
      content_json?: Record<string, unknown> | null;
      draft_content_json?: Record<string, unknown> | null;
    }>,
    posts: (postsRes.data ?? []) as Array<{
      title: string;
      cover_image_url?: string | null;
      content?: string | null;
      draft_content?: string | null;
    }>,
    defaultOgImageUrl: (settingsRes.data?.default_og_image_url as string | null) ?? null,
  };

  const items: MediaLibraryRecord[] = (!mediaRes.error ? (mediaRes.data ?? []) : []).map((row) => ({
    id: row.id as string,
    title: (row.title as string) || "Imagem",
    alt_text: (row.alt_text as string | null) ?? null,
    category: (row.category as string | null) ?? "geral",
    mime_type: (row.mime_type as string | null) ?? null,
    file_size_bytes: (row.file_size_bytes as number | null) ?? null,
    width: (row.width as number | null) ?? null,
    height: (row.height as number | null) ?? null,
    public_url: row.public_url as string,
    created_at: row.created_at as string,
    used_in: findMediaUrlReferences(row.public_url as string, refSources),
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Biblioteca de Imagens e Mídia"
        description="Envie, organize por categoria, substitua e reutilize imagens (JPG, PNG, WebP e SVG sanitizado) com proteção automática contra exclusão de arquivos em uso."
      />

      <MediaLibraryManager
        initialItems={items}
        canManage={ctx.can("website.manage_media")}
      />
    </div>
  );
}
