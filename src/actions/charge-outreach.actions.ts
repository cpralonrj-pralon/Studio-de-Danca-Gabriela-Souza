"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { sendSchoolNotificationEmail } from "@/lib/notifications/email-dispatcher";
import { buildOfficialWhatsAppLink } from "@/lib/notifications/whatsapp-contact";
import {
  normalizeBrazilWhatsAppNumber,
  sendOfficialWhatsAppMessage,
} from "@/lib/notifications/whatsapp-provider";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const sendChargeOutreachSchema = z.object({
  chargeId: z.string().uuid("Cobrança inválida."),
  channel: z.enum(["email", "whatsapp_link", "whatsapp_api"]),
  recipient: z.string().trim().min(3, "Informe o destinatário.").max(180),
  subject: z.string().trim().max(200).optional().nullable(),
  message: z.string().trim().min(5, "Escreva a mensagem antes de enviar.").max(3000),
});

export type ChargeOutreachResult =
  | {
      ok: true;
      data: {
        channel: "email" | "whatsapp_link" | "whatsapp_api";
        recipient: string;
        whatsappUrl?: string;
        providerMessageId?: string;
      };
    }
  | {
      ok: false;
      error: string;
      mailtoUrl?: string;
    };

export async function sendChargeOutreachAction(input: unknown): Promise<ChargeOutreachResult> {
  try {
    const ctx = await requirePermission("billing:manage");
    const parsed = sendChargeOutreachSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dados inválidos para envio da cobrança.",
      };
    }

    const { chargeId, channel, recipient, subject, message } = parsed.data;
    const supabase = await createServerSupabaseClient();

    const { data: charge } = await supabase
      .from("charges")
      .select("id, charge_number, student_id, financial_guardian_id, status, description")
      .eq("id", chargeId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!charge) {
      return { ok: false, error: "Cobrança não encontrada." };
    }

    const triggerKind =
      charge.status === "overdue" ? "overdue_notice" : "due_reminder_before";
    const now = new Date().toISOString();

    if (channel === "email") {
      if (!recipient.includes("@")) {
        return { ok: false, error: "Informe um endereço de e-mail válido." };
      }

      const emailSubject =
        subject?.trim() || `Lembrete sobre ${charge.description} — ${ctx.school.name}`;
      const mailtoUrl = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(
        emailSubject
      )}&body=${encodeURIComponent(message)}`;

      const emailRes = await sendSchoolNotificationEmail({
        toEmail: recipient,
        subject: emailSubject,
        bodyText: message,
        schoolName: ctx.school.name,
      });

      const { data: notifRow } = await supabase
        .from("notifications")
        .insert({
          school_id: ctx.school.id,
          guardian_id: charge.financial_guardian_id,
          student_id: charge.student_id,
          charge_id: charge.id,
          trigger_kind: triggerKind,
          channel: "email",
          title: emailSubject,
          body: message,
          status: emailRes.sent ? "sent" : emailRes.skipped ? "skipped" : "failed",
          sent_at: emailRes.sent ? now : null,
          created_by: ctx.user.id,
        })
        .select("id")
        .maybeSingle();

      if (notifRow?.id) {
        await supabase.from("notification_logs").insert({
          school_id: ctx.school.id,
          notification_id: notifRow.id,
          channel: "email",
          recipient,
          provider: emailRes.provider ?? "email",
          provider_message_id: emailRes.messageId ?? null,
          status: emailRes.sent ? "sent" : emailRes.skipped ? "skipped" : "failed",
          error_message: emailRes.error ?? null,
          metadata: { charge_number: charge.charge_number },
        });
      }

      if (!emailRes.sent) {
        return {
          ok: false,
          error:
            emailRes.error ??
            "Não foi possível enviar o e-mail pelo servidor. Verifique as credenciais de SMTP/Resend.",
          mailtoUrl,
        };
      }

      await supabase.from("audit_logs").insert({
        school_id: ctx.school.id,
        actor_id: ctx.user.id,
        action: "CHARGE_REMINDER_EMAIL_SENT",
        entity_type: "charges",
        entity_id: charge.id,
        new_data: { recipient, charge_number: charge.charge_number },
      });

      revalidatePath("/admin/cobrancas");
      revalidatePath("/admin/comunicacao");
      return {
        ok: true,
        data: {
          channel: "email",
          recipient,
          providerMessageId: emailRes.messageId,
        },
      };
    }

    // Canais WhatsApp (API Oficial ou Link Direto wa.me)
    const normalizedPhone = normalizeBrazilWhatsAppNumber(recipient);
    const whatsappUrl = buildOfficialWhatsAppLink(recipient, message);
    if (!normalizedPhone || !whatsappUrl) {
      return {
        ok: false,
        error: "Número de WhatsApp inválido. Informe DDD + número (ex: 21999998888).",
      };
    }

    let provider = "whatsapp_direct_link";
    let providerMessageId: string | undefined;

    if (channel === "whatsapp_api") {
      const waRes = await sendOfficialWhatsAppMessage({
        toPhone: normalizedPhone,
        textBody: message,
      });
      if (!waRes.sent) {
        return {
          ok: false,
          error: waRes.error ?? "Erro ao enviar pela API Oficial do WhatsApp.",
        };
      }
      provider = waRes.provider;
      providerMessageId = waRes.messageId;
    }

    const { data: notifRow } = await supabase
      .from("notifications")
      .insert({
        school_id: ctx.school.id,
        guardian_id: charge.financial_guardian_id,
        student_id: charge.student_id,
        charge_id: charge.id,
        trigger_kind: triggerKind,
        channel: "whatsapp",
        title: `Lembrete WhatsApp — ${charge.charge_number}`,
        body: message,
        status: "sent",
        sent_at: now,
        created_by: ctx.user.id,
      })
      .select("id")
      .maybeSingle();

    if (notifRow?.id) {
      await supabase.from("notification_logs").insert({
        school_id: ctx.school.id,
        notification_id: notifRow.id,
        channel: "whatsapp",
        recipient: normalizedPhone,
        provider,
        provider_message_id: providerMessageId ?? null,
        status: "sent",
        metadata: { charge_number: charge.charge_number, mode: channel },
      });
    }

    await supabase.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action:
        channel === "whatsapp_api"
          ? "CHARGE_REMINDER_WHATSAPP_API_SENT"
          : "CHARGE_REMINDER_WHATSAPP_LINK_SENT",
      entity_type: "charges",
      entity_id: charge.id,
      new_data: { recipient: normalizedPhone, charge_number: charge.charge_number },
    });

    revalidatePath("/admin/cobrancas");
    revalidatePath("/admin/comunicacao");

    return {
      ok: true,
      data: {
        channel,
        recipient: normalizedPhone,
        whatsappUrl,
        providerMessageId,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao enviar cobrança.",
    };
  }
}
