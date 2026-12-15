import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { formatCents, formatDateBR, toSaoPauloDateKey } from "@/lib/formatters";
import type { CommunicationPreference, NotificationTemplate } from "@/types/communications";
import { sendSchoolNotificationEmail } from "./email-dispatcher";
import {
  buildBillingRuleDedupKey,
  evaluateBillingRuleForCharge,
  isChannelAllowedByPreferences,
  renderNotificationTemplate,
} from "./template-renderer";
import { sendOfficialWhatsAppMessage } from "./whatsapp-provider";

export interface BillingRuleExecutionSummary {
  referenceDate: string;
  chargesEvaluated: number;
  notificationsMatched: number;
  sentCount: number;
  skippedDuplicateCount: number;
  skippedPreferenceCount: number;
  skippedUnconfiguredCount: number;
  failedCount: number;
}

/**
 * Executa a régua automática de cobrança (D-5, D0, D+3, D+7, D+15) para uma escola.
 * - Nunca envia cobranças para títulos pagos ou cancelados.
 * - Garante idempotência via dedup_key único por escola.
 * - Respeita preferências LGPD de cada responsável.
 * - Grava todo histórico em notifications + notification_logs.
 */
export async function runBillingCommunicationRule(params: {
  schoolId: string;
  actorId?: string | null;
  referenceDateYmd?: string;
}): Promise<BillingRuleExecutionSummary> {
  const admin = createAdminSupabaseClient();
  const referenceDate = params.referenceDateYmd ?? toSaoPauloDateKey(new Date());

  const [schoolRes, templatesRes, prefsRes, chargesRes] = await Promise.all([
    admin.from("schools").select("id, name").eq("id", params.schoolId).single(),
    admin
      .from("notification_templates")
      .select("*")
      .eq("school_id", params.schoolId)
      .eq("is_active", true),
    admin
      .from("communication_preferences")
      .select("*")
      .eq("school_id", params.schoolId),
    admin
      .from("charges")
      .select(
        `
        id, charge_number, description, due_date, final_amount_cents, paid_amount_cents, status,
        student_id, financial_guardian_id,
        student:students(id, full_name),
        guardian:guardians(id, full_name, email, whatsapp, phone)
      `
      )
      .eq("school_id", params.schoolId)
      .in("status", ["upcoming", "pending", "partially_paid", "overdue"]),
  ]);

  const schoolName = schoolRes.data?.name ?? "Escola de Dança";
  const templates = (templatesRes.data ?? []) as NotificationTemplate[];
  const prefsByGuardian = new Map<string, CommunicationPreference>();
  for (const p of (prefsRes.data ?? []) as CommunicationPreference[]) {
    prefsByGuardian.set(p.guardian_id, p);
  }

  const charges = (chargesRes.data ?? []) as Array<{
    id: string;
    charge_number: string;
    description: string;
    due_date: string;
    final_amount_cents: number;
    paid_amount_cents: number;
    status: string;
    student_id: string;
    financial_guardian_id: string;
    student?: { full_name?: string } | Array<{ full_name?: string }> | null;
    guardian?:
      | { id?: string; full_name?: string; email?: string | null; whatsapp?: string | null; phone?: string | null }
      | Array<{ id?: string; full_name?: string; email?: string | null; whatsapp?: string | null; phone?: string | null }>
      | null;
  }>;

  const summary: BillingRuleExecutionSummary = {
    referenceDate,
    chargesEvaluated: charges.length,
    notificationsMatched: 0,
    sentCount: 0,
    skippedDuplicateCount: 0,
    skippedPreferenceCount: 0,
    skippedUnconfiguredCount: 0,
    failedCount: 0,
  };

  for (const charge of charges) {
    const matchedTemplates = evaluateBillingRuleForCharge(charge, templates, referenceDate);
    if (matchedTemplates.length === 0) continue;

    const studentObj = Array.isArray(charge.student) ? charge.student[0] : charge.student;
    const guardianObj = Array.isArray(charge.guardian) ? charge.guardian[0] : charge.guardian;
    const openBalance = charge.final_amount_cents - charge.paid_amount_cents;
    const prefs = prefsByGuardian.get(charge.financial_guardian_id);

    const context = {
      guardian_name: guardianObj?.full_name ?? "Responsável",
      student_name: studentObj?.full_name ?? "Aluno",
      charge_number: charge.charge_number,
      amount: formatCents(openBalance),
      due_date: formatDateBR(charge.due_date),
      school_name: schoolName,
    };

    for (const tpl of matchedTemplates) {
      summary.notificationsMatched += 1;

      if (!isChannelAllowedByPreferences(prefs, tpl.channel, true)) {
        summary.skippedPreferenceCount += 1;
        continue;
      }

      const dedupKey = buildBillingRuleDedupKey(tpl.code, charge.id);
      const title = tpl.subject
        ? renderNotificationTemplate(tpl.subject, context)
        : tpl.name;
      const body = renderNotificationTemplate(tpl.body_template, context);

      const { data: notif, error: insertErr } = await admin
        .from("notifications")
        .insert({
          school_id: params.schoolId,
          template_id: tpl.id,
          guardian_id: charge.financial_guardian_id,
          student_id: charge.student_id,
          charge_id: charge.id,
          trigger_kind: tpl.trigger_kind,
          channel: tpl.channel,
          dedup_key: dedupKey,
          title,
          body,
          status: "queued",
          created_by: params.actorId ?? null,
        })
        .select("id")
        .single();

      if (insertErr) {
        if (insertErr.code === "23505") {
          summary.skippedDuplicateCount += 1;
        } else {
          summary.failedCount += 1;
        }
        continue;
      }

      const notificationId = notif.id as string;

      if (tpl.channel === "email") {
        const email = guardianObj?.email ?? "";
        const mail = await sendSchoolNotificationEmail({
          toEmail: email,
          subject: title,
          bodyText: body,
          schoolName,
        });

        const finalStatus = mail.sent ? "sent" : mail.skipped ? "skipped" : "failed";
        if (mail.sent) summary.sentCount += 1;
        else if (mail.skipped) summary.skippedUnconfiguredCount += 1;
        else summary.failedCount += 1;

        await admin
          .from("notifications")
          .update({
            status: finalStatus,
            sent_at: mail.sent ? new Date().toISOString() : null,
          })
          .eq("id", notificationId);

        await admin.from("notification_logs").insert({
          school_id: params.schoolId,
          notification_id: notificationId,
          channel: "email",
          recipient: email || "(sem e-mail)",
          provider: mail.provider ?? null,
          provider_message_id: mail.messageId ?? null,
          status: finalStatus,
          error_message: mail.error ?? null,
        });
      } else if (tpl.channel === "whatsapp") {
        const phone = guardianObj?.whatsapp || guardianObj?.phone || "";
        const wa = await sendOfficialWhatsAppMessage({
          toPhone: phone,
          textBody: body,
          templateName: tpl.whatsapp_template_name,
          languageCode: tpl.whatsapp_language_code,
          templateParameters: [
            context.guardian_name,
            context.charge_number,
            context.student_name,
            context.amount,
            context.due_date,
          ],
        });

        const finalStatus = wa.sent ? "sent" : wa.skipped ? "skipped" : "failed";
        if (wa.sent) summary.sentCount += 1;
        else if (wa.skipped) summary.skippedUnconfiguredCount += 1;
        else summary.failedCount += 1;

        await admin
          .from("notifications")
          .update({
            status: finalStatus,
            sent_at: wa.sent ? new Date().toISOString() : null,
          })
          .eq("id", notificationId);

        await admin.from("notification_logs").insert({
          school_id: params.schoolId,
          notification_id: notificationId,
          channel: "whatsapp",
          recipient: wa.recipient ?? (phone || "(sem WhatsApp)"),
          provider: wa.provider,
          provider_message_id: wa.messageId ?? null,
          status: finalStatus,
          error_message: wa.error ?? null,
          metadata: wa.missingEnvVars ? { missingEnvVars: wa.missingEnvVars } : {},
        });
      } else {
        await admin
          .from("notifications")
          .update({ status: "sent", sent_at: new Date().toISOString() })
          .eq("id", notificationId);
        summary.sentCount += 1;
      }
    }
  }

  return summary;
}
