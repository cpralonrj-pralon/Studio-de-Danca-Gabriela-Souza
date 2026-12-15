import { SeoManager } from "@/components/cms/seo-manager";
import { PageHeader } from "@/components/layout/page-header";
import type { CmsMediaPickerItem } from "@/components/website/cms-image-field";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { getCmsDashboardSummary } from "@/lib/queries/cms";
import { getWebsiteAdminOverview } from "@/lib/queries/website";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WebsiteSeoAdminPage() {
  const ctx = await requireCmsPermission("website.view");
  const supabase = await createServerSupabaseClient();

  const [summary, overview, mediaRes] = await Promise.all([
    getCmsDashboardSummary(ctx.school.id),
    getWebsiteAdminOverview(ctx.school.id),
    supabase
      .from("website_media")
      .select("id, title, public_url, category, alt_text")
      .eq("school_id", ctx.school.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const mediaLibrary = (!mediaRes.error ? (mediaRes.data ?? []) : []) as CmsMediaPickerItem[];

  return (
    <div className="space-y-6">
      <PageHeader
        title="SEO & Indexação"
        description="Configure título SEO, meta description, imagem Open Graph, controle de indexação, sitemap.xml e robots.txt dinâmicos."
      />

      <SeoManager
        schoolName={ctx.school.name}
        initialSettings={summary.settings}
        pages={overview.pages}
        mediaLibrary={mediaLibrary}
        canManageSeo={ctx.can("website.manage_seo")}
        canPublish={ctx.can("website.publish")}
      />
    </div>
  );
}
