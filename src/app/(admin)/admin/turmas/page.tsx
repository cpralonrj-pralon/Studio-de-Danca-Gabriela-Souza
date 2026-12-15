import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getModalitiesAndClasses } from "@/lib/queries/school";
import { PageHeader } from "@/components/layout/page-header";
import { ClassesAndModalitiesManager } from "@/components/school/classes-modalities-manager";

export default async function ClassesPage() {
  const ctx = await requirePermission("classes:view");
  const data = await getModalitiesAndClasses(ctx.school.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Turmas e Modalidades"
        description="Gerencie modalidades de dança, turmas, salas, grade horária e controle automático de capacidade."
      />

      {data.schemaMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0007_school_management.sql</code> no
          Supabase SQL Editor para ativar este módulo.
        </div>
      )}

      <ClassesAndModalitiesManager
        modalities={data.modalities}
        classes={data.classes}
        teachers={data.teachers}
        canManage={hasPermission(ctx.user.role, "classes:manage")}
      />
    </div>
  );
}
