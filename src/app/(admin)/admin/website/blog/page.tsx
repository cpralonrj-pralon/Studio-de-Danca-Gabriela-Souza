import { BlogManager } from "@/components/cms/blog-manager";
import { PageHeader } from "@/components/layout/page-header";
import type { CmsMediaPickerItem } from "@/components/website/cms-image-field";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { getBlogAdminBundle } from "@/lib/queries/cms";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WebsiteBlogAdminPage() {
  const ctx = await requireCmsPermission("website.view");
  const supabase = await createServerSupabaseClient();

  const [bundle, mediaRes] = await Promise.all([
    getBlogAdminBundle(ctx.school.id),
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
        title="Gerenciador de Blog"
        description="Crie, edite, agende, pré-visualize e publique artigos com editor rico, categorias, tags, SEO e histórico de versões."
      />

      <BlogManager
        initialPosts={bundle.posts}
        initialCategories={bundle.categories}
        initialTags={bundle.tags}
        versionsByPost={bundle.versionsByPost}
        mediaLibrary={mediaLibrary}
        currentUserName={ctx.user.full_name}
        canManageBlog={ctx.can("website.manage_blog")}
        canPublish={ctx.can("website.publish")}
        canApprove={ctx.can("website.approve")}
        canRestore={ctx.can("website.restore_versions")}
        requireApproval={bundle.requireApproval}
      />
    </div>
  );
}
