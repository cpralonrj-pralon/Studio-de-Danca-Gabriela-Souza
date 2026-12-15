import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getAttendanceWorkspaceData } from "@/lib/queries/school";
import { toSaoPauloDateKey } from "@/lib/formatters";
import { PageHeader } from "@/components/layout/page-header";
import { AttendanceWorkspace } from "@/components/school/attendance-workspace";

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ classId?: string; date?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await requirePermission("attendance:view");
  const attendanceDate = sp.date || toSaoPauloDateKey(new Date());

  const data = await getAttendanceWorkspaceData(ctx.school.id, sp.classId, attendanceDate);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Frequência"
        description="Registro de presença diária por turma (com acesso restrito às turmas do professor via RLS) e relatórios consolidados."
      />

      {data.schemaMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0007_school_management.sql</code> no
          Supabase SQL Editor para ativar este módulo.
        </div>
      )}

      <AttendanceWorkspace
        key={`${data.activeClassId ?? "none"}-${attendanceDate}`}
        classes={data.classes}
        activeClassId={data.activeClassId}
        attendanceDate={attendanceDate}
        roster={data.roster}
        existingMap={data.existingMap}
        reportRows={data.reportRows}
        canManage={hasPermission(ctx.user.role, "attendance:manage")}
      />
    </div>
  );
}
