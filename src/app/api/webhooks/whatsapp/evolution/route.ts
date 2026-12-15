import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  normalizeBrazilWhatsAppNumber,
  normalizeEvolutionMessageRecord,
  type EvolutionRawMessageRecord,
} from "@/lib/notifications/whatsapp-provider";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Webhook receptor para eventos da Evolution API v2 (ex.: MESSAGES_UPSERT).
 * Quando configurado em produção (URL pública), grava respostas recebidas dos leads/responsáveis
 * em tempo real no Supabase com idempotência via dedup_key.
 */
export async function POST(request: Request) {
  const expectedSecret = (
    process.env.EVOLUTION_WEBHOOK_SECRET ??
    process.env.EVOLUTION_API_KEY ??
    ""
  ).trim();

  if (!expectedSecret) {
    return NextResponse.json(
      { ok: false, error: "EVOLUTION_WEBHOOK_SECRET/EVOLUTION_API_KEY não configurado." },
      { status: 503 }
    );
  }

  const url = new URL(request.url);
  const providedSecret = (
    request.headers.get("apikey") ??
    request.headers.get("x-evolution-secret") ??
    url.searchParams.get("token") ??
    ""
  ).trim();

  if (!providedSecret || !safeCompare(providedSecret, expectedSecret)) {
    return NextResponse.json({ ok: false, error: "Assinatura/chave inválida." }, { status: 401 });
  }

  let body: {
    event?: string;
    data?: EvolutionRawMessageRecord | EvolutionRawMessageRecord[];
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Payload JSON inválido." }, { status: 400 });
  }

  const eventName = String(body.event ?? "").toLowerCase();
  if (eventName && eventName !== "messages.upsert" && eventName !== "messages_upsert") {
    return NextResponse.json({ ok: true, ignored: true, event: body.event });
  }

  const records = Array.isArray(body.data) ? body.data : body.data ? [body.data] : [];
  if (records.length === 0) {
    return NextResponse.json({ ok: true, processed: 0 });
  }

  const admin = createAdminSupabaseClient();
  const { data: schoolRow } = await admin
    .from("schools")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!schoolRow?.id) {
    return NextResponse.json({ ok: true, processed: 0 });
  }

  const schoolId = schoolRow.id as string;
  let savedCount = 0;

  for (const rec of records) {
    const remoteJid = rec.key?.remoteJidAlt || rec.key?.remoteJid || "";
    // Ignora grupos e status broadcast
    if (!remoteJid || remoteJid.endsWith("@g.us") || remoteJid === "status@broadcast") {
      continue;
    }

    const parsed = normalizeEvolutionMessageRecord(rec);
    if (!parsed || parsed.direction !== "inbound" || !parsed.providerMessageId) {
      continue;
    }

    const rawDigits = remoteJid.replace(/@.*/, "");
    const normalizedPhone = normalizeBrazilWhatsAppNumber(rawDigits);
    if (!normalizedPhone) continue;

    const dedupKey = `evo_in:${parsed.providerMessageId}`;

    // Tenta vincular automaticamente ao lead ou responsável correspondente pelo final do telefone (últimos 8 dígitos)
    const last8 = normalizedPhone.slice(-8);
    const [leadRes, guardianRes] = await Promise.all([
      admin
        .from("leads")
        .select("id, full_name")
        .eq("school_id", schoolId)
        .or(`whatsapp.ilike.%${last8}%,phone.ilike.%${last8}%`)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from("guardians")
        .select("id, full_name")
        .eq("school_id", schoolId)
        .or(`whatsapp.ilike.%${last8}%,phone.ilike.%${last8}%`)
        .limit(1)
        .maybeSingle(),
    ]);

    const { data: notifRow, error: insErr } = await admin
      .from("notifications")
      .insert({
        school_id: schoolId,
        guardian_id: (guardianRes.data?.id as string | undefined) ?? null,
        trigger_kind: "school_announcement",
        channel: "whatsapp",
        dedup_key: dedupKey,
        title: `Resposta WhatsApp de ${parsed.senderName || leadRes.data?.full_name || guardianRes.data?.full_name || normalizedPhone}`,
        body: parsed.text,
        status: "sent",
        sent_at: parsed.timestamp,
      })
      .select("id")
      .maybeSingle();

    if (insErr) {
      // 23505 = duplicado (idempotente)
      continue;
    }

    if (notifRow?.id) {
      await admin.from("notification_logs").insert({
        school_id: schoolId,
        notification_id: notifRow.id,
        channel: "whatsapp",
        recipient: normalizedPhone,
        provider: "evolution_api",
        provider_message_id: parsed.providerMessageId,
        status: "sent",
        metadata: {
          direction: "inbound",
          sender_name: parsed.senderName,
          lead_id: (leadRes.data?.id as string | undefined) ?? null,
          message_type: parsed.messageType,
          via: "webhook",
        },
      });
      savedCount += 1;
    }
  }

  return NextResponse.json({ ok: true, processed: savedCount });
}
