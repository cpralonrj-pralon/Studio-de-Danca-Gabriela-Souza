"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasPermission } from "@/lib/auth/permissions";
import { requireAuthenticatedContext } from "@/lib/auth/session";
import { buildOfficialWhatsAppLink } from "@/lib/notifications/whatsapp-contact";
import {
  fetchEvolutionConversationHistory,
  getWhatsAppRuntimeStatus,
  normalizeBrazilWhatsAppNumber,
  sendOfficialWhatsAppMessage,
  type WhatsAppConversationMessage,
} from "@/lib/notifications/whatsapp-provider";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const sendWhatsAppContactSchema = z.object({
  phone: z.string().trim().min(10, "Informe um número de WhatsApp com DDD.").max(30),
  message: z.string().trim().min(3, "Digite a mensagem que deseja enviar.").max(2000),
  mode: z.enum(["api", "whatsapp_link"]),
  recipientName: z.string().trim().min(1).max(160),
  studentId: z.string().uuid().optional().nullable(),
  guardianId: z.string().uuid().optional().nullable(),
  leadId: z.string().uuid().optional().nullable(),
});

export type WhatsAppContactActionResult =
  | {
      ok: true;
      data: {
        mode: "api" | "whatsapp_link";
        whatsappUrl: string;
        normalizedPhone: string;
        messageId?: string;
        sentAt: string;
      };
    }
  | {
      ok: false;
      error: string;
      fallbackUrl?: string | null;
      missingEnvVars?: string[];
    };

export async function sendLeadOrStudentWhatsAppAction(
  input: unknown
): Promise<WhatsAppContactActionResult> {
  try {
    const ctx = await requireAuthenticatedContext();
    const allowed =
      hasPermission(ctx.user.role, "students:view") ||
      hasPermission(ctx.user.role, "website:view") ||
      hasPermission(ctx.user.role, "billing:view");

    if (!allowed) {
      return { ok: false, error: "Você não tem permissão para contatar leads ou alunos." };
    }

    const parsed = sendWhatsAppContactSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dados da mensagem inválidos.",
      };
    }

    const { phone, message, mode, recipientName, studentId, guardianId, leadId } = parsed.data;
    const normalizedPhone = normalizeBrazilWhatsAppNumber(phone);
    const whatsappUrl = buildOfficialWhatsAppLink(phone, message);

    if (!normalizedPhone || !whatsappUrl) {
      return {
        ok: false,
        error: "Número de WhatsApp inválido. Informe DDD + número (ex: 21993576090).",
      };
    }

    const supabase = await createServerSupabaseClient();
    const now = new Date().toISOString();

    let deliveryStatus: "sent" | "failed" | "skipped" = "sent";
    let providerName = "whatsapp_direct_link";
    let providerMessageId: string | null = null;
    const errorMessage: string | null = null;

    if (mode === "api") {
      const apiRes = await sendOfficialWhatsAppMessage({
        toPhone: normalizedPhone,
        textBody: message,
      });

      if (!apiRes.sent) {
        return {
          ok: false,
          error:
            apiRes.error ??
            "Não foi possível enviar via API Oficial do WhatsApp Business.",
          fallbackUrl: whatsappUrl,
          missingEnvVars: apiRes.missingEnvVars,
        };
      }

      deliveryStatus = "sent";
      providerName = apiRes.provider;
      providerMessageId = apiRes.messageId ?? null;
    }

    // Registra histórico em notifications + notification_logs (sem exigir migration)
    const { data: notifRow } = await supabase
      .from("notifications")
      .insert({
        school_id: ctx.school.id,
        student_id: studentId ?? null,
        guardian_id: guardianId ?? null,
        trigger_kind: "school_announcement",
        channel: "whatsapp",
        dedup_key: providerMessageId ? `evo_out:${providerMessageId}` : null,
        title: `WhatsApp enviado para ${recipientName}`,
        body: message,
        status: deliveryStatus,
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
        provider: providerName,
        provider_message_id: providerMessageId,
        status: deliveryStatus,
        error_message: errorMessage,
        metadata: {
          mode,
          direction: "outbound",
          lead_id: leadId ?? null,
          student_id: studentId ?? null,
          recipient_name: recipientName,
        },
      });
    }

    // Se houver lead vinculado, registra também no histórico do funil de Leads
    if (leadId) {
      const { data: leadRow } = await supabase
        .from("leads")
        .select("id, status")
        .eq("id", leadId)
        .eq("school_id", ctx.school.id)
        .maybeSingle();

      if (leadRow) {
        const nextStatus = leadRow.status === "new" ? "in_progress" : leadRow.status;
        if (nextStatus !== leadRow.status) {
          await supabase
            .from("leads")
            .update({ status: nextStatus })
            .eq("id", leadId)
            .eq("school_id", ctx.school.id);
        }

        await supabase.from("lead_history").insert({
          school_id: ctx.school.id,
          lead_id: leadId,
          actor_id: ctx.user.id,
          previous_status: leadRow.status,
          new_status: nextStatus,
          note: `WhatsApp (${mode === "api" ? "API Oficial" : "Atendimento Direto"}): ${message.slice(0, 240)}`,
        });
      }
    }

    await supabase.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action: mode === "api" ? "WHATSAPP_API_MESSAGE_SENT" : "WHATSAPP_DIRECT_CONTACT_LOGGED",
      entity_type: leadId ? "lead" : "student",
      entity_id: leadId ?? studentId ?? null,
      new_data: {
        recipient: normalizedPhone,
        recipient_name: recipientName,
        mode,
        provider_message_id: providerMessageId,
      },
    });

    if (studentId) {
      revalidatePath(`/admin/alunos/${studentId}`);
    }
    revalidatePath("/admin/website/leads");
    revalidatePath("/admin/comunicacao");

    return {
      ok: true,
      data: {
        mode,
        whatsappUrl,
        normalizedPhone,
        messageId: providerMessageId ?? undefined,
        sentAt: now,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao processar contato via WhatsApp.",
    };
  }
}

