import { createServerSupabaseClient } from "@/lib/supabase/server";
import { calculateEffectiveMonthlyFeeCents } from "@/lib/school/formatters";
import type { DashboardPeriod } from "./analytics";
import type {
  AttendanceRecord,
  ClassRecord,
  ClassScheduleRecord,
  ClassWithDetails,
  EnrollmentHistoryRecord,
  EnrollmentListItem,
  GuardianRecord,
  ModalityRecord,
  SchoolDashboardStats,
  StudentDocumentRecord,
  StudentGuardianLink,
  StudentListItem,
  StudentRecord,
  TeacherRecord,
} from "@/types/school";

export interface StudentFilterParams {
  search?: string;
  status?: string;
  modalityId?: string;
  classId?: string;
  sort?: "name_asc" | "name_desc" | "joined_desc";
  page?: number;
  pageSize?: number;
}

export async function getStudentsList(
  schoolId: string,
  filters: StudentFilterParams = {}
): Promise<{
  items: StudentListItem[];
  total: number;
  page: number;
  pageSize: number;
  schemaMissing?: boolean;
}> {
  const supabase = await createServerSupabaseClient();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(Math.max(1, filters.pageSize ?? 25), 200);

  const { data: students, error } = await supabase
    .from("students")
    .select("*")
    .eq("school_id", schoolId)
    .order("full_name", { ascending: true });

  if (error) {
    return { items: [], total: 0, page, pageSize, schemaMissing: true };
  }

  const [{ data: links }, { data: classStudents }, { data: enrollments }] = await Promise.all([
    supabase
      .from("student_guardians")
      .select("student_id, is_primary_contact, guardians(full_name)")
      .eq("school_id", schoolId),
    supabase
      .from("class_students")
      .select("student_id, class_id, status, classes!inner(id, name, modality_id, modalities!inner(name))")
      .eq("school_id", schoolId)
      .eq("status", "active"),
    supabase
      .from("enrollments")
      .select("student_id, modality_id, status, monthly_fee_cents, discount_cents, discount_percent, scholarship_percent")
      .eq("school_id", schoolId)
      .eq("status", "active"),
  ]);

  const guardianMap = new Map<string, { count: number; primaryName: string | null }>();
  for (const row of links ?? []) {
    const g = Array.isArray(row.guardians) ? row.guardians[0] : row.guardians;
    const prev = guardianMap.get(row.student_id) ?? { count: 0, primaryName: null };
    prev.count += 1;
    if (row.is_primary_contact || !prev.primaryName) {
      prev.primaryName = g?.full_name ?? prev.primaryName;
    }
    guardianMap.set(row.student_id, prev);
  }

  const classMap = new Map<
    string,
    Array<{ id: string; name: string; modality_id: string; modality_name: string }>
  >();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const cs of (classStudents ?? []) as any[]) {
    const cls = Array.isArray(cs.classes) ? cs.classes[0] : cs.classes;
    if (!cls) continue;
    const mod = Array.isArray(cls.modalities) ? cls.modalities[0] : cls.modalities;
    const list = classMap.get(cs.student_id) ?? [];
    list.push({
      id: cls.id,
      name: cls.name,
      modality_id: cls.modality_id,
      modality_name: mod?.name ?? "—",
    });
    classMap.set(cs.student_id, list);
  }

  const enrollmentMap = new Map<
    string,
    { count: number; monthlyCents: number; modalityIds: Set<string> }
  >();
  for (const en of enrollments ?? []) {
    const prev = enrollmentMap.get(en.student_id) ?? {
      count: 0,
      monthlyCents: 0,
      modalityIds: new Set<string>(),
    };
    prev.count += 1;
    prev.monthlyCents += calculateEffectiveMonthlyFeeCents({
      monthly_fee_cents: en.monthly_fee_cents,
      discount_cents: en.discount_cents,
      discount_percent: Number(en.discount_percent ?? 0),
      scholarship_percent: Number(en.scholarship_percent ?? 0),
    });
    prev.modalityIds.add(en.modality_id);
    enrollmentMap.set(en.student_id, prev);
  }

  let items: Array<StudentListItem & { _modalityIds: Set<string> }> = (
    (students ?? []) as StudentRecord[]
  ).map((st) => {
    const gInfo = guardianMap.get(st.id) ?? { count: 0, primaryName: null };
    const clsList = classMap.get(st.id) ?? [];
    const enInfo = enrollmentMap.get(st.id) ?? {
      count: 0,
      monthlyCents: 0,
      modalityIds: new Set<string>(),
    };
    const allModalityIds = new Set<string>(enInfo.modalityIds);
    for (const c of clsList) allModalityIds.add(c.modality_id);

    return {
      ...st,
      guardians_count: gInfo.count,
      primary_guardian_name: gInfo.primaryName,
      active_classes: clsList.map((c) => ({
        id: c.id,
        name: c.name,
        modality_name: c.modality_name,
      })),
      active_enrollments_count: enInfo.count,
      monthly_commitment_cents: enInfo.monthlyCents,
      _modalityIds: allModalityIds,
    };
  });

  if (filters.status) {
    items = items.filter((s) => s.status === filters.status);
  }
  if (filters.classId) {
    items = items.filter((s) => s.active_classes.some((c) => c.id === filters.classId));
  }
  if (filters.modalityId) {
    items = items.filter((s) => s._modalityIds.has(filters.modalityId!));
  }
  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    items = items.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        (digits.length >= 3 && (s.cpf ?? "").includes(digits)) ||
        (s.email ?? "").toLowerCase().includes(q) ||
        (s.primary_guardian_name ?? "").toLowerCase().includes(q)
    );
  }

  if (filters.sort === "name_desc") {
    items.sort((a, b) => b.full_name.localeCompare(a.full_name, "pt-BR"));
  } else if (filters.sort === "joined_desc") {
    items.sort((a, b) => b.joined_at.localeCompare(a.joined_at));
  } else {
    items.sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR"));
  }

  const total = items.length;
  const start = (page - 1) * pageSize;
  const paged = items.slice(start, start + pageSize).map((item) => {
    const { _modalityIds, ...clean } = item;
    void _modalityIds;
    return clean;
  });

  return { items: paged, total, page, pageSize };
}

