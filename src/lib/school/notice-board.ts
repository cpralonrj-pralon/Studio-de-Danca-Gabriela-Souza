import { z } from "zod";

export const NOTICE_CATEGORIES = [
  "Recado Geral",
  "Ensaio",
  "Figurino",
  "Aula",
  "Espetáculo",
] as const;

export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number];

export const publishNoticeSchema = z
  .object({
    target_type: z.enum(["class", "student"]),
    class_id: z.string().uuid("Turma inválida.").optional().nullable(),
    student_id: z.string().uuid("Aluno inválido.").optional().nullable(),
    category: z.enum(NOTICE_CATEGORIES).default("Recado Geral"),
    title: z
      .string()
      .trim()
      .min(3, "Informe um título com pelo menos 3 caracteres.")
      .max(140, "O título deve ter no máximo 140 caracteres."),
    body: z
      .string()
      .trim()
      .min(5, "Escreva o conteúdo do aviso (mínimo 5 caracteres).")
      .max(3000, "O aviso deve ter no máximo 3.000 caracteres."),
  })
  .refine((data) => (data.target_type === "class" ? Boolean(data.class_id) : Boolean(data.student_id)), {
    message: "Selecione a turma ou o aluno destinatário do aviso.",
  });

export interface StudentGuardianTargetInput {
  guardianId: string;
  studentId: string;
  studentName: string;
}

export interface DeduplicatedGuardianDelivery {
  guardianId: string;
  primaryStudentId: string;
  studentNames: string[];
}

/**
 * Agrupa vínculos aluno ↔ responsável para que pais com irmãos na mesma turma
 * recebam apenas UM aviso limpo mencionando todos os filhos daquela turma, sem duplicidade.
 */
export function deduplicateGuardianTargets(
  links: StudentGuardianTargetInput[]
): DeduplicatedGuardianDelivery[] {
  const byGuardian = new Map<string, DeduplicatedGuardianDelivery>();

  for (const link of links) {
    if (!link.guardianId) continue;
    const existing = byGuardian.get(link.guardianId);
    if (!existing) {
      byGuardian.set(link.guardianId, {
        guardianId: link.guardianId,
        primaryStudentId: link.studentId,
        studentNames: [link.studentName],
      });
    } else if (!existing.studentNames.includes(link.studentName)) {
      existing.studentNames.push(link.studentName);
    }
  }

  return Array.from(byGuardian.values());
}

/**
 * Formata título padronizado para o Quadro de Avisos no Portal do Responsável.
 */
export function formatBoardNoticeTitle(params: {
  category: NoticeCategory;
  targetLabel: string;
  title: string;
}): string {
  const prefix =
    params.category === "Recado Geral"
      ? `[${params.targetLabel}]`
      : `[${params.targetLabel} · ${params.category}]`;
  return `${prefix} ${params.title.trim()}`;
}

/**
 * Formata corpo do aviso com assinatura do professor/autor e referência aos alunos vinculados.
 */
export function formatBoardNoticeBody(params: {
  body: string;
  authorName: string;
  authorRole: string;
  targetLabel: string;
  studentNames: string[];
}): string {
  const rolePrefix = params.authorRole === "teacher" ? "Prof." : "Equipe";
  const studentLine =
    params.studentNames.length > 0
      ? `Aluno(s): ${params.studentNames.join(", ")}`
      : "";

  const footerLines = [
    `— ${rolePrefix} ${params.authorName} · ${params.targetLabel}`,
    studentLine,
  ].filter(Boolean);

  return `${params.body.trim()}\n\n${footerLines.join("\n")}`;
}

export interface RawBoardNotificationRow {
  id: string;
  title: string;
  body: string;
  dedup_key: string | null;
  guardian_id: string | null;
  student_id: string | null;
  read_at: string | null;
  created_by: string | null;
  created_at: string;
  author_name?: string | null;
}

export interface NoticeBoardPostSummary {
  batchId: string;
  title: string;
  body: string;
  createdAt: string;
  createdBy: string | null;
  authorName: string;
  recipientsCount: number;
  readCount: number;
}

export function extractNoticeBatchId(dedupKey: string | null): string | null {
  if (!dedupKey || !dedupKey.startsWith("board:")) return null;
  const parts = dedupKey.split(":");
  return parts.length >= 3 && parts[1] ? parts[1] : null;
}

/**
 * Agrupa entregas individuais (1 por responsável) em cartões consolidados para o Quadro de Avisos,
 * exibindo quantos responsáveis receberam e quantos já confirmaram leitura.
 */
export function groupBoardNotifications(
  rows: RawBoardNotificationRow[]
): NoticeBoardPostSummary[] {
  const map = new Map<string, NoticeBoardPostSummary>();

  for (const row of rows) {
    const batchId = extractNoticeBatchId(row.dedup_key);
    if (!batchId) continue;

    const existing = map.get(batchId);
    if (!existing) {
      // Remove linha final individual de "Aluno(s): ..." no preview consolidado da turma
      const cleanBody = row.body.replace(/\nAluno\(s\):[^\n]*$/m, "").trim();
      map.set(batchId, {
        batchId,
        title: row.title,
        body: cleanBody,
        createdAt: row.created_at,
        createdBy: row.created_by,
        authorName: row.author_name || "Professor(a)",
        recipientsCount: 1,
        readCount: row.read_at ? 1 : 0,
      });
    } else {
      existing.recipientsCount += 1;
      if (row.read_at) existing.readCount += 1;
    }
  }

  return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
