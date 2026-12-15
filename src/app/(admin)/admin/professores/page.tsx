import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getModalitiesAndClasses } from "@/lib/queries/school";
import { PageHeader } from "@/components/layout/page-header";
import { TeachersManager } from "@/components/school/teachers-manager";

export default async function TeachersPage() {
  const ctx = await requirePermission("classes:view");
  const supabase = await createServerSupabaseClient();

  const [data, { data: users }] = await Promise.all([
    getModalitiesAndClasses(ctx.school.id),
    supabase
      .from("users")
      .select("id, full_name, email, role")
      .eq("school_id", ctx.school.id)
      .eq("is_active", true)
      .order("full_name", { ascending: true }),
  ]);

  const classCountByTeacher: Record<string, number> = {};
  for (const c of data.classes) {
    if (c.teacher_id) {
      classCountByTeacher[c.teacher_id] = (classCountByTeacher[c.teacher_id] ?? 0) + 1;
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Professores"
        description="Cadastro de corpo docente, especialidades e vínculo de acesso restrito às turmas autorizadas."
      />

      {data.schemaMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0007_school_management.sql</code> no
          Supabase SQL Editor para ativar este módulo.
        </div>
      )}

      <TeachersManager
        teachers={data.teachers}
        teacherUsers={(users ?? []).map((u) => ({
          id: u.id,
          full_name: u.full_name,
          email: u.email,
        }))}
        classCountByTeacher={classCountByTeacher}
        canManage={hasPermission(ctx.user.role, "classes:manage")}
      />
    </div>
  );
}
