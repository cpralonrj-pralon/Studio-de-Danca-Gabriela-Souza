"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { resolveTeacherIdForUser } from "@/lib/queries/notice-board";
import {
  deduplicateGuardianTargets,
  formatBoardNoticeBody,
  formatBoardNoticeTitle,
  publishNoticeSchema,
} from "@/lib/school/notice-board";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

/**
 * Publica um comunicado no Quadro de Avisos para os responsáveis vinculados
 * aos alunos de uma turma (ou de um aluno individual).
 *
 * Segurança:
 *   - Professores só podem publicar para turmas/alunos explicitamente vinculados ao seu perfil.
 *   - Cada responsável recebe o aviso via `public.notifications` com `guardian_id` preenchido,
 *     garantindo isolamento total no RLS do Portal do Responsável.
 */
export async function publishNoticeAction(
  input: unknown
): Promise<
  ActionResult<{
    batchId: string;
    deliveredGuardiansCount: number;
    studentsCount: number;
    studentsWithoutGuardianCount: number;
  }>
> {
  const ctx = await requirePermission("notices:manage");
  const parsed = publishNoticeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dados do comunicado inválidos.",
    };
  }

  const d = parsed.data;
  const admin = createAdminSupabaseClient();

  let teacherId: string | null = null;
  if (ctx.user.role === "teacher") {
    teacherId = await resolveTeacherIdForUser({
      schoolId: ctx.school.id,
      userId: ctx.user.id,
      userEmail: ctx.user.email,
    });
    if (!teacherId) {
      return {
        ok: false,
        error:
          "Seu login de professor ainda não está vinculado a um cadastro em Professores. Solicite à secretaria o vínculo pelo seu e-mail.",
      };
    }
  }

  let targetLabel = "";
  let targetStudents: Array<{ id: string; full_name: string }> = [];

  if (d.target_type === "class" && d.class_id) {
    let clsQuery = admin
      .from("classes")
      .select("id, name, teacher_id")
      .eq("id", d.class_id)
      .eq("school_id", ctx.school.id);

    if (ctx.user.role === "teacher" && teacherId) {
      clsQuery = clsQuery.eq("teacher_id", teacherId);
    }

    const { data: clsRow } = await clsQuery.maybeSingle();
    if (!clsRow) {
      return {
        ok: false,
        error: "Turma não encontrada ou sem autorização para o seu perfil.",
      };
    }

    targetLabel = clsRow.name as string;

    const { data: enrolledRows } = await admin
      .from("class_students")
      .select("student:students!inner(id, full_name)")
      .eq("school_id", ctx.school.id)
      .eq("class_id", clsRow.id)
      .eq("status", "active");

    targetStudents = ((enrolledRows ?? []) as Array<{
      student?: { id: string; full_name: string } | Array<{ id: string; full_name: string }> | null;
    }>)
      .map((r) => (Array.isArray(r.student) ? r.student[0] : r.student))
      .filter((s): s is { id: string; full_name: string } => Boolean(s));

    if (targetStudents.length === 0) {
      return {
        ok: false,
        error: `A turma "${targetLabel}" ainda não possui alunos ativos enturmados.`,
      };
    }
  } else if (d.target_type === "student" && d.student_id) {
    // Se for professor, verifica se o aluno está ativo em alguma turma vinculada a este professor!
    if (ctx.user.role === "teacher" && teacherId) {
      const { data: teacherClasses } = await admin
        .from("classes")
        .select("id")
        .eq("school_id", ctx.school.id)
        .eq("teacher_id", teacherId);

      const allowedIds = (teacherClasses ?? []).map((c) => c.id as string);
      if (allowedIds.length === 0) {
        return { ok: false, error: "Você não possui turmas vinculadas para enviar avisos." };
      }

      const { data: membership } = await admin
        .from("class_students")
        .select("id")
        .eq("school_id", ctx.school.id)
        .eq("student_id", d.student_id)
        .eq("status", "active")
        .in("class_id", allowedIds)
        .limit(1)
        .maybeSingle();

      if (!membership) {
        return {
          ok: false,
          error: "Sem permissão: este aluno não está enturmado em nenhuma das suas turmas.",
        };
      }
    }

    const { data: stRow } = await admin
      .from("students")
      .select("id, full_name")
      .eq("id", d.student_id)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!stRow) {
      return { ok: false, error: "Aluno não encontrado nesta escola." };
    }

    targetLabel = `Aluno: ${stRow.full_name as string}`;
    targetStudents = [{ id: stRow.id as string, full_name: stRow.full_name as string }];
  }

  const studentIds = targetStudents.map((s) => s.id);
  const studentNameById = new Map(targetStudents.map((s) => [s.id, s.full_name]));

  const { data: guardianLinks, error: linkErr } = await admin
    .from("student_guardians")
    .select("student_id, guardian_id")
    .eq("school_id", ctx.school.id)
    .in("student_id", studentIds);

  if (linkErr) {
    return { ok: false, error: `Falha ao consultar responsáveis vinculados: ${linkErr.message}` };
  }

  const rawLinks = ((guardianLinks ?? []) as Array<{ student_id: string; guardian_id: string }>).map(
    (l) => ({
      guardianId: l.guardian_id,
      studentId: l.student_id,
      studentName: studentNameById.get(l.student_id) ?? "Aluno",
    })
  );

  const studentsWithGuardian = new Set(rawLinks.map((l) => l.studentId));
  const studentsWithoutGuardianCount = Math.max(0, studentIds.length - studentsWithGuardian.size);

  const deliveries = deduplicateGuardianTargets(rawLinks);
  if (deliveries.length === 0) {
    return {
      ok: false,
      error:
        "Nenhum responsável está vinculado a este(s) aluno(s). Vincule um responsável na ficha do aluno antes de enviar avisos.",
    };
  }

  const batchId = randomUUID().replace(/-/g, "").slice(0, 12);
  const nowIso = new Date().toISOString();
  const formattedTitle = formatBoardNoticeTitle({
    category: d.category,
    targetLabel,
    title: d.title,
  });

  const rowsToInsert = deliveries.map((del) => ({
    school_id: ctx.school.id,
    guardian_id: del.guardianId,
    student_id: del.primaryStudentId,
    trigger_kind: "school_announcement" as const,
    channel: "portal" as const,
    dedup_key: `board:${batchId}:${del.guardianId}`,
    title: formattedTitle,
    body: formatBoardNoticeBody({
      body: d.body,
      authorName: ctx.user.full_name,
      authorRole: ctx.user.role,
      targetLabel,
      studentNames: del.studentNames,
    }),
    status: "sent" as const,
    scheduled_for: nowIso,
    sent_at: nowIso,
    created_by: ctx.user.id,
  }));

  const { error: insertErr } = await admin.from("notifications").insert(rowsToInsert);
  if (insertErr) {
    return { ok: false, error: `Falha ao publicar aviso: ${insertErr.message}` };
  }

  await admin.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "NOTICE_BOARD_PUBLISHED",
    entity_type: "notifications",
    entity_id: d.class_id ?? d.student_id ?? ctx.school.id,
    new_data: {
      batch_id: batchId,
      target_type: d.target_type,
      target_label: targetLabel,
      category: d.category,
      title: d.title,
      delivered_guardians_count: deliveries.length,
    },
  });

  revalidatePath("/admin/avisos");
  revalidatePath("/portal");
  revalidatePath("/portal/comunicados");
  for (const sid of studentIds) {
    revalidatePath(`/portal/alunos/${sid}`);
  }

  return {
    ok: true,
    data: {
      batchId,
      deliveredGuardiansCount: deliveries.length,
      studentsCount: studentIds.length,
      studentsWithoutGuardianCount,
    },
  };
}