const getConversationSchema = z.object({
  phone: z.string().trim().min(8).max(30),
  contactName: z.string().trim().max(160).optional(),
  leadId: z.string().uuid().optional().nullable(),
  studentId: z.string().uuid().optional().nullable(),
  guardianId: z.string().uuid().optional().nullable(),
});

export type WhatsAppConversationActionResult =
  | {
      ok: true;
      data: {
        messages: WhatsAppConversationMessage[];
        syncedFromEvolution: boolean;
        lastSyncedAt: string;
        warning?: string;
      };
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Busca e sincroniza o histórico bidirecional completo de WhatsApp (mensagens enviadas pela
 * escola + respostas recebidas do lead/responsável), mesclando Evolution API ao vivo e Supabase.
 * Persiste automaticamente novas respostas recebidas no banco com idempotência (dedup_key).
 */
export async function getWhatsAppConversationAction(
  input: unknown
): Promise<WhatsAppConversationActionResult> {
  try {
    const ctx = await requireAuthenticatedContext();
    const allowed =
      hasPermission(ctx.user.role, "students:view") ||
      hasPermission(ctx.user.role, "website:view") ||
      hasPermission(ctx.user.role, "billing:view");

    if (!allowed) {
      return { ok: false, error: "Sem permissão para visualizar o histórico de WhatsApp." };
    }

    const parsed = getConversationSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Número de WhatsApp inválido para consulta de conversa." };
    }

    const { phone, contactName, leadId, studentId, guardianId } = parsed.data;
    const normalizedPhone = normalizeBrazilWhatsAppNumber(phone);
    if (!normalizedPhone) {
      return { ok: false, error: "Informe DDD + número para carregar o histórico." };
    }

    const supabase = await createServerSupabaseClient();
    const runtime = getWhatsAppRuntimeStatus();

    let evolutionMessages: WhatsAppConversationMessage[] = [];
    let syncedFromEvolution = false;
    let warning: string | undefined;

    if (runtime.whatsappProvider === "evolution_api") {
      const evoRes = await fetchEvolutionConversationHistory(normalizedPhone, 60);
      if (evoRes.ok) {
        evolutionMessages = evoRes.messages;
        syncedFromEvolution = true;

        // Persiste novas respostas recebidas (inbound) no Supabase com idempotência via dedup_key
        const inboundWithId = evolutionMessages.filter(
          (m) => m.direction === "inbound" && m.providerMessageId
        );
        if (inboundWithId.length > 0) {
          const dedupKeys = inboundWithId.map((m) => `evo_in:${m.providerMessageId}`);
          const { data: existingRows } = await supabase
            .from("notifications")
            .select("dedup_key")
            .eq("school_id", ctx.school.id)
            .in("dedup_key", dedupKeys);

          const existingSet = new Set(
            (existingRows ?? []).map((r) => String(r.dedup_key ?? ""))
          );
          const toPersist = inboundWithId.filter(
            (m) => !existingSet.has(`evo_in:${m.providerMessageId}`)
          );

          for (const msg of toPersist.slice(-25)) {
            const { data: insertedNotif } = await supabase
              .from("notifications")
              .insert({
                school_id: ctx.school.id,
                student_id: studentId ?? null,
                guardian_id: guardianId ?? null,
                trigger_kind: "school_announcement",
                channel: "whatsapp",
                dedup_key: `evo_in:${msg.providerMessageId}`,
                title: `Resposta WhatsApp de ${msg.senderName || contactName || normalizedPhone}`,
                body: msg.text,
                status: "sent",
                sent_at: msg.timestamp,
              })
              .select("id")
              .maybeSingle();

            if (insertedNotif?.id) {
              await supabase.from("notification_logs").insert({
                school_id: ctx.school.id,
                notification_id: insertedNotif.id,
                channel: "whatsapp",
                recipient: normalizedPhone,
                provider: "evolution_api",
                provider_message_id: msg.providerMessageId,
                status: "sent",
                metadata: {
                  direction: "inbound",
                  sender_name: msg.senderName,
                  lead_id: leadId ?? null,
                  student_id: studentId ?? null,
                  message_type: msg.messageType,
                },
              });
            }
          }
        }
      } else {
        warning = evoRes.error;
      }
    }

    // Carrega histórico persistido no Supabase para este número (preserva histórico mesmo se cache da API mudar)
    const phoneVariants = [normalizedPhone];
    if (normalizedPhone.startsWith("55") && normalizedPhone.length === 13 && normalizedPhone[4] === "9") {
      phoneVariants.push(`${normalizedPhone.slice(0, 4)}${normalizedPhone.slice(5)}`);
    }

    const { data: logRows } = await supabase
      .from("notification_logs")
      .select(
        "id, provider_message_id, recipient, metadata, created_at, notification:notifications(id, body, sent_at, created_at, title)"
      )
      .eq("school_id", ctx.school.id)
      .eq("channel", "whatsapp")
      .in("recipient", phoneVariants)
      .order("created_at", { ascending: true })
      .limit(80);

    const dbMessages: WhatsAppConversationMessage[] = [];
    for (const row of logRows ?? []) {
      const notif = Array.isArray(row.notification) ? row.notification[0] : row.notification;
      if (!notif?.body) continue;
      const meta = (row.metadata ?? {}) as {
        direction?: string;
        sender_name?: string | null;
        message_type?: string;
      };
      const isInbound =
        meta.direction === "inbound" ||
        String(notif.title ?? "").toLowerCase().startsWith("resposta whatsapp");

      dbMessages.push({
        id: `db-${row.id}`,
        providerMessageId: (row.provider_message_id as string | null) ?? null,
        direction: isInbound ? "inbound" : "outbound",
        text: String(notif.body),
        timestamp: String(notif.sent_at ?? notif.created_at ?? row.created_at),
        senderName: isInbound
          ? meta.sender_name || contactName || null
          : "Equipe da Escola",
        messageType: meta.message_type ?? "conversation",
        source: "database",
      });
    }

    // Mescla Evolution API (prioritária, pois tem ackStatus e pushName reais) + banco de dados sem duplicar
    const merged: WhatsAppConversationMessage[] = [...evolutionMessages];
    const seenProviderIds = new Set(
      merged.map((m) => m.providerMessageId).filter((id): id is string => Boolean(id))
    );

    for (const dbMsg of dbMessages) {
      if (dbMsg.providerMessageId && seenProviderIds.has(dbMsg.providerMessageId)) {
        continue;
      }
      const dbTs = new Date(dbMsg.timestamp).getTime();
      const duplicateByContent = merged.some(
        (m) =>
          m.direction === dbMsg.direction &&
          m.text.trim() === dbMsg.text.trim() &&
          Math.abs(new Date(m.timestamp).getTime() - dbTs) < 120_000
      );
      if (!duplicateByContent) {
        merged.push(dbMsg);
      }
    }

    merged.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    return {
      ok: true,
      data: {
        messages: merged.slice(-80),
        syncedFromEvolution,
        lastSyncedAt: new Date().toISOString(),
        warning,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao carregar histórico da conversa.",
    };
  }
}
