import { z } from "zod";

const optionalCpfSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .refine(
    (val) => {
      if (!val) return true;
      const digits = val.replace(/\D/g, "");
      return digits.length === 0 || digits.length === 11;
    },
    { message: "CPF deve conter 11 dígitos" }
  );

const optionalEmailSchema = z
  .string()
  .trim()
  .email("E-mail inválido")
  .optional()
  .or(z.literal(""))
  .nullable();

const optionalDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (AAAA-MM-DD)")
  .optional()
  .or(z.literal(""))
  .nullable();

export const studentSchema = z.object({
  full_name: z.string().trim().min(2, "Nome completo do aluno é obrigatório").max(160),
  birth_date: optionalDateSchema,
  cpf: optionalCpfSchema,
  address: z.string().trim().max(300).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: optionalEmailSchema,
  joined_at: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data de ingresso inválida")
    .optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
  status: z
    .enum(["pre_registered", "active", "inactive", "paused", "cancelled"])
    .default("active"),
});

export const guardianSchema = z.object({
  full_name: z.string().trim().min(2, "Nome do responsável é obrigatório").max(160),
  cpf: optionalCpfSchema,
  phone: z.string().trim().max(40).optional().nullable(),
  whatsapp: z.string().trim().max(40).optional().nullable(),
  email: optionalEmailSchema,
  address: z.string().trim().max(300).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const linkStudentGuardianSchema = z.object({
  student_id: z.string().uuid("Aluno inválido"),
  guardian_id: z.string().uuid("Responsável inválido"),
  relationship: z.string().trim().min(2, "Informe o parentesco").max(80),
  is_legal_guardian: z.boolean().default(false),
  is_financial_guardian: z.boolean().default(false),
  is_primary_contact: z.boolean().default(false),
});

export const teacherSchema = z.object({
  full_name: z.string().trim().min(2, "Nome do professor é obrigatório").max(160),
  cpf: optionalCpfSchema,
  phone: z.string().trim().max(40).optional().nullable(),
  email: optionalEmailSchema,
  specialties: z.array(z.string().trim().min(1).max(60)).default([]),
  bio: z.string().trim().max(1500).optional().nullable(),
  is_active: z.boolean().default(true),
  user_id: z.string().uuid().optional().or(z.literal("")).nullable(),
});

export const modalitySchema = z.object({
  name: z.string().trim().min(2, "Nome da modalidade é obrigatório").max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  age_range: z.string().trim().max(80).optional().nullable(),
  default_enrollment_fee_cents: z.coerce.number().int().min(0),
  default_monthly_fee_cents: z.coerce.number().int().min(0),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Cor inválida (#RRGGBB)").default("#6D2842"),
  is_active: z.boolean().default(true),
  display_order: z.coerce.number().int().min(0).default(0),
});

export const classScheduleItemSchema = z
  .object({
    day_of_week: z.coerce.number().int().min(0).max(6),
    start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Horário inicial inválido"),
    end_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Horário final inválido"),
  })
  .refine((s) => s.end_time.slice(0, 5) > s.start_time.slice(0, 5), {
    message: "Horário final deve ser maior que o horário inicial",
    path: ["end_time"],
  });

export const schoolClassSchema = z.object({
  modality_id: z.string().uuid("Selecione uma modalidade"),
  teacher_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  name: z.string().trim().min(2, "Nome da turma é obrigatório").max(140),
  age_range: z.string().trim().max(80).optional().nullable(),
  room: z.string().trim().max(80).optional().nullable(),
  capacity: z.coerce.number().int().min(1, "Capacidade mínima é 1").max(200),
  status: z.enum(["active", "full", "paused", "archived"]).default("active"),
  notes: z.string().trim().max(1000).optional().nullable(),
  schedules: z.array(classScheduleItemSchema).default([]),
});

export const createEnrollmentSchema = z.object({
  student_id: z.string().uuid("Selecione um aluno"),
  financial_guardian_id: z.string().uuid("Selecione o responsável financeiro"),
  modality_id: z.string().uuid("Selecione a modalidade"),
  class_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data de início inválida"),
  enrollment_fee_cents: z.coerce.number().int().min(0),
  monthly_fee_cents: z.coerce.number().int().min(0),
  discount_cents: z.coerce.number().int().min(0).default(0),
  discount_percent: z.coerce.number().min(0).max(100).default(0),
  scholarship_percent: z.coerce.number().min(0).max(100).default(0),
  due_day: z.coerce.number().int().min(1).max(28).default(10),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const updateEnrollmentFinancialSchema = z.object({
  enrollment_id: z.string().uuid(),
  monthly_fee_cents: z.coerce.number().int().min(0),
  discount_cents: z.coerce.number().int().min(0).default(0),
  discount_percent: z.coerce.number().min(0).max(100).default(0),
  scholarship_percent: z.coerce.number().min(0).max(100).default(0),
  due_day: z.coerce.number().int().min(1).max(28),
  reason: z.string().trim().min(3, "Informe o motivo da alteração").max(400),
});

export const transferEnrollmentClassSchema = z.object({
  enrollment_id: z.string().uuid(),
  new_class_id: z.string().uuid("Selecione a nova turma"),
  reason: z.string().trim().min(3, "Informe o motivo da transferência").max(400),
});

export const changeEnrollmentStatusSchema = z.object({
  enrollment_id: z.string().uuid(),
  action: z.enum(["renewed", "suspended", "paused", "reactivated", "cancelled"]),
  reason: z.string().trim().min(3, "Informe o motivo").max(400),
});

export const saveAttendanceBatchSchema = z.object({
  class_id: z.string().uuid("Selecione uma turma"),
  attendance_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida"),
  records: z
    .array(
      z.object({
        student_id: z.string().uuid(),
        status: z.enum(["present", "absent", "justified", "class_cancelled"]),
        notes: z.string().trim().max(300).optional().nullable(),
      })
    )
    .min(1, "Informe a frequência de pelo menos um aluno"),
});

export const studentDocumentMetadataSchema = z.object({
  student_id: z.string().uuid(),
  document_type: z.enum([
    "rg_cpf",
    "medical_certificate",
    "enrollment_contract",
    "image_consent",
    "photo",
    "other",
  ]),
  title: z.string().trim().min(2, "Informe o título do documento").max(160),
});
