import { describe, expect, it } from "vitest";
import { canAccessRoute } from "@/lib/auth/permissions";
import {
  buildUpcomingWeeklyClasses,
  canGuardianAccessStudentFinancials,
  computeAttendanceStats,
  createGuardianChangeRequestSchema,
  filterAuthorizedFinancialCharges,
  reviewGuardianChangeRequestSchema,
} from "@/lib/portal/helpers";

const GUARDIAN_A = "11111111-1111-4111-8111-111111111111";
const GUARDIAN_B = "22222222-2222-4222-8222-222222222222";
const STUDENT_1 = "33333333-3333-4333-8333-333333333333";
const STUDENT_2 = "44444444-4444-4444-8444-444444444444";
const STUDENT_UNLINKED = "55555555-5555-4555-8555-555555555555";

describe("Fase 1 — Portal do Responsável (Minha Família, Frequência, Segurança e Aprovações)", () => {
  it("ordena corretamente as próximas aulas semanais para conta com múltiplos irmãos", () => {
    // Quarta-feira (day_of_week = 3)
    const wednesday = new Date("2026-12-16T10:00:00");
    const slots = buildUpcomingWeeklyClasses(
      [
        {
          id: STUDENT_1,
          full_name: "Ana Clara",
          classes: [
            {
              id: "c1",
              name: "Ballet Infantil A",
              room: "Sala 1",
              modality_name: "Ballet Infantil",
              teacher_name: "Gabriela",
              schedules: [
                { day_of_week: 5, start_time: "18:00:00", end_time: "19:00:00" }, // Sexta (+2)
                { day_of_week: 1, start_time: "17:00:00", end_time: "18:00:00" }, // Segunda (+5)
              ],
            },
          ],
        },
        {
          id: STUDENT_2,
          full_name: "Sofia Clara",
          classes: [
            {
              id: "c2",
              name: "Jazz Juvenil",
              room: "Sala 2",
              modality_name: "Jazz",
              teacher_name: "Mariana",
              schedules: [
                { day_of_week: 3, start_time: "16:00:00", end_time: "17:00:00" }, // Hoje (+0)
              ],
            },
          ],
        },
      ],
      wednesday
    );

    expect(slots).toHaveLength(3);
    expect(slots[0].student_name).toBe("Sofia Clara");
    expect(slots[0].days_until).toBe(0);
    expect(slots[1].student_name).toBe("Ana Clara");
    expect(slots[1].days_until).toBe(2);
    expect(slots[2].days_until).toBe(5);
  });

  it("calcula taxa de frequência excluindo aulas canceladas do denominador", () => {
    const stats = computeAttendanceStats([
      { status: "present" },
      { status: "present" },
      { status: "present" },
      { status: "absent" },
      { status: "justified" },
      { status: "class_cancelled" },
    ]);

    expect(stats.total).toBe(6);
    expect(stats.effectiveLessons).toBe(5);
    expect(stats.present).toBe(3);
    expect(stats.absent).toBe(1);
    expect(stats.justified).toBe(1);
    expect(stats.classCancelled).toBe(1);
    expect(stats.attendanceRatePercent).toBe(60);
  });

  it("respeita papéis legal vs financeiro e impede acesso a cobranças de alunos não vinculados", () => {
    expect(
      canGuardianAccessStudentFinancials({ is_legal_guardian: true, is_financial_guardian: false })
    ).toBe(false);
    expect(
      canGuardianAccessStudentFinancials({ is_legal_guardian: false, is_financial_guardian: true })
    ).toBe(true);

    const allCharges = [
      { id: "ch1", student_id: STUDENT_1, financial_guardian_id: GUARDIAN_A },
      { id: "ch2", student_id: STUDENT_2, financial_guardian_id: GUARDIAN_B }, // Responsável A é só legal
      { id: "ch3", student_id: STUDENT_UNLINKED, financial_guardian_id: GUARDIAN_B },
    ];

    // Guardião A tem permissão financeira apenas para STUDENT_1
    const authorized = filterAuthorizedFinancialCharges(
      allCharges,
      GUARDIAN_A,
      new Set([STUDENT_1])
    );
    expect(authorized.map((c) => c.id)).toEqual(["ch1"]);
  });

  it("valida solicitações de alteração cadastral sensível submetidas à aprovação da secretaria", () => {
    // Rejeita solicitação para aluno sem informar student_id
    const missingStudent = createGuardianChangeRequestSchema.safeParse({
      target_type: "student",
      full_name: "Ana Clara Souza",
      reason: "Correção na grafia do sobrenome.",
    });
    expect(missingStudent.success).toBe(false);

    // Rejeita solicitação sem nenhum campo preenchido
    const emptyFields = createGuardianChangeRequestSchema.safeParse({
      target_type: "guardian",
      reason: "Quero atualizar meus dados.",
    });
    expect(emptyFields.success).toBe(false);

    // Aceita solicitação válida para aluno
    const validStudentReq = createGuardianChangeRequestSchema.safeParse({
      target_type: "student",
      student_id: STUDENT_1,
      birth_date: "2018-05-14",
      reason: "Correção na data de nascimento conforme certidão.",
    });
    expect(validStudentReq.success).toBe(true);

    // Valida revisão pela secretaria
    expect(
      reviewGuardianChangeRequestSchema.safeParse({
        request_id: STUDENT_1,
        decision: "approved",
        review_notes: "Conferido com documento.",
      }).success
    ).toBe(true);
  });

  it("mantém isolamento completo de rotas do Portal para perfil guardian", () => {
    for (const portalPath of [
      "/portal",
      "/portal/familia",
      "/portal/alunos",
      `/portal/alunos/${STUDENT_1}`,
      "/portal/turmas",
      "/portal/frequencia",
      "/portal/financeiro",
      "/portal/comunicados",
      "/portal/espetaculos",
      "/portal/comprar-ingressos",
      "/portal/meus-ingressos",
      "/portal/perfil",
    ]) {
      expect(canAccessRoute("guardian", portalPath)).toBe(true);
    }

    expect(canAccessRoute("guardian", "/admin/dashboard")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/alunos")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/bilheteria")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/cobrancas")).toBe(false);
  });
});
