import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getModalitiesAndClasses, getStudentsList } from "@/lib/queries/school";
import { PageHeader } from "@/components/layout/page-header";
import { StudentsManager } from "@/components/students/students-manager";

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    status?: string;
    modalityId?: string;
    classId?: string;
    sort?: string;
    page?: string;
  }>;
}) {
  const sp = await searchParams;
  const ctx = await requirePermission("students:view");
  const canManage = hasPermission(ctx.user.role, "students:manage");

  const page = Math.max(1, Number(sp.page ?? "1") || 1);
  const sort =
    sp.sort === "name_desc" || sp.sort === "joined_desc" ? sp.sort : "name_asc";

  const [studentsRes, structure] = await Promise.all([
    getStudentsList(ctx.school.id, {
      search: sp.search,
      status: sp.status,
      modalityId: sp.modalityId,
      classId: sp.classId,
      sort,
      page,
      pageSize: 25,
    }),
    getModalitiesAndClasses(ctx.school.id),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alunos"
        description="Cadastro completo de alunos, filtros por turma e modalidade, ficha em 8 abas e exportação."
      />

      {studentsRes.schemaMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0007_school_management.sql</code> no
          Supabase SQL Editor para ativar o módulo de Gestão Escolar.
        </div>
      )}

      <StudentsManager
        students={studentsRes.items}
        total={studentsRes.total}
        page={studentsRes.page}
        pageSize={studentsRes.pageSize}
        modalities={structure.modalities}
        classes={structure.classes}
        canManage={canManage}
        initialFilters={{
          search: sp.search ?? "",
          status: sp.status ?? "",
          modalityId: sp.modalityId ?? "",
          classId: sp.classId ?? "",
          sort,
        }}
      />
    </div>
  );
}
