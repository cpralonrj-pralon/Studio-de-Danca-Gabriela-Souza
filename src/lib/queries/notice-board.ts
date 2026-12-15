import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  groupBoardNotifications,
  type NoticeBoardPostSummary,
  type RawBoardNotificationRow,
} from "@/lib/school/notice-board";
import type { UserRole } from "@/types/domain";

export interface NoticeBoardClassOption {
  id: string;
  name: string;
  modality_name: string;
  teacher_name: string | null;
  active_students_count: number;
  linked_guardians_count: number;
}

export interface NoticeBoardStudentOption {
  id: string;
  full_name: string;
  class_names: string[];
  guardians_count: number;
}

export interface NoticeBoardPageData {
  isTeacherScoped: boolean;
  teacherRecordMissing: boolean;
  classes: NoticeBoardClassOption[];
  students: NoticeBoardStudentOption[];
  posts: NoticeBoardPostSummary[];
}

/**
 * Resolve o registro em `teachers` para um usuário com perfil `teacher`,
 * realizando auto-vínculo seguro por e-mail verificado na mesma escola quando `user_id IS NULL`.
 */
export async function resolveTeacherIdForUser(params: {
  schoolId: string;
  userId: string;
  userEmail: string;
}): Promise<string | null> {
  const admin = createAdminSupabaseClient();

  const { data: linked } = await admin
    .from("teachers")
    .select("id")
    .eq("school_id", params.schoolId)
    .eq("user_id", params.userId)
    .maybeSingle();

  if (linked?.id) return linked.id as string;

  const normalizedEmail = params.userEmail.trim();
  if (!normalizedEmail) return null;

  const { data: unlinkedByEmail } = await admin
    .from("teachers")
    .select("id")
    .eq("school_id", params.schoolId)
    .is("user_id", null)
    .ilike("email", normalizedEmail)
    .limit(1)
    .maybeSingle();

  if (unlinkedByEmail?.id) {
    await admin
      .from("teachers")
      .update({ user_id: params.userId })
      .eq("id", unlinkedByEmail.id)
      .is("user_id", null);
    return unlinkedByEmail.id as string;
  }

  return null;
}

