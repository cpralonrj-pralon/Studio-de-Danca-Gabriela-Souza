import type {
  AttendanceStatus,
  ClassStatus,
  EnrollmentStatus,
  StudentDocumentType,
  StudentStatus,
} from "@/types/school";

export const STUDENT_STATUS_LABELS: Record<StudentStatus, string> = {
  pre_registered: "Pré-cadastrado",
  active: "Ativo",
  inactive: "Inativo",
  paused: "Trancado",
  cancelled: "Cancelado",
};

export const CLASS_STATUS_LABELS: Record<ClassStatus, string> = {
  active: "Ativa",
  full: "Lotada",
  paused: "Pausada",
  archived: "Arquivada",
};

export const ENROLLMENT_STATUS_LABELS: Record<EnrollmentStatus, string> = {
  active: "Ativa",
  suspended: "Suspensa",
  paused: "Trancada",
  cancelled: "Cancelada",
  completed: "Concluída",
};

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: "Presente",
  absent: "Ausente",
  justified: "Falta justificada",
  class_cancelled: "Aula cancelada",
};

export const DOCUMENT_TYPE_LABELS: Record<StudentDocumentType, string> = {
  rg_cpf: "RG / CPF",
  medical_certificate: "Atestado Médico",
  enrollment_contract: "Contrato de Matrícula",
  image_consent: "Autorização de Uso de Imagem",
  photo: "Foto do Aluno",
  other: "Outro Documento",
};

export const ENROLLMENT_HISTORY_ACTION_LABELS: Record<string, string> = {
  created: "Matrícula criada",
  renewed: "Matrícula renovada",
  class_transferred: "Transferência de turma",
  financial_updated: "Atualização de valores",
  suspended: "Matrícula suspensa",
  paused: "Matrícula trancada",
  reactivated: "Matrícula reativada",
  cancelled: "Matrícula cancelada",
};

export const WEEKDAY_SHORT_LABELS: Record<number, string> = {
  0: "Dom",
  1: "Seg",
  2: "Ter",
  3: "Qua",
  4: "Qui",
  5: "Sex",
  6: "Sáb",
};

export const WEEKDAY_FULL_LABELS: Record<number, string> = {
  0: "Domingo",
  1: "Segunda-feira",
  2: "Terça-feira",
  3: "Quarta-feira",
  4: "Quinta-feira",
  5: "Sexta-feira",
  6: "Sábado",
};

export function normalizeCpf(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  return digits.length > 0 ? digits : null;
}

export function formatCpf(raw: string | null | undefined): string {
  const digits = normalizeCpf(raw);
  if (!digits) return "—";
  if (digits.length !== 11) return raw ?? "—";
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

export function slugifyModality(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function calculateAge(birthDateStr: string | null | undefined): number | null {
  if (!birthDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(birthDateStr)) return null;
  const [y, m, d] = birthDateStr.split("-").map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  const monthDiff = now.getMonth() + 1 - m;
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < d)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

/**
 * Calcula o valor mensal líquido em centavos inteiros (sem erro de ponto flutuante):
 * 1) Aplica bolsa percentual (scholarship_percent)
 * 2) Aplica desconto percentual (discount_percent) sobre o saldo
 * 3) Subtrai desconto fixo (discount_cents)
 * Nunca retorna valor negativo.
 */
export function calculateEffectiveMonthlyFeeCents(params: {
  monthly_fee_cents: number;
  scholarship_percent?: number;
  discount_percent?: number;
  discount_cents?: number;
}): number {
  const base = Math.max(0, Math.round(params.monthly_fee_cents));
  const scholarshipPct = Math.min(Math.max(Number(params.scholarship_percent ?? 0), 0), 100);
  const discountPct = Math.min(Math.max(Number(params.discount_percent ?? 0), 0), 100);
  const fixedDiscount = Math.max(0, Math.round(params.discount_cents ?? 0));

  if (scholarshipPct >= 100) return 0;

  // Usa base em centésimos de percentual (basis points: 0..10000) para aritmética inteira
  const scholarshipBps = Math.round(scholarshipPct * 100);
  const afterScholarship = Math.round((base * (10000 - scholarshipBps)) / 10000);

  const discountBps = Math.round(discountPct * 100);
  const afterPercent = Math.round((afterScholarship * (10000 - discountBps)) / 10000);

  return Math.max(afterPercent - fixedDiscount, 0);
}

export const DEFAULT_DANCE_MODALITIES = [
  {
    name: "Ballet Baby",
    age_range: "3 a 5 anos",
    default_enrollment_fee_cents: 12000,
    default_monthly_fee_cents: 18000,
    color: "#C26D8A",
    display_order: 1,
  },
  {
    name: "Ballet Infantil",
    age_range: "6 a 9 anos",
    default_enrollment_fee_cents: 12000,
    default_monthly_fee_cents: 20000,
    color: "#6D2842",
    display_order: 2,
  },
  {
    name: "Ballet Juvenil",
    age_range: "10 a 14 anos",
    default_enrollment_fee_cents: 15000,
    default_monthly_fee_cents: 22000,
    color: "#521D32",
    display_order: 3,
  },
  {
    name: "Ballet Adulto",
    age_range: "15+ anos",
    default_enrollment_fee_cents: 15000,
    default_monthly_fee_cents: 23000,
    color: "#8B5E3C",
    display_order: 4,
  },
  {
    name: "Jazz",
    age_range: "7+ anos",
    default_enrollment_fee_cents: 12000,
    default_monthly_fee_cents: 20000,
    color: "#3B5978",
    display_order: 5,
  },
  {
    name: "Dança Contemporânea",
    age_range: "10+ anos",
    default_enrollment_fee_cents: 12000,
    default_monthly_fee_cents: 21000,
    color: "#2E7D6B",
    display_order: 6,
  },
  {
    name: "Sapateado",
    age_range: "6+ anos",
    default_enrollment_fee_cents: 12000,
    default_monthly_fee_cents: 19000,
    color: "#7E6B8F",
    display_order: 7,
  },
  {
    name: "Hip Hop",
    age_range: "8+ anos",
    default_enrollment_fee_cents: 12000,
    default_monthly_fee_cents: 19000,
    color: "#B87A3D",
    display_order: 8,
  },
] as const;
