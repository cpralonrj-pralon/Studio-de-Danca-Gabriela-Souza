"use server";

import { revalidatePath } from "next/cache";
import { hasPermission } from "@/lib/auth/permissions";
import { requireAuthenticatedContext } from "@/lib/auth/session";
import { runBillingCommunicationRule, type BillingRuleExecutionSummary } from "@/lib/notifications/billing-rule-runner";
import { sendSchoolNotificationEmail } from "@/lib/notifications/email-dispatcher";
import { isChannelAllowedByPreferences } from "@/lib/notifications/template-renderer";
import {
  checkWhatsAppConnectionStatus,
  sendOfficialWhatsAppMessage,
  type WhatsAppConnectionCheckResult,
} from "@/lib/notifications/whatsapp-provider";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  sendSchoolAnnouncementSchema,
  updateNotificationTemplateSchema,
} from "@/lib/validations/communications-schemas";
import type { CommunicationPreference } from "@/types/communications";

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

async function requireCommunicationManager() {
  const ctx = await requireAuthenticatedContext();
  const allowed =
    hasPermission(ctx.user.role, "billing:manage") ||
    hasPermission(ctx.user.role, "website:manage") ||
    ctx.user.role === "admin";
  if (!allowed) {
    throw new Error("Sem permissão para gerenciar comunicação automatizada.");
  }
  return ctx;
}

function revalidateCommunicationPaths() {
  revalidatePath("/admin/comunicacao");
  revalidatePath("/portal");
  revalidatePath("/portal/comunicados");
}

export async function updateNotificationTemplateAction(
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  try {
    const { user, school } = await requireCommunicationManager();
    const parsed = updateNotificationTemplateSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados do template inválidos." };
    }

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("notification_templates")
      .update({
        name: parsed.data.name,
        day_offset: parsed.data.day_offset ?? null,
        is_active: parsed.data.is_active,
        subject: parsed.data.subject ?? null,
        body_template: parsed.data.body_template,
        whatsapp_template_name: parsed.data.whatsapp_template_name ?? null,
        updated_by: user.id,
      })
      .eq("id", parsed.data.id)
      .eq("school_id", school.id);

    if (error) {
      return { ok: false, error: `Erro ao atualizar template: ${error.message}` };
    }

    await supabase.from("audit_logs").insert({
      school_id: school.id,
      actor_id: user.id,
      action: "NOTIFICATION_TEMPLATE_UPDATED",
      entity_type: "notification_templates",
      entity_id: parsed.data.id,
      new_data: {
        name: parsed.data.name,
        day_offset: parsed.data.day_offset,
        is_active: parsed.data.is_active,
      },
    });

    revalidateCommunicationPaths();
    return { ok: true, data: { id: parsed.data.id } };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao salvar template.",
    };
  }
}

export async function runBillingCommunicationRuleAction(
  referenceDateYmd?: string
): Promise<ActionResult<BillingRuleExecutionSummary>> {
  try {
    const { user, school } = await requireCommunicationManager();
    const summary = await runBillingCommunicationRule({
      schoolId: school.id,
      actorId: user.id,
      referenceDateYmd: referenceDateYmd?.trim() || undefined,
    });

    const supabase = await createServerSupabaseClient();
    await supabase.from("audit_logs").insert({
      school_id: school.id,
      actor_id: user.id,
      action: "BILLING_COMMUNICATION_RULE_EXECUTED",
      entity_type: "notifications",
      new_data: summary,
    });

    revalidateCommunicationPaths();
    return { ok: true, data: summary };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao executar régua de cobrança.",
    };
  }
}

export async function sendSchoolAnnouncementAction(
  input: unknown
): Promise<
  ActionResult<{
    notificationId: string;
    emailsSent: number;
    whatsappsSent: number;
    skipped: number;
  }>
