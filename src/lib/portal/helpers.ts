import { z } from "zod";

export interface PortalScheduleSlot {
  student_id: string;
  student_name: string;
  class_id: string;
  class_name: string;
  modality_name: string;
  teacher_name: string | null;
  room: string | null;
  day_of_week: number; // 0 = Domingo ... 6 = Sábado
  start_time: string;
  end_time: string;
  days_until: number;
}

export interface PortalAttendanceEntry {
  id: string;
  student_id: string;
  student_name: string;
  class_id: string;
  class_name: string;
  modality_name: string;
  lesson_date: string;
  status: "present" | "absent" | "justified" | "class_cancelled";
  notes: string | null;
}

export interface AttendanceSummaryStats {
  total: number;
  present: number;
  absent: number;
  justified: number;
  classCancelled: number;
  effectiveLessons: number;
  attendanceRatePercent: number | null;
}

export const ATTENDANCE_STATUS_META: Record<
  PortalAttendanceEntry["status"],
  { label: string; variant: "success" | "destructive" | "warning" | "secondary" }
> = {
  present: { label: "Presente", variant: "success" },
  absent: { label: "Ausente", variant: "destructive" },
  justified: { label: "Falta justificada", variant: "warning" },
  class_cancelled: { label: "Aula cancelada", variant: "secondary" },
};

/**
 * Calcula estatísticas de frequência (excluindo aulas canceladas do denominador).
 */
export function computeAttendanceStats(entries: Array<{ status: PortalAttendanceEntry["status"] }>): AttendanceSummaryStats {
  let present = 0;
  let absent = 0;
  let justified = 0;
  let classCancelled = 0;

  for (const e of entries) {
    if (e.status === "present") present += 1;
    else if (e.status === "absent") absent += 1;
    else if (e.status === "justified") justified += 1;
    else if (e.status === "class_cancelled") classCancelled += 1;
  }

  const effectiveLessons = present + absent + justified;
  const attendanceRatePercent =
    effectiveLessons > 0 ? Math.round((present / effectiveLessons) * 100) : null;

  return {
    total: entries.length,
    present,
    absent,
    justified,
    classCancelled,
    effectiveLessons,
    attendanceRatePercent,
  };
}

/**
 * Ordena as próximas aulas da semana a partir do dia atual (0..6).
 */
export function buildUpcomingWeeklyClasses(
  students: Array<{
    id: string;
    full_name: string;
    classes: Array<{
      id: string;
      name: string;
      room: string | null;
      modality_name: string;
      teacher_name: string | null;
      schedules: Array<{ day_of_week: number; start_time: string; end_time: string }>;
    }>;
  }>,
  referenceDate: Date = new Date()
): PortalScheduleSlot[] {
  const todayDow = referenceDate.getDay();
  const slots: PortalScheduleSlot[] = [];

  for (const st of students) {
    for (const cls of st.classes) {
      for (const sch of cls.schedules) {
        const daysUntil = (sch.day_of_week - todayDow + 7) % 7;
        slots.push({
          student_id: st.id,
          student_name: st.full_name,
          class_id: cls.id,
          class_name: cls.name,
          modality_name: cls.modality_name,
          teacher_name: cls.teacher_name,
          room: cls.room,
          day_of_week: sch.day_of_week,
          start_time: sch.start_time,
          end_time: sch.end_time,
          days_until: daysUntil,
        });
      }
    }
  }

  return slots.sort((a, b) => {
    if (a.days_until !== b.days_until) return a.days_until - b.days_until;
    return a.start_time.localeCompare(b.start_time);
  });
}

/**
 * Valida se o responsável possui autorização explícita para ver os detalhes
 * financeiros de determinado aluno.
 */
export function canGuardianAccessStudentFinancials(link: {
  is_financial_guardian: boolean;
  is_legal_guardian?: boolean;
}): boolean {
  return Boolean(link.is_financial_guardian);
}

/**
 * Filtra cobranças para exibir apenas cobranças de alunos onde o responsável tem
 * vínculo financeiro (ou a cobrança está diretamente atribuída ao responsável).
 */
export function filterAuthorizedFinancialCharges<
  T extends { student_id: string; financial_guardian_id?: string | null },
>(
  charges: T[],
  guardianId: string | null,
  financialStudentIds: Set<string>
): T[] {
  if (!guardianId) return [];
  return charges.filter(
    (c) =>
      financialStudentIds.has(c.student_id) ||
      (c.financial_guardian_id != null && c.financial_guardian_id === guardianId)
  );
}

export const createGuardianChangeRequestSchema = z
  .object({
    target_type: z.enum(["guardian", "student"]),
    student_id: z.string().uuid("Aluno inválido.").optional().nullable(),
    full_name: z.string().trim().min(2).max(160).optional().or(z.literal("")),
    birth_date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (AAAA-MM-DD).")
      .optional()
      .or(z.literal("")),
    cpf: z.string().trim().max(20).optional().or(z.literal("")),
    phone: z.string().trim().max(30).optional().or(z.literal("")),
    whatsapp: z.string().trim().max(30).optional().or(z.literal("")),
    email: z.string().trim().email("E-mail inválido.").optional().or(z.literal("")),
    address: z.string().trim().max(300).optional().or(z.literal("")),
    reason: z.string().trim().min(5, "Explique brevemente o motivo da alteração.").max(500),
  })
  .superRefine((data, ctx) => {
    if (data.target_type === "student" && !data.student_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Selecione o aluno para a solicitação.",
        path: ["student_id"],
      });
    }

    const hasAnyField = Boolean(
      data.full_name ||
        data.birth_date ||
        data.cpf ||
        data.phone ||
        data.whatsapp ||
        data.email ||
        data.address
    );

    if (!hasAnyField) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Informe ao menos um campo que deseja atualizar.",
        path: ["reason"],
      });
    }
  });

export const reviewGuardianChangeRequestSchema = z.object({
  request_id: z.string().uuid("Solicitação inválida."),
  decision: z.enum(["approved", "rejected"]),
  review_notes: z.string().trim().max(400).optional().or(z.literal("")),
});
