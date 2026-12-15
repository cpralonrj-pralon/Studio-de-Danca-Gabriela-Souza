import type { MetadataRoute } from "next";
import {
  buildPublicSitemapEntries,
  getPublicSiteBaseUrl,
} from "@/lib/cms/seo-and-governance";
import { resolvePublicSchool } from "@/lib/queries/website";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getPublicSiteBaseUrl();

  try {
    const school = await resolvePublicSchool();
    if (!school) {
      return buildPublicSitemapEntries(baseUrl, {
        robotsAllowIndexing: true,
        pages: [],
        posts: [],
      });
    }

    const admin = createAdminSupabaseClient();
    const [settingsRes, pagesRes, postsRes] = await Promise.all([
      admin
        .from("website_cms_settings")
        .select("robots_allow_indexing")
        .eq("school_id", school.id)
        .maybeSingle(),
      admin
        .from("website_pages")
        .select("slug, is_published, allow_indexing, updated_at")
        .eq("school_id", school.id)
        .eq("is_published", true),
      admin
        .from("website_posts")
        .select("slug, status, scheduled_for, allow_indexing, updated_at, published_at")
        .eq("school_id", school.id)
        .in("status", ["published", "scheduled"]),
    ]);

    const robotsAllowIndexing =
      !settingsRes.error && settingsRes.data
        ? Boolean(settingsRes.data.robots_allow_indexing)
        : true;

    return buildPublicSitemapEntries(baseUrl, {
      robotsAllowIndexing,
      pages: (!pagesRes.error ? (pagesRes.data ?? []) : []) as Array<{
        slug: string;
        is_published: boolean;
        allow_indexing?: boolean;
        updated_at?: string | null;
      }>,
      posts: (!postsRes.error ? (postsRes.data ?? []) : []) as Array<{
        slug: string;
        status: string;
        scheduled_for?: string | null;
        allow_indexing?: boolean;
        updated_at?: string | null;
        published_at?: string | null;
      }>,
    });
  } catch {
    return buildPublicSitemapEntries(baseUrl, {
      robotsAllowIndexing: true,
      pages: [],
      posts: [],
    });
  }
}
