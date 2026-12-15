import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  calculateEffectiveMonthlyFeeCents,
  formatCpf,
  normalizeCpf,
  slugifyModality,
} from "@/lib/school/formatters";
import {
  changeEnrollmentStatusSchema,
  createEnrollmentSchema,
  guardianSchema,
  linkStudentGuardianSchema,
  modalitySchema,
  saveAttendanceBatchSchema,
  schoolClassSchema,
  studentSchema,
  transferEnrollmentClassSchema,
  updateEnrollmentFinancialSchema,
} from "@/lib/validations/school-schemas";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";

describe("Fase 2 — Regras de cálculo contratual e formatadores escolares", () => {
  it("calcula mensalidade líquida em centavos sem erro de ponto flutuante (bolsa + desconto % + desconto fixo)", () => {
    // Bolsa integral = R$ 0,00
    expect(
      calculateEffectiveMonthlyFeeCents({
        monthly_fee_cents: 22000,
        scholarship_percent: 100,
      })
    ).toBe(0);

    // R$ 200,00 com 50% bolsa = R$ 100,00; depois 10% desconto = R$ 90,00; menos R$ 15,00 fixo = R$ 75,00
    expect(
      calculateEffectiveMonthlyFeeCents({
        monthly_fee_cents: 20000,
        scholarship_percent: 50,
        discount_percent: 10,
        discount_cents: 1500,
      })
    ).toBe(7500);

    // Nunca negativo
    expect(
      calculateEffectiveMonthlyFeeCents({
        monthly_fee_cents: 5000,
        discount_cents: 99999,
      })
    ).toBe(0);
  });

  it("normaliza e formata CPF e gera slugs limpos para modalidades", () => {
    expect(normalizeCpf("123.456.789-01")).toBe("12345678901");
    expect(formatCpf("12345678901")).toBe("123.456.789-01");
    expect(slugifyModality("Dança Contemporânea")).toBe("danca-contemporanea");
  });
});

describe("Fase 2 — Validações Zod de Gestão Escolar", () => {
  it("valida cadastro de aluno, responsável e vínculo N:N legal/financeiro", () => {
    expect(
      studentSchema.safeParse({
        full_name: "Clara Mendes",
        birth_date: "2018-05-12",
        cpf: "123.456.789-01",
        status: "active",
      }).success
    ).toBe(true);

    expect(
      studentSchema.safeParse({
        full_name: "Clara",
        cpf: "123", // CPF inválido
      }).success
    ).toBe(false);

    expect(
      guardianSchema.safeParse({
        full_name: "Patrícia Mendes",
        cpf: "98765432100",
        whatsapp: "(21) 99999-1111",
        email: "patricia@example.com",
      }).success
    ).toBe(true);

    expect(
      linkStudentGuardianSchema.safeParse({
        student_id: UUID_1,
        guardian_id: UUID_2,
        relationship: "Mãe",
        is_legal_guardian: true,
        is_financial_guardian: true,
        is_primary_contact: true,
      }).success
    ).toBe(true);
  });

  it("valida modalidade, turma com grade horária e rejeita horário invertido", () => {
    expect(
      modalitySchema.safeParse({
        name: "Ballet Infantil",
        default_enrollment_fee_cents: 12000,
        default_monthly_fee_cents: 20000,
        color: "#6D2842",
      }).success
    ).toBe(true);

    const validClass = schoolClassSchema.safeParse({
      modality_id: UUID_1,
      name: "Ballet Infantil A",
      capacity: 15,
      schedules: [{ day_of_week: 1, start_time: "18:00", end_time: "19:00" }],
    });
    expect(validClass.success).toBe(true);

    const invalidSchedule = schoolClassSchema.safeParse({
      modality_id: UUID_1,
      name: "Ballet Infantil B",
      capacity: 15,
      schedules: [{ day_of_week: 1, start_time: "19:00", end_time: "18:00" }],
    });
    expect(invalidSchedule.success).toBe(false);
  });

  it("valida criação, alteração financeira, transferência, status de matrícula e chamada", () => {
    expect(
      createEnrollmentSchema.safeParse({
        student_id: UUID_1,
        financial_guardian_id: UUID_2,
        modality_id: UUID_3,
        start_date: "2026-02-01",
        enrollment_fee_cents: 12000,
        monthly_fee_cents: 20000,
        due_day: 10,
      }).success
    ).toBe(true);

    expect(
      updateEnrollmentFinancialSchema.safeParse({
        enrollment_id: UUID_1,
        monthly_fee_cents: 22000,
        due_day: 15,
        reason: "Reajuste anual 2027",
      }).success
    ).toBe(true);

    expect(
      transferEnrollmentClassSchema.safeParse({
        enrollment_id: UUID_1,
        new_class_id: UUID_2,
        reason: "Mudança para turno da tarde",
      }).success
    ).toBe(true);

    expect(
      changeEnrollmentStatusSchema.safeParse({
        enrollment_id: UUID_1,
        action: "paused",
        reason: "Viagem familiar por 2 meses",
      }).success
    ).toBe(true);

    expect(
      saveAttendanceBatchSchema.safeParse({
        class_id: UUID_1,
        attendance_date: "2026-12-12",
        records: [
          { student_id: UUID_2, status: "present" },
          { student_id: UUID_3, status: "justified", notes: "Atestado médico" },
        ],
      }).success
    ).toBe(true);
  });
});

describe("Verificação estrutural da migration 0007 (Gestão Escolar + RLS + Storage)", () => {
  const sql = readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0007_school_management.sql"),
    "utf8"
  );

  it("cria todas as 12 tabelas escolares, trigger de capacidade e bucket privado LGPD", () => {
    const tables = [
      "students",
      "guardians",
      "student_guardians",
      "teachers",
      "modalities",
      "classes",
      "class_schedules",
      "enrollments",
      "enrollment_history",
      "class_students",
      "attendance_records",
      "student_documents",
    ];
    for (const tbl of tables) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS public.${tbl}`);
      expect(sql).toContain(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`);
    }
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.enforce_class_capacity");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.is_teacher_of_class");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.is_guardian_of_student");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.create_school_enrollment");
    expect(sql).toContain("'student-documents'");
  });
});