export interface StudentDetailData {
  student: StudentRecord;
  photoUrl: string | null;
  guardians: StudentGuardianLink[];
  enrollments: EnrollmentListItem[];
  classes: Array<{
    id: string;
    class_id: string;
    class_name: string;
    modality_name: string;
    modality_color: string;
    teacher_name: string | null;
    room: string | null;
    status: string;
    joined_at: string;
    left_at: string | null;
    schedules: ClassScheduleRecord[];
  }>;
  attendance: Array<AttendanceRecord & { class_name: string }>;
  documents: StudentDocumentRecord[];
  history: EnrollmentHistoryRecord[];
}

export async function getStudentDetail(
  studentId: string,
  schoolId: string
): Promise<StudentDetailData | null> {
  const supabase = await createServerSupabaseClient();
  const { data: student } = await supabase
    .from("students")
    .select("*")
    .eq("id", studentId)
    .eq("school_id", schoolId)
    .single();

  if (!student) return null;

  let photoUrl: string | null = null;
  if (student.photo_path) {
    const { data: signed } = await supabase.storage
      .from("student-documents")
      .createSignedUrl(student.photo_path, 3600);
    photoUrl = signed?.signedUrl ?? null;
  }

  const [
    { data: guardianLinks },
    { data: enrollmentsData },
    { data: classStudentsData },
    { data: attendanceData },
    { data: docsData },
  ] = await Promise.all([
    supabase
      .from("student_guardians")
      .select("*, guardians(*)")
      .eq("student_id", studentId)
      .eq("school_id", schoolId)
      .order("is_primary_contact", { ascending: false }),
    supabase
      .from("enrollments")
      .select(
        `*,
        guardians!inner(full_name),
        modalities!inner(name, color),
        classes(name)`
      )
      .eq("student_id", studentId)
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false }),
    supabase
      .from("class_students")
      .select(
        `id, class_id, status, joined_at, left_at,
        classes!inner(
          name, room,
          modalities!inner(name, color),
          teachers(full_name),
          class_schedules(*)
        )`
      )
      .eq("student_id", studentId)
      .eq("school_id", schoolId)
      .order("joined_at", { ascending: false }),
    supabase
      .from("attendance_records")
      .select("*, classes!inner(name)")
      .eq("student_id", studentId)
      .eq("school_id", schoolId)
      .order("attendance_date", { ascending: false })
      .limit(200),
    supabase
      .from("student_documents")
      .select("*")
      .eq("student_id", studentId)
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false }),
  ]);

  const enrollmentIds = (enrollmentsData ?? []).map((e) => e.id);
  const { data: historyData } =
    enrollmentIds.length > 0
      ? await supabase
          .from("enrollment_history")
          .select("*, actor:users!enrollment_history_actor_id_fkey(full_name)")
          .in("enrollment_id", enrollmentIds)
          .order("created_at", { ascending: false })
      : { data: [] };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const guardians: StudentGuardianLink[] = (guardianLinks ?? []).map((row: any) => ({
    ...row,
    guardian: Array.isArray(row.guardians) ? row.guardians[0] : row.guardians,
  }));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const enrollments: EnrollmentListItem[] = (enrollmentsData ?? []).map((row: any) => {
    const g = Array.isArray(row.guardians) ? row.guardians[0] : row.guardians;
    const m = Array.isArray(row.modalities) ? row.modalities[0] : row.modalities;
    const c = Array.isArray(row.classes) ? row.classes[0] : row.classes;
    return {
      ...row,
      discount_percent: Number(row.discount_percent ?? 0),
      scholarship_percent: Number(row.scholarship_percent ?? 0),
      student_name: student.full_name,
      guardian_name: g?.full_name ?? "—",
      modality_name: m?.name ?? "—",
      modality_color: m?.color ?? "#6D2842",
      class_name: c?.name ?? null,
    };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const classes = (classStudentsData ?? []).map((row: any) => {
    const c = Array.isArray(row.classes) ? row.classes[0] : row.classes;
    const m = c ? (Array.isArray(c.modalities) ? c.modalities[0] : c.modalities) : null;
    const t = c ? (Array.isArray(c.teachers) ? c.teachers[0] : c.teachers) : null;
    return {
      id: row.id as string,
      class_id: row.class_id as string,
      class_name: (c?.name as string) ?? "—",
      modality_name: (m?.name as string) ?? "—",
      modality_color: (m?.color as string) ?? "#6D2842",
      teacher_name: (t?.full_name as string) ?? null,
      room: (c?.room as string) ?? null,
      status: row.status as string,
      joined_at: row.joined_at as string,
      left_at: (row.left_at as string) ?? null,
      schedules: ((c?.class_schedules ?? []) as ClassScheduleRecord[]).sort(
        (a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time)
      ),
    };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const attendance = (attendanceData ?? []).map((row: any) => {
    const c = Array.isArray(row.classes) ? row.classes[0] : row.classes;
    return {
      ...(row as AttendanceRecord),
      class_name: (c?.name as string) ?? "—",
    };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const history: EnrollmentHistoryRecord[] = (historyData ?? []).map((row: any) => {
    const actor = Array.isArray(row.actor) ? row.actor[0] : row.actor;
    return {
      id: row.id,
      school_id: row.school_id,
      enrollment_id: row.enrollment_id,
      action: row.action,
      actor_id: row.actor_id,
      actor_name: actor?.full_name ?? null,
      previous_data: row.previous_data,
      new_data: row.new_data,
      reason: row.reason,
      created_at: row.created_at,
    };
  });

  return {
    student: student as StudentRecord,
    photoUrl,
    guardians,
    enrollments,
    classes,
    attendance,
    documents: (docsData ?? []) as StudentDocumentRecord[],
    history,
  };
}

export interface GuardianListItem extends GuardianRecord {
  linked_students: Array<{
    student_id: string;
    student_name: string;
    relationship: string;
    is_legal_guardian: boolean;
    is_financial_guardian: boolean;
  }>;
}

export async function getGuardiansList(schoolId: string): Promise<{
  items: GuardianListItem[];
  schemaMissing?: boolean;
}> {
  const supabase = await createServerSupabaseClient();
  const { data: guardians, error } = await supabase
    .from("guardians")
    .select("*")
    .eq("school_id", schoolId)
    .order("full_name", { ascending: true });

  if (error) return { items: [], schemaMissing: true };

  const { data: links } = await supabase
    .from("student_guardians")
    .select("guardian_id, student_id, relationship, is_legal_guardian, is_financial_guardian, students!inner(full_name)")
    .eq("school_id", schoolId);

  const map = new Map<string, GuardianListItem["linked_students"]>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const l of (links ?? []) as any[]) {
    const st = Array.isArray(l.students) ? l.students[0] : l.students;
    const list = map.get(l.guardian_id) ?? [];
    list.push({
      student_id: l.student_id,
      student_name: st?.full_name ?? "—",
      relationship: l.relationship,
      is_legal_guardian: Boolean(l.is_legal_guardian),
      is_financial_guardian: Boolean(l.is_financial_guardian),
    });
    map.set(l.guardian_id, list);
  }

  return {
    items: ((guardians ?? []) as GuardianRecord[]).map((g) => ({
      ...g,
      linked_students: map.get(g.id) ?? [],
    })),
  };
}

export async function getModalitiesAndClasses(schoolId: string): Promise<{
  modalities: ModalityRecord[];
  classes: ClassWithDetails[];
  teachers: TeacherRecord[];
  schemaMissing?: boolean;
}> {
  const supabase = await createServerSupabaseClient();
  const [{ data: modalities, error }, { data: classes }, { data: schedules }, { data: teachers }, { data: activeMembers }] =
    await Promise.all([
      supabase
        .from("modalities")
        .select("*")
        .eq("school_id", schoolId)
        .order("display_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("classes")
        .select("*")
        .eq("school_id", schoolId)
        .order("name", { ascending: true }),
      supabase
        .from("class_schedules")
        .select("*")
        .eq("school_id", schoolId)
        .order("day_of_week", { ascending: true })
        .order("start_time", { ascending: true }),
      supabase
        .from("teachers")
        .select("*")
        .eq("school_id", schoolId)
        .order("full_name", { ascending: true }),
      supabase
        .from("class_students")
        .select("class_id")
        .eq("school_id", schoolId)
        .eq("status", "active"),
    ]);

  if (error) {
    return { modalities: [], classes: [], teachers: [], schemaMissing: true };
  }

  const modMap = new Map<string, ModalityRecord>(
    ((modalities ?? []) as ModalityRecord[]).map((m) => [m.id, m])
  );
  const teacherMap = new Map<string, TeacherRecord>(
    ((teachers ?? []) as TeacherRecord[]).map((t) => [t.id, t])
  );

  const schedMap = new Map<string, ClassScheduleRecord[]>();
  for (const s of (schedules ?? []) as ClassScheduleRecord[]) {
    const list = schedMap.get(s.class_id) ?? [];
    list.push(s);
    schedMap.set(s.class_id, list);
  }

  const occMap = new Map<string, number>();
  for (const m of activeMembers ?? []) {
    occMap.set(m.class_id, (occMap.get(m.class_id) ?? 0) + 1);
  }

  const detailedClasses: ClassWithDetails[] = ((classes ?? []) as ClassRecord[]).map((c) => {
    const mod = modMap.get(c.modality_id);
    const teacher = c.teacher_id ? teacherMap.get(c.teacher_id) : null;
    return {
      ...c,
      modality_name: mod?.name ?? "—",
      modality_color: mod?.color ?? "#6D2842",
      teacher_name: teacher?.full_name ?? null,
      active_students_count: occMap.get(c.id) ?? 0,
      schedules: schedMap.get(c.id) ?? [],
    };
  });

  return {
    modalities: (modalities ?? []) as ModalityRecord[],
    classes: detailedClasses,
    teachers: (teachers ?? []) as TeacherRecord[],
  };
}

export async function getEnrollmentsList(schoolId: string): Promise<{
  items: EnrollmentListItem[];
  historyByEnrollment: Record<string, EnrollmentHistoryRecord[]>;
  schemaMissing?: boolean;
}> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("enrollments")
    .select(
      `*,
      students!inner(full_name),
      guardians!inner(full_name),
      modalities!inner(name, color),
      classes(name)`
    )
    .eq("school_id", schoolId)
    .order("created_at", { ascending: false });

  if (error) return { items: [], historyByEnrollment: {}, schemaMissing: true };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items: EnrollmentListItem[] = (data ?? []).map((row: any) => {
    const st = Array.isArray(row.students) ? row.students[0] : row.students;
    const g = Array.isArray(row.guardians) ? row.guardians[0] : row.guardians;
    const m = Array.isArray(row.modalities) ? row.modalities[0] : row.modalities;
    const c = Array.isArray(row.classes) ? row.classes[0] : row.classes;
    return {
      ...row,
      discount_percent: Number(row.discount_percent ?? 0),
      scholarship_percent: Number(row.scholarship_percent ?? 0),
      student_name: st?.full_name ?? "—",
      guardian_name: g?.full_name ?? "—",
      modality_name: m?.name ?? "—",
      modality_color: m?.color ?? "#6D2842",
      class_name: c?.name ?? null,
    };
  });

  const { data: histRows } = await supabase
    .from("enrollment_history")
    .select("*, actor:users!enrollment_history_actor_id_fkey(full_name)")
    .eq("school_id", schoolId)
    .order("created_at", { ascending: false })
    .limit(500);

  const historyByEnrollment: Record<string, EnrollmentHistoryRecord[]> = {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const h of (histRows ?? []) as any[]) {
    const actor = Array.isArray(h.actor) ? h.actor[0] : h.actor;
    const list = historyByEnrollment[h.enrollment_id] ?? [];
    list.push({
      id: h.id,
      school_id: h.school_id,
      enrollment_id: h.enrollment_id,
      action: h.action,
      actor_id: h.actor_id,
      actor_name: actor?.full_name ?? null,
      previous_data: h.previous_data,
      new_data: h.new_data,
      reason: h.reason,
      created_at: h.created_at,
    });
    historyByEnrollment[h.enrollment_id] = list;
  }

  return { items, historyByEnrollment };
}

export async function getAttendanceWorkspaceData(
  schoolId: string,
  classId?: string,
  attendanceDate?: string,
  dateFrom?: string,
  dateTo?: string
) {
  const supabase = await createServerSupabaseClient();
  const { classes, teachers, schemaMissing } = await getModalitiesAndClasses(schoolId);
  if (schemaMissing) {
    return {
      schemaMissing: true,
      classes: [],
      teachers: [],
      roster: [],
      existingMap: {} as Record<string, { status: string; notes: string | null }>,
      reportRows: [],
    };
  }

  const activeClassId = classId && classes.some((c) => c.id === classId) ? classId : classes[0]?.id;

  const roster: Array<{ student_id: string; full_name: string }> = [];
  const existingMap: Record<string, { status: string; notes: string | null }> = {};

  if (activeClassId) {
    const [{ data: members }, { data: existing }] = await Promise.all([
      supabase
        .from("class_students")
        .select("student_id, students!inner(full_name)")
        .eq("school_id", schoolId)
        .eq("class_id", activeClassId)
        .eq("status", "active"),
      attendanceDate
        ? supabase
            .from("attendance_records")
            .select("student_id, status, notes")
            .eq("school_id", schoolId)
            .eq("class_id", activeClassId)
            .eq("attendance_date", attendanceDate)
        : Promise.resolve({ data: [] }),
    ]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const m of (members ?? []) as any[]) {
      const st = Array.isArray(m.students) ? m.students[0] : m.students;
      roster.push({
        student_id: m.student_id,
        full_name: st?.full_name ?? "—",
      });
    }
    roster.sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR"));

    for (const rec of existing ?? []) {
      existingMap[rec.student_id] = { status: rec.status, notes: rec.notes ?? null };
    }
  }

  let reportQuery = supabase
    .from("attendance_records")
    .select(
      `id, class_id, student_id, attendance_date, status, notes,
      students!inner(full_name),
      classes!inner(name, teacher_id, teachers(full_name))`
    )
    .eq("school_id", schoolId)
    .order("attendance_date", { ascending: false })
    .limit(1000);

  if (classId) reportQuery = reportQuery.eq("class_id", classId);
  if (dateFrom) reportQuery = reportQuery.gte("attendance_date", dateFrom);
  if (dateTo) reportQuery = reportQuery.lte("attendance_date", dateTo);

  const { data: rawReport } = await reportQuery;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const reportRows = (rawReport ?? []).map((r: any) => {
    const st = Array.isArray(r.students) ? r.students[0] : r.students;
    const c = Array.isArray(r.classes) ? r.classes[0] : r.classes;
    const t = c ? (Array.isArray(c.teachers) ? c.teachers[0] : c.teachers) : null;
    return {
      id: r.id as string,
      class_id: r.class_id as string,
      class_name: (c?.name as string) ?? "—",
      teacher_name: (t?.full_name as string) ?? "Sem professor",
      student_id: r.student_id as string,
      student_name: (st?.full_name as string) ?? "—",
      attendance_date: r.attendance_date as string,
      status: r.status as "present" | "absent" | "justified" | "class_cancelled",
      notes: (r.notes as string) ?? null,
    };
  });

  return {
    schemaMissing: false,
    classes,
    teachers,
    activeClassId,
    roster,
    existingMap,
    reportRows,
  };
}

/**
 * Indicadores reais do módulo de Gestão Escolar para o Dashboard Central.
 * Degrada suavemente se a migration 0007 ainda não tiver sido aplicada.
 */
export async function getSchoolDashboardStats(
  schoolId: string,
  period: DashboardPeriod = "all"
): Promise<SchoolDashboardStats> {
  const supabase = await createServerSupabaseClient();

  const { data: students, error } = await supabase
    .from("students")
    .select("id, status")
    .eq("school_id", schoolId);

  if (error) {
    return {
      available: false,
      active_students_count: 0,
      total_students_count: 0,
      new_enrollments_count: 0,
      active_enrollments_count: 0,
      classes_count: 0,
      total_class_capacity: 0,
      total_class_occupied: 0,
      attendance_rate_percent: null,
      by_modality: [],
    };
  }

  let periodStartDate: string | null = null;
  if (period !== "all") {
    const days = period === "7d" ? 7 : period === "30d" ? 30 : 90;
    const d = new Date();
    d.setDate(d.getDate() - days);
    periodStartDate = d.toISOString().slice(0, 10);
  }

  const [{ data: enrollments }, { data: classes }, { data: classStudents }, { data: modalities }, { data: attendance }] =
    await Promise.all([
      supabase
        .from("enrollments")
        .select("id, student_id, modality_id, status, start_date")
        .eq("school_id", schoolId),
      supabase
        .from("classes")
        .select("id, capacity, status")
        .eq("school_id", schoolId)
        .in("status", ["active", "full"]),
      supabase
        .from("class_students")
        .select("class_id, student_id")
        .eq("school_id", schoolId)
        .eq("status", "active"),
      supabase
        .from("modalities")
        .select("id, name, color")
        .eq("school_id", schoolId),
      periodStartDate
        ? supabase
            .from("attendance_records")
            .select("status")
            .eq("school_id", schoolId)
            .gte("attendance_date", periodStartDate)
        : supabase.from("attendance_records").select("status").eq("school_id", schoolId),
    ]);

  const activeStudentsCount = (students ?? []).filter((s) => s.status === "active").length;
  const activeEnrollments = (enrollments ?? []).filter((e) => e.status === "active");
  const newEnrollmentsCount = (enrollments ?? []).filter((e) =>
    periodStartDate ? e.start_date >= periodStartDate : true
  ).length;

  const totalCapacity = (classes ?? []).reduce((acc, c) => acc + c.capacity, 0);
  const activeClassIds = new Set((classes ?? []).map((c) => c.id));
  const totalOccupied = (classStudents ?? []).filter((cs) => activeClassIds.has(cs.class_id)).length;

  const validAttendance = (attendance ?? []).filter((a) => a.status !== "class_cancelled");
  const presentCount = validAttendance.filter((a) => a.status === "present").length;
  const attendanceRate =
    validAttendance.length > 0 ? Math.round((presentCount / validAttendance.length) * 100) : null;

  // Alunos distintos por modalidade (matrículas ativas)
  const modStudents = new Map<string, Set<string>>();
  for (const en of activeEnrollments) {
    const set = modStudents.get(en.modality_id) ?? new Set<string>();
    set.add(en.student_id);
    modStudents.set(en.modality_id, set);
  }

  const byModality = (modalities ?? [])
    .map((m) => ({
      modality_id: m.id,
      modality_name: m.name,
      color: m.color,
      students_count: modStudents.get(m.id)?.size ?? 0,
    }))
    .filter((m) => m.students_count > 0)
    .sort((a, b) => b.students_count - a.students_count);

  return {
    available: true,
    active_students_count: activeStudentsCount,
    total_students_count: (students ?? []).length,
    new_enrollments_count: newEnrollmentsCount,
    active_enrollments_count: activeEnrollments.length,
    classes_count: (classes ?? []).length,
    total_class_capacity: totalCapacity,
    total_class_occupied: totalOccupied,
    attendance_rate_percent: attendanceRate,
    by_modality: byModality,
  };
}
