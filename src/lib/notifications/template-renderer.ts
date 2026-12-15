import type {
  CommunicationPreference,
  NotificationChannel,
  NotificationTemplate,
  NotificationTriggerKind,
} from "@/types/communications";

export interface TemplateRenderContext {
  guardian_name?: string;
  student_name?: string;
  charge_number?: string;
  amount?: string;
  due_date?: string;
  school_name?: string;
  receipt_number?: string;
}

/**
 * Interpola placeholders {{chave}} de forma segura (sem eval nem HTML injection).
 */
export function renderNotificationTemplate(
  template: string,
  context: TemplateRenderContext
): string {
  return template.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_match, rawKey: string) => {
    const key = rawKey.toLowerCase() as keyof TemplateRenderContext;
    const val = context[key];
    return val !== undefined && val !== null ? String(val) : "";
  });
}

/**
 * Calcula a diferença em dias inteiros entre referenceDate (YYYY-MM-DD) e dueDate (YYYY-MM-DD).
 * Negativo = antes do vencimento (ex.: -5); 0 = no vencimento; Positivo = dias em atraso (ex.: +3).
 */
export function diffCalendarDays(referenceDateYmd: string, dueDateYmd: string): number {
  const [ry, rm, rd] = referenceDateYmd.split("-").map(Number);
  const [dy, dm, dd] = dueDateYmd.split("-").map(Number);
  const refUtc = Date.UTC(ry, (rm ?? 1) - 1, rd ?? 1);
  const dueUtc = Date.UTC(dy, (dm ?? 1) - 1, dd ?? 1);
  return Math.round((refUtc - dueUtc) / 86_400_000);
}

export interface ChargeForBillingRule {
  id: string;
  status: string;
  due_date: string;
  final_amount_cents: number;
  paid_amount_cents: number;
}

const BILLING_RULE_TRIGGERS = new Set<NotificationTriggerKind>([
  "due_reminder_before",
  "due_today",
  "overdue_notice",
]);

/**
 * Seleciona quais templates da régua de cobrança devem ser disparados para uma cobrança
 * na data de referência.
 *
 * Regras críticas:
 * - Interrompe cobranças automáticas imediatamente se a cobrança já foi paga ou cancelada
 *   ou não possui saldo em aberto.
 * - Compara exatamente o day_offset configurado (padrão: -5, 0, +3, +7, +15).
 */
export function evaluateBillingRuleForCharge(
  charge: ChargeForBillingRule,
  templates: NotificationTemplate[],
  referenceDateYmd: string
): NotificationTemplate[] {
  if (charge.status === "paid" || charge.status === "cancelled") {
    return [];
  }
  const openBalance = charge.final_amount_cents - charge.paid_amount_cents;
  if (openBalance <= 0) {
    return [];
  }

  const dayDiff = diffCalendarDays(referenceDateYmd, charge.due_date);

  return templates.filter((tpl) => {
    if (!tpl.is_active) return false;
    if (!BILLING_RULE_TRIGGERS.has(tpl.trigger_kind)) return false;
    if (tpl.day_offset === null || tpl.day_offset === undefined) return false;
    return tpl.day_offset === dayDiff;
  });
}

/**
 * Gera chave determinística de deduplicação para evitar envio duplicado da mesma etapa da régua.
 */
export function buildBillingRuleDedupKey(templateCode: string, chargeId: string): string {
  return `rule:${templateCode}:charge:${chargeId}`;
}

/**
 * Verifica se o responsável autoriza receber a comunicação no canal e categoria informados.
 */
export function isChannelAllowedByPreferences(
  prefs: CommunicationPreference | null | undefined,
  channel: NotificationChannel,
  isBillingCategory: boolean
): boolean {
  if (channel === "portal") return true;
  if (!prefs) return true; // padrão opt-in escolar até alteração explícita do responsável

  if (channel === "email") {
    return isBillingCategory ? prefs.allow_email_billing : prefs.allow_email_announcements;
  }
  if (channel === "whatsapp") {
    return isBillingCategory ? prefs.allow_whatsapp_billing : prefs.allow_whatsapp_announcements;
  }
  return false;
}
