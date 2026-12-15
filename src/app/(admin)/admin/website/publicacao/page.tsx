import {
  PublicationGovernanceManager,
  type PendingApprovalItem,
  type StaffCmsPermissionRow,
} from "@/components/cms/publication-governance-manager";
import { PageHeader } from "@/components/layout/page-header";
import {
  CMS_PERMISSIONS,
  resolveEffectiveCmsPermissions,
  type CmsPermission,
} from "@/lib/cms/permissions";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { getCmsDashboardSummary } from "@/lib/queries/cms";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { UserRole } from "@/types/domain";

export const dynamic = "force-dynamic";

export default async function WebsitePublicationSettingsPage() {
  const ctx = await requireCmsPermission("website.view");
  const supabase = await createServerSupabaseClient();

  const [summary, pendingHomeRes, pendingPagesRes, pendingPostsRes, staffRes, overridesRes] =
    await Promise.all([
      getCmsDashboardSummary(ctx.school.id),
      supabase
        .from("website_home_sections")
        .select("id, internal_label, updated_at")
        .eq("school_id", ctx.school.id)
        .eq("status", "pending_approval"),
      supabase
        .from("website_pages")
        .select("id, title, updated_at")
        .eq("school_id", ctx.school.id)
        .eq("status", "pending_approval"),
      supabase
        .from("website_posts")
        .select("id, title, updated_at")
        .eq("school_id", ctx.school.id)
        .eq("status", "pending_approval"),
      ctx.user.role === "admin"
        ? supabase
            .from("users")
            .select("id, full_name, email, role")
            .eq("school_id", ctx.school.id)
            .eq("is_active", true)
            .neq("role", "admin")
            .neq("role", "guardian")
            .order("full_name", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      ctx.user.role === "admin"
        ? supabase
            .from("user_permissions")
            .select("user_id, permission_code, granted")
            .eq("school_id", ctx.school.id)
            .like("permission_code", "website.%")
        : Promise.resolve({ data: [], error: null }),
    ]);

  const pendingItems: PendingApprovalItem[] = [
    ...(!pendingHomeRes.error
      ? (pendingHomeRes.data ?? []).map((h) => ({
          entityType: "home_section" as const,
          entityId: h.id as string,
          title: h.internal_label as string,
          updatedAt: h.updated_at as string,
        }))
      : []),
    ...(!pendingPagesRes.error
      ? (pendingPagesRes.data ?? []).map((p) => ({
          entityType: "page" as const,
          entityId: p.id as string,
          title: p.title as string,
          updatedAt: p.updated_at as string,
        }))
      : []),
    ...(!pendingPostsRes.error
      ? (pendingPostsRes.data ?? []).map((p) => ({
          entityType: "post" as const,
          entityId: p.id as string,
          title: p.title as string,
          updatedAt: p.updated_at as string,
        }))
      : []),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const overridesByUser = new Map<
    string,
    Array<{ permission_code: string; granted: boolean }>
  >();
  for (const row of (overridesRes.data ?? []) as Array<{
    user_id: string;
    permission_code: string;
    granted: boolean;
  }>) {
    const list = overridesByUser.get(row.user_id) ?? [];
    list.push({ permission_code: row.permission_code, granted: row.granted });
    overridesByUser.set(row.user_id, list);
  }

  const staffList: StaffCmsPermissionRow[] = (
    (staffRes.data ?? []) as Array<{
      id: string;
      full_name: string;
      email: string;
      role: UserRole;
    }>
  ).map((u) => {
    const permSet = resolveEffectiveCmsPermissions(u.role, overridesByUser.get(u.id) ?? []);
    const effective = Object.fromEntries(
      CMS_PERMISSIONS.map((p) => [p, permSet.has(p)])
    ) as Record<CmsPermission, boolean>;
    return {
      ...u,
      effectivePermissions: effective,
    };
  });

  const myPermissions = Object.fromEntries(
    CMS_PERMISSIONS.map((p) => [p, ctx.can(p)])
  ) as Record<CmsPermission, boolean>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Publicação, Aprovação & Permissões CMS"
        description="Gerencie a fila de aprovação editorial, revalide o cache público sem deploy e controle permissões individuais de colaboradores."
      />

      <PublicationGovernanceManager
        initialRequireApproval={Boolean(summary.settings?.require_approval_to_publish)}
        pendingItems={pendingItems}
        recentLogs={summary.recentLogs}
        staffList={staffList}
        myPermissions={myPermissions}
        isAdmin={ctx.user.role === "admin"}
        canApprove={ctx.can("website.approve")}
        canPublish={ctx.can("website.publish")}
      />
    </div>
  );
}
