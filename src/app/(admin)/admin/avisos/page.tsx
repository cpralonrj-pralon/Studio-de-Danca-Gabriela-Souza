import { hasPermission } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { getNoticeBoardData } from "@/lib/queries/notice-board";
import { PageHeader } from "@/components/layout/page-header";
import { NoticeBoardClient } from "@/components/school/notice-board-client";

export const dynamic = "force-dynamic";

export default async function NoticeBoardPage() {
  const ctx = await requirePermission("notices:view");
  const data = await getNoticeBoardData({
    schoolId: ctx.school.id,
    userId: ctx.user.id,
    userEmail: ctx.user.email,
    userRole: ctx.user.role,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quadro de Avisos"
        description={
          data.isTeacherScoped
            ? "Publique comunicados e recados das suas turmas diretamente para o Portal dos responsáveis vinculados aos seus alunos."
            : "Publique comunicados direcionados por turma ou aluno diretamente no Portal dos responsáveis vinculados."
        }
      />

      <NoticeBoardClient
        data={data}
        currentUserId={ctx.user.id}
        canManage={hasPermission(ctx.user.role, "notices:manage")}
      />
    </div>
  );
}