/**
 * Remove um aviso publicado do Quadro de Avisos (e do Portal dos responsáveis destinatários).
 * Professores só podem remover avisos criados por eles mesmos.
 */
export async function deleteNoticeBatchAction(
  batchId: string
): Promise<ActionResult<{ deletedCount: number }>> {
  const ctx = await requirePermission("notices:manage");
  const cleanId = batchId.trim();
  if (!/^[a-f0-9]{8,32}$/i.test(cleanId)) {
    return { ok: false, error: "Identificador do aviso inválido." };
  }

  const admin = createAdminSupabaseClient();
  let query = admin
    .from("notifications")
    .delete()
    .eq("school_id", ctx.school.id)
    .like("dedup_key", `board:${cleanId}:%`);

  if (ctx.user.role === "teacher") {
    query = query.eq("created_by", ctx.user.id);
  }

  const { data, error } = await query.select("id");
  if (error) {
    return { ok: false, error: `Não foi possível excluir o aviso: ${error.message}` };
  }

  if (!data || data.length === 0) {
    return { ok: false, error: "Aviso não encontrado ou sem permissão para excluir." };
  }

  await admin.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "NOTICE_BOARD_DELETED",
    entity_type: "notifications",
    entity_id: ctx.school.id,
    new_data: { batch_id: cleanId, deleted_count: data.length },
  });

  revalidatePath("/admin/avisos");
  revalidatePath("/portal");
  revalidatePath("/portal/comunicados");

  return { ok: true, data: { deletedCount: data.length } };
}