> {
  try {
    const { user, school } = await requireCommunicationManager();
    const parsed = sendSchoolAnnouncementSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Comunicado inválido." };
    }

    const { title, body, guardian_id, send_email, send_whatsapp } = parsed.data;
    const supabase = await createServerSupabaseClient();

    // 1. Publica o comunicado no Portal dos Responsáveis (sempre visível em /portal/comunicados)
    const { data: portalNotif, error: insertErr } = await supabase
      .from("notifications")
      .insert({
        school_id: school.id,
        guardian_id: guardian_id ?? null,
        trigger_kind: "school_announcement",
        channel: "portal",
        title,
        body,
        status: "sent",
        sent_at: new Date().toISOString(),
        created_by: user.id,
      })
      .select("id")
      .single();

    if (insertErr) {
      return { ok: false, error: `Erro ao publicar comunicado: ${insertErr.message}` };
    }

    let emailsSent = 0;
    let whatsappsSent = 0;
    let skipped = 0;

    if (send_email || send_whatsapp) {
      let guardiansQuery = supabase
        .from("guardians")
        .select("id, full_name, email, whatsapp, phone")
        .eq("school_id", school.id);

      if (guardian_id) {
        guardiansQuery = guardiansQuery.eq("id", guardian_id);
      }

      const [guardiansRes, prefsRes] = await Promise.all([
        guardiansQuery.limit(200),
        supabase
          .from("communication_preferences")
          .select("*")
          .eq("school_id", school.id),
      ]);

      const prefsMap = new Map<string, CommunicationPreference>();
      for (const p of (prefsRes.data ?? []) as CommunicationPreference[]) {
        prefsMap.set(p.guardian_id, p);
      }

      for (const g of guardiansRes.data ?? []) {
        const prefs = prefsMap.get(g.id as string);

        if (send_email) {
          if (!isChannelAllowedByPreferences(prefs, "email", false)) {
            skipped += 1;
          } else {
            const mail = await sendSchoolNotificationEmail({
              toEmail: (g.email as string) ?? "",
              subject: `${title} — ${school.name}`,
              bodyText: body,
              schoolName: school.name,
            });
            if (mail.sent) emailsSent += 1;
            else skipped += 1;

            await supabase.from("notification_logs").insert({
              school_id: school.id,
              notification_id: portalNotif.id,
              channel: "email",
              recipient: (g.email as string) || "(sem e-mail)",
              provider: mail.provider ?? null,
              provider_message_id: mail.messageId ?? null,
              status: mail.sent ? "sent" : mail.skipped ? "skipped" : "failed",
              error_message: mail.error ?? null,
            });
          }
        }

        if (send_whatsapp) {
          if (!isChannelAllowedByPreferences(prefs, "whatsapp", false)) {
            skipped += 1;
          } else {
            const phone = (g.whatsapp as string) || (g.phone as string) || "";
            const wa = await sendOfficialWhatsAppMessage({
              toPhone: phone,
              textBody: `${title}\n\n${body}`,
            });
            if (wa.sent) whatsappsSent += 1;
            else skipped += 1;

            await supabase.from("notification_logs").insert({
              school_id: school.id,
              notification_id: portalNotif.id,
              channel: "whatsapp",
              recipient: wa.recipient ?? (phone || "(sem WhatsApp)"),
              provider: wa.provider,
              provider_message_id: wa.messageId ?? null,
              status: wa.sent ? "sent" : wa.skipped ? "skipped" : "failed",
              error_message: wa.error ?? null,
            });
          }
        }
      }
    }

    await supabase.from("audit_logs").insert({
      school_id: school.id,
      actor_id: user.id,
      action: "SCHOOL_ANNOUNCEMENT_PUBLISHED",
      entity_type: "notifications",
      entity_id: portalNotif.id,
      new_data: { title, targeted: Boolean(guardian_id), emailsSent, whatsappsSent },
    });

    revalidateCommunicationPaths();
    return {
      ok: true,
      data: {
        notificationId: portalNotif.id as string,
        emailsSent,
        whatsappsSent,
        skipped,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao publicar comunicado.",
    };
  }
}

export async function checkWhatsAppConnectionAction(): Promise<
  ActionResult<WhatsAppConnectionCheckResult>
> {
  try {
    await requireCommunicationManager();
    const status = await checkWhatsAppConnectionStatus();
    return { ok: true, data: status };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao verificar conexão do WhatsApp.",
    };
  }
}

export async function sendTestWhatsAppAction(input: {
  phone: string;
  message?: string;
}): Promise<ActionResult<{ recipient: string; provider: string; messageId?: string }>> {
  try {
    const { user, school } = await requireCommunicationManager();
    const textBody =
      input.message?.trim() ||
      `Olá! Esta é uma mensagem de teste enviada pelo sistema ${school.name} (BalletTicket) via WhatsApp.`;

    const res = await sendOfficialWhatsAppMessage({
      toPhone: input.phone,
      textBody,
    });

    if (!res.sent) {
      return {
        ok: false,
        error: res.error ?? "Não foi possível enviar a mensagem de teste.",
      };
    }

    const supabase = await createServerSupabaseClient();
    await supabase.from("audit_logs").insert({
      school_id: school.id,
      actor_id: user.id,
      action: "WHATSAPP_TEST_MESSAGE_SENT",
      entity_type: "notifications",
      new_data: {
        recipient: res.recipient,
        provider: res.provider,
        message_id: res.messageId ?? null,
      },
    });

    return {
      ok: true,
      data: {
        recipient: res.recipient ?? input.phone,
        provider: res.provider,
        messageId: res.messageId,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao enviar mensagem de teste.",
    };
  }
}
