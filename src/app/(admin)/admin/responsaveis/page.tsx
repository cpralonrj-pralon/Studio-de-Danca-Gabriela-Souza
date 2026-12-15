import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getAdminGuardianChangeRequests } from "@/lib/queries/portal";
import { getGuardiansList } from "@/lib/queries/school";
import { PageHeader } from "@/components/layout/page-header";
import { GuardianChangeRequestsPanel } from "@/components/guardians/guardian-change-requests-panel";
import { GuardiansManager } from "@/components/guardians/guardians-manager";

export default async function GuardiansPage() {
  const ctx = await requirePermission("guardians:view");
  const [res, changeReqRes] = await Promise.all([
    getGuardiansList(ctx.school.id),
    getAdminGuardianChangeRequests(ctx.school.id),
  ]);
  const canManage = hasPermission(ctx.user.role, "guardians:manage");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Responsáveis"
        description="Cadastro de responsáveis legais e financeiros com suporte a múltiplos alunos vinculados (ex.: irmãos) e revisão de solicitações do Portal."
      />

      {res.schemaMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0007_school_management.sql</code> no
          Supabase SQL Editor para ativar este módulo.
        </div>
      )}

      <GuardianChangeRequestsPanel
        requests={changeReqRes.items}
        canManage={canManage}
        schemaMissing={changeReqRes.schemaMissing}
      />

      <GuardiansManager guardians={res.items} canManage={canManage} />
    </div>
  );
}
