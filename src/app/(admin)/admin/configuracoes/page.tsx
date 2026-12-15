import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AuditLog, UserProfile } from "@/types/domain";
import { PageHeader } from "@/components/layout/page-header";
import { SettingsPanel } from "@/components/settings/settings-panel";

export default async function SettingsPage() {
  const ctx = await requirePermission("settings:manage");
  const supabase = await createServerSupabaseClient();

  const [{ data: users }, { data: logs }] = await Promise.all([
    supabase
      .from("users")
      .select("*")
      .eq("school_id", ctx.school.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("audit_logs")
      .select("*")
      .eq("school_id", ctx.school.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Configurações"
        description="Gerencie identidade da escola, nome do sistema, perfis de acesso e trilha de auditoria."
      />
      <SettingsPanel
        school={ctx.school}
        settings={ctx.settings}
        users={(users ?? []) as UserProfile[]}
        currentUserId={ctx.user.id}
        auditLogs={(logs ?? []) as AuditLog[]}
      />
    </div>
  );
}
