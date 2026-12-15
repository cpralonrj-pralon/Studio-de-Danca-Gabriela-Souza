import { HomeVisualEditor } from "@/components/cms/home-visual-editor";
import { PageHeader } from "@/components/layout/page-header";
import type { CmsMediaPickerItem } from "@/components/website/cms-image-field";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { getHomeSectionsForAdmin } from "@/lib/queries/cms";
import { getPublicWebsiteData } from "@/lib/queries/website";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function WebsiteHomeVisualEditorPage() {
  const ctx = await requireCmsPermission("website.view");
  const supabase = await createServerSupabaseClient();

  const [homeRes, publicData, mediaRes, settingsRes] = await Promise.all([
    getHomeSectionsForAdmin(ctx.school.id),
    getPublicWebsiteData(),
    supabase
      .from("website_media")
      .select("id, title, public_url, category, alt_text")
      .eq("school_id", ctx.school.id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("website_cms_settings")
      .select("require_approval_to_publish")
      .eq("school_id", ctx.school.id)
      .maybeSingle(),
  ]);

  const mediaLibrary = (!mediaRes.error ? (mediaRes.data ?? []) : []) as CmsMediaPickerItem[];
  const requireApproval = Boolean(settingsRes.data?.require_approval_to_publish);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Editor Visual da Página Principal"
        description="Edite textos, imagens, depoimentos, cursos e ordem das seções sem código. Salve rascunhos, pré-visualize em desktop, tablet ou celular e publique sem deploy."
      />

      {!homeRes.ready ? (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardContent className="p-4 text-sm text-amber-950">
            Aplique <code>supabase/migrations/0013_website_cms_enterprise.sql</code> para habilitar
            o editor visual por blocos da Página Principal.
          </CardContent>
        </Card>
      ) : (
        <HomeVisualEditor
          initialSections={homeRes.sections}
          publicData={publicData}
          mediaLibrary={mediaLibrary}
          canEdit={ctx.can("website.edit_home")}
          canPublish={ctx.can("website.publish")}
          canApprove={ctx.can("website.approve")}
          requireApproval={requireApproval}
        />
      )}
    </div>
  );
}
