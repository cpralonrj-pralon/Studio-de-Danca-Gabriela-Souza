import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import {
  getEnrollmentsList,
  getGuardiansList,
  getModalitiesAndClasses,
  getStudentsList,
} from "@/lib/queries/school";
import { PageHeader } from "@/components/layout/page-header";
import { EnrollmentsManager } from "@/components/enrollment/enrollments-manager";

export default async function EnrollmentsPage() {
  const ctx = await requirePermission("enrollments:view");
  const [enrollmentsRes, studentsRes, guardiansRes, structure] = await Promise.all([
    getEnrollmentsList(ctx.school.id),
    getStudentsList(ctx.school.id, { page: 1, pageSize: 200 }),
    getGuardiansList(ctx.school.id),
    getModalitiesAndClasses(ctx.school.id),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Matrículas"
        description="Gestão completa de matrículas, renovações, transferências de turma, descontos/bolsas e histórico contratual."
      />

      {enrollmentsRes.schemaMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0007_school_management.sql</code> no
          Supabase SQL Editor para ativar este módulo.
        </div>
      )}

      <EnrollmentsManager
        enrollments={enrollmentsRes.items}
        historyByEnrollment={enrollmentsRes.historyByEnrollment}
        students={studentsRes.items.map((s) => ({ id: s.id, full_name: s.full_name }))}
        guardians={guardiansRes.items}
        modalities={structure.modalities}
        classes={structure.classes}
        canManage={hasPermission(ctx.user.role, "enrollments:manage")}
      />
    </div>
  );
}
