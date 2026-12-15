import { InstitutionalPagesManager } from "@/components/cms/pages-manager";
import { PageHeader } from "@/components/layout/page-header";
import type { CmsMediaPickerItem } from "@/components/website/cms-image-field";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WebsiteContentVersion } from "@/types/cms";
import type { WebsitePage } from "@/types/website";

export const dynamic = "force-dynamic";

export default async function WebsiteInstitutionalPagesPage() {
  const ctx = await requireCmsPermission("website.view");
  const supabase = await createServerSupabaseClient();

  const [pagesRes, mediaRes, versionsRes, settingsRes] = await Promise.all([
    supabase
      .from("website_pages")
      .select("*")
      .eq("school_id", ctx.school.id)
      .order("slug", { ascending: true }),
    supabase
      .from("website_media")
      .select("id, title, public_url, category, alt_text")
      .eq("school_id", ctx.school.id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("website_content_versions")
      .select("*, actor:users(full_name)")
      .eq("school_id", ctx.school.id)
      .eq("entity_type", "page")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("website_cms_settings")
      .select("require_approval_to_publish")
      .eq("school_id", ctx.school.id)
      .maybeSingle(),
  ]);

  const pages = (!pagesRes.error ? (pagesRes.data ?? []) : []) as WebsitePage[];
  const mediaLibrary = (!mediaRes.error ? (mediaRes.data ?? []) : []) as CmsMediaPickerItem[];
  const versionsByPage: Record<string, WebsiteContentVersion[]> = {};
  if (!versionsRes.error) {
    for (const raw of (versionsRes.data ?? []) as Array<
      WebsiteContentVersion & {
        actor?: { full_name?: string } | Array<{ full_name?: string }> | null;
      }
    >) {
      if (!raw.entity_id) continue;
      const actorObj = Array.isArray(raw.actor) ? raw.actor[0] : raw.actor;
      const entry: WebsiteContentVersion = {
        ...raw,
        actor_name: actorObj?.full_name ?? "Sistema",
      };
      if (!versionsByPage[raw.entity_id]) versionsByPage[raw.entity_id] = [];
      versionsByPage[raw.entity_id].push(entry);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Páginas Institucionais"
        description="Crie e edite páginas como Quem Somos, Nossa História, Estrutura da Escola e Perguntas Frequentes com modelos prontos e publicação sem deploy."
      />

      <InstitutionalPagesManager
        initialPages={pages}
        versionsByPage={versionsByPage}
        mediaLibrary={mediaLibrary}
        schoolName={ctx.school.name}
        canEdit={ctx.can("website.edit_pages")}
        canPublish={ctx.can("website.publish")}
        canApprove={ctx.can("website.approve")}
        canRestore={ctx.can("website.restore_versions")}
        requireApproval={Boolean(settingsRes.data?.require_approval_to_publish)}
      />
    </div>
  );
}
