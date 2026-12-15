import { VersionHistoryManager } from "@/components/cms/version-history-manager";
import { PageHeader } from "@/components/layout/page-header";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WebsiteContentVersion } from "@/types/cms";

export const dynamic = "force-dynamic";

export default async function WebsiteHistoryAdminPage() {
  const ctx = await requireCmsPermission("website.view");
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("website_content_versions")
    .select("*, actor:users(full_name)")
    .eq("school_id", ctx.school.id)
    .order("created_at", { ascending: false })
    .limit(150);

  const versions: WebsiteContentVersion[] = (
    !error
      ? ((data ?? []) as Array<
          WebsiteContentVersion & {
            actor?: { full_name?: string } | Array<{ full_name?: string }> | null;
          }
        >)
      : []
  ).map((v) => {
    const actorObj = Array.isArray(v.actor) ? v.actor[0] : v.actor;
    return { ...v, actor_name: actorObj?.full_name ?? "Sistema" };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Histórico de Alterações e Versões"
        description="Consulte quem alterou cada conteúdo, compare versões anteriores e restaure com auditoria imutável."
      />

      <VersionHistoryManager
        versions={versions}
        canRestore={ctx.can("website.restore_versions")}
      />
    </div>
  );
}
