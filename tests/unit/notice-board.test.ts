import { describe, expect, it } from "vitest";
import { canAccessRoute, hasPermission } from "@/lib/auth/permissions";
import {
  deduplicateGuardianTargets,
  extractNoticeBatchId,
  formatBoardNoticeBody,
  formatBoardNoticeTitle,
  groupBoardNotifications,
  publishNoticeSchema,
} from "@/lib/school/notice-board";

describe("Módulo Quadro de Avisos do Professor", () => {
  it("concede acesso ao Quadro de Avisos para professor/equipe escolar e bloqueia perfis não autorizados", () => {
    expect(hasPermission("teacher", "notices:view")).toBe(true);
    expect(hasPermission("teacher", "notices:manage")).toBe(true);
    expect(canAccessRoute("teacher", "/admin/avisos")).toBe(true);
    expect(canAccessRoute("teacher", "/admin/dashboard")).toBe(false);

    expect(canAccessRoute("admin", "/admin/avisos")).toBe(true);
    expect(canAccessRoute("secretary", "/admin/avisos")).toBe(true);
    expect(canAccessRoute("communication", "/admin/avisos")).toBe(true);

    expect(canAccessRoute("guardian", "/admin/avisos")).toBe(false);
    expect(canAccessRoute("finance", "/admin/avisos")).toBe(false);
    expect(canAccessRoute("operator", "/admin/avisos")).toBe(false);
  });

  it("deduplica responsáveis com irmãos na mesma turma (1 aviso consolidado por responsável)", () => {
    const deliveries = deduplicateGuardianTargets([
      { guardianId: "g-jose", studentId: "st-amanda", studentName: "Amanda Inacio" },
      { guardianId: "g-jose", studentId: "st-antonio", studentName: "Antonio Inacio" },
      { guardianId: "g-patricia", studentId: "st-sofia", studentName: "Sofia Almeida" },
    ]);

    expect(deliveries).toHaveLength(2);
    expect(deliveries[0]).toEqual({
      guardianId: "g-jose",
      primaryStudentId: "st-amanda",
      studentNames: ["Amanda Inacio", "Antonio Inacio"],
    });
    expect(deliveries[1]).toEqual({
      guardianId: "g-patricia",
      primaryStudentId: "st-sofia",
      studentNames: ["Sofia Almeida"],
    });
  });

  it("formata título/corpo com assinatura do professor e agrupa entregas com contagem de leitura", () => {
    const title = formatBoardNoticeTitle({
      category: "Ensaio",
      targetLabel: "Ballet Infantil Tarde",
      title: "Ensaio geral sábado às 10h",
    });
    expect(title).toBe("[Ballet Infantil Tarde · Ensaio] Ensaio geral sábado às 10h");

    const body = formatBoardNoticeBody({
      body: "Trazer sapatilha rosa e coque preso.",
      authorName: "Gabriela Souza",
      authorRole: "teacher",
      targetLabel: "Ballet Infantil Tarde",
      studentNames: ["Amanda Inacio", "Antonio Inacio"],
    });
    expect(body).toContain("— Prof. Gabriela Souza · Ballet Infantil Tarde");
    expect(body).toContain("Aluno(s): Amanda Inacio, Antonio Inacio");

    expect(extractNoticeBatchId("board:abc123def456:g-1")).toBe("abc123def456");
    expect(extractNoticeBatchId("billing:other")).toBeNull();

    const grouped = groupBoardNotifications([
      {
        id: "n1",
        title,
        body,
        dedup_key: "board:abc123def456:g-1",
        guardian_id: "g-1",
        student_id: "st-1",
        read_at: "2026-12-13T18:00:00.000Z",
        created_by: "u-prof",
        created_at: "2026-12-13T17:00:00.000Z",
        author_name: "Gabriela Souza",
      },
      {
        id: "n2",
        title,
        body,
        dedup_key: "board:abc123def456:g-2",
        guardian_id: "g-2",
        student_id: "st-2",
        read_at: null,
        created_by: "u-prof",
        created_at: "2026-12-13T17:00:00.000Z",
        author_name: "Gabriela Souza",
      },
    ]);

    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toMatchObject({
      batchId: "abc123def456",
      recipientsCount: 2,
      readCount: 1,
      authorName: "Gabriela Souza",
    });
  });

  it("valida schema de publicação exigindo turma ou aluno conforme target_type", () => {
    const badClass = publishNoticeSchema.safeParse({
      target_type: "class",
      class_id: null,
      title: "Aviso teste",
      body: "Conteúdo válido do aviso",
    });
    expect(badClass.success).toBe(false);

    const okClass = publishNoticeSchema.safeParse({
      target_type: "class",
      class_id: "837bd262-e318-4080-9735-471ae837662a",
      category: "Figurino",
      title: "Prova de figurino na quarta",
      body: "Por favor, chegar 15 minutos antes da aula para prova.",
    });
    expect(okClass.success).toBe(true);
  });
});