export async function getNoticeBoardData(params: {
  schoolId: string;
  userId: string;
  userEmail: string;
  userRole: UserRole;
}): Promise<NoticeBoardPageData> {
  const admin = createAdminSupabaseClient();
  const isTeacherScoped = params.userRole === "teacher";

  let teacherId: string | null = null;
  if (isTeacherScoped) {
    teacherId = await resolveTeacherIdForUser({
      schoolId: params.schoolId,
      userId: params.userId,
      userEmail: params.userEmail,
    });
  }

  // 1. Carrega turmas autorizadas (professor vê somente suas turmas!)
  let classesQuery = admin
    .from("classes")
    .select(
      `
      id, name, teacher_id,
      modality:modalities(name),
      teacher:teachers(full_name)
    `
    )
    .eq("school_id", params.schoolId)
    .in("status", ["active", "full"])
    .order("name", { ascending: true });

  if (isTeacherScoped) {
    if (!teacherId) {
      return {
        isTeacherScoped: true,
        teacherRecordMissing: true,
        classes: [],
        students: [],
        posts: [],
      };
    }
    classesQuery = classesQuery.eq("teacher_id", teacherId);
  }

  const { data: rawClasses } = await classesQuery;
  const classRows = (rawClasses ?? []) as Array<{
    id: string;
    name: string;
    teacher_id: string | null;
    modality?: { name?: string } | Array<{ name?: string }> | null;
    teacher?: { full_name?: string } | Array<{ full_name?: string }> | null;
  }>;

  const allowedClassIds = classRows.map((c) => c.id);

  // 2. Carrega alunos ativos dessas turmas + vínculos com responsáveis
  const [classStudentsRes, linksRes, notifRes, staffUsersRes] = await Promise.all([
    allowedClassIds.length > 0
      ? admin
          .from("class_students")
          .select("class_id, student_id, student:students!inner(id, full_name, status)")
          .eq("school_id", params.schoolId)
          .eq("status", "active")
          .in("class_id", allowedClassIds)
      : Promise.resolve({ data: [] }),
    admin
      .from("student_guardians")
      .select("student_id, guardian_id")
      .eq("school_id", params.schoolId),
    (() => {
      let q = admin
        .from("notifications")
        .select("id, title, body, dedup_key, guardian_id, student_id, read_at, created_by, created_at")
        .eq("school_id", params.schoolId)
        .like("dedup_key", "board:%")
        .order("created_at", { ascending: false })
        .limit(400);
      if (isTeacherScoped) {
        q = q.eq("created_by", params.userId);
      }
      return q;
    })(),
    admin.from("users").select("id, full_name").eq("school_id", params.schoolId),
  ]);

  const guardiansByStudent = new Map<string, Set<string>>();
  for (const l of (linksRes.data ?? []) as Array<{ student_id: string; guardian_id: string }>) {
    let set = guardiansByStudent.get(l.student_id);
    if (!set) {
      set = new Set();
      guardiansByStudent.set(l.student_id, set);
    }
    set.add(l.guardian_id);
  }

  const classNameById = new Map<string, string>(classRows.map((c) => [c.id, c.name]));
  const studentsByClass = new Map<string, Set<string>>();
  const guardiansByClass = new Map<string, Set<string>>();
  const studentMap = new Map<string, NoticeBoardStudentOption>();

  for (const row of (classStudentsRes.data ?? []) as Array<{
    class_id: string;
    student_id: string;
    student?: { id: string; full_name: string; status: string } | Array<{ id: string; full_name: string; status: string }> | null;
  }>) {
    const st = Array.isArray(row.student) ? row.student[0] : row.student;
    if (!st) continue;

    let stSet = studentsByClass.get(row.class_id);
    if (!stSet) {
      stSet = new Set();
      studentsByClass.set(row.class_id, stSet);
    }
    stSet.add(st.id);

    const gSetForStudent = guardiansByStudent.get(st.id) ?? new Set<string>();
    let clsGSet = guardiansByClass.get(row.class_id);
    if (!clsGSet) {
      clsGSet = new Set();
      guardiansByClass.set(row.class_id, clsGSet);
    }
    for (const gid of gSetForStudent) clsGSet.add(gid);

    const clsName = classNameById.get(row.class_id) ?? "Turma";
    const existingSt = studentMap.get(st.id);
    if (!existingSt) {
      studentMap.set(st.id, {
        id: st.id,
        full_name: st.full_name,
        class_names: [clsName],
        guardians_count: gSetForStudent.size,
      });
    } else if (!existingSt.class_names.includes(clsName)) {
      existingSt.class_names.push(clsName);
    }
  }

  const classes: NoticeBoardClassOption[] = classRows.map((c) => {
    const mod = Array.isArray(c.modality) ? c.modality[0] : c.modality;
    const tch = Array.isArray(c.teacher) ? c.teacher[0] : c.teacher;
    return {
      id: c.id,
      name: c.name,
      modality_name: mod?.name ?? "Modalidade",
      teacher_name: tch?.full_name ?? null,
      active_students_count: studentsByClass.get(c.id)?.size ?? 0,
      linked_guardians_count: guardiansByClass.get(c.id)?.size ?? 0,
    };
  });

  const students = Array.from(studentMap.values()).sort((a, b) =>
    a.full_name.localeCompare(b.full_name, "pt-BR")
  );

  const authorNameById = new Map<string, string>(
    ((staffUsersRes.data ?? []) as Array<{ id: string; full_name: string }>).map((u) => [
      u.id,
      u.full_name,
    ])
  );

  const rawNotifs: RawBoardNotificationRow[] = (
    (notifRes.data ?? []) as Array<RawBoardNotificationRow>
  ).map((n) => ({
    ...n,
    author_name: n.created_by ? (authorNameById.get(n.created_by) ?? "Professor(a)") : "Escola",
  }));

  return {
    isTeacherScoped,
    teacherRecordMissing: false,
    classes,
    students,
    posts: groupBoardNotifications(rawNotifs),
  };
}
