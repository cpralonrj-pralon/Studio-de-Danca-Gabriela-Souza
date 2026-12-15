import type { MetadataRoute } from "next";
import {
  buildPublicRobotsConfig,
  getPublicSiteBaseUrl,
} from "@/lib/cms/seo-and-governance";
import { resolvePublicSchool } from "@/lib/queries/website";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const baseUrl = getPublicSiteBaseUrl();

  try {
    const school = await resolvePublicSchool();
    if (!school) {
      return buildPublicRobotsConfig(baseUrl, true);
    }

    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from("website_cms_settings")
      .select("robots_allow_indexing")
      .eq("school_id", school.id)
      .maybeSingle();

    const allowIndexing = !error && data ? Boolean(data.robots_allow_indexing) : true;
    return buildPublicRobotsConfig(baseUrl, allowIndexing);
  } catch {
    return buildPublicRobotsConfig(baseUrl, true);
  }
}
