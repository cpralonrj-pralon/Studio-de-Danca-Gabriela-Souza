"use server";

import { revalidatePath } from "next/cache";
import nodemailer from "nodemailer";
import QRCode from "qrcode";
import { z } from "zod";
import { getAuthenticatedContext, requirePermission } from "@/lib/auth/session";
import { getConfiguredEmailProvider } from "@/lib/email/mailer";
import { formatCents, formatDateBR, formatTimeBR } from "@/lib/formatters";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  buildSignedTicketQrPayload,
  parseAndVerifyTicketGateInput,
} from "@/lib/ticketing/ticket-qr-crypto";

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export interface SignedDigitalTicketView {
  saleItemId: string;
  orderNumber: string;
  schoolName: string;
  eventTitle: string;
  eventDate: string | null;
  eventTime: string | null;
  venueName: string | null;
  floorName: string;
  sectorName: string;
  rowLabel: string;
  seatNumber: string;
  holderName: string | null;
  unitPriceCents: number;
  ticketCode: string;
  qrPayload: string;
  qrDataUrl: string;
  checkedInAt: string | null;
}

const updateHolderSchema = z.object({
  sale_item_id: z.string().uuid("Ingresso inválido."),
  holder_name: z.string().trim().min(2, "Informe o nome do portador.").max(120),
});

const sendTicketEmailSchema = z.object({
  sale_item_id: z.string().uuid("Ingresso inválido."),
  recipient_email: z.string().trim().email("Informe um e-mail válido."),
});

const validateGateSchema = z.object({
  raw_code: z.string().trim().min(4, "Escaneie ou digite o código do ingresso.").max(400),
  event_id: z.string().uuid().optional().nullable(),
  admin_override: z.boolean().optional().default(false),
  override_reason: z.string().trim().max(300).optional().nullable(),
});

async function loadAuthorizedSaleItem(saleItemId: string) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) return { error: "Faça login para acessar seus ingressos.", ctx: null, item: null };

  // Usa o cliente autenticado (RLS garante que responsável só lê seus próprios ingressos!)
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("sale_items")
    .select(
      `
      id, ticket_code, unit_price_cents, status, checked_in_at,
      sale:sales!inner(id, school_id, order_number, status),
      event:events!inner(name, event_date, event_time, venue_name_snapshot),
      seat:seats!inner(
        seat_number,
        seating_row:seating_rows!inner(label, venue_floor:venue_floors!inner(name)),
        sector:sectors!inner(name)
      )
    `
    )
    .eq("id", saleItemId)
    .maybeSingle();

  if (error || !data) {
    return {
      error: "Ingresso não encontrado ou sem autorização de acesso.",
      ctx,
      item: null,
    };
  }

  // Lê holder_name separadamente tolerando ambiente pré-0018
  let holderName: string | null = null;
  const admin = createAdminSupabaseClient();
  const holderRes = await admin
    .from("sale_items")
    .select("holder_name")
    .eq("id", saleItemId)
    .maybeSingle();
  if (!holderRes.error && holderRes.data) {
    holderName = (holderRes.data.holder_name as string | null) ?? null;
  }

  const sale = Array.isArray(data.sale) ? data.sale[0] : data.sale;
  const event = Array.isArray(data.event) ? data.event[0] : data.event;
  const seat = Array.isArray(data.seat) ? data.seat[0] : data.seat;
  const row = seat ? (Array.isArray(seat.seating_row) ? seat.seating_row[0] : seat.seating_row) : null;
  const floor = row ? (Array.isArray(row.venue_floor) ? row.venue_floor[0] : row.venue_floor) : null;
  const sector = seat ? (Array.isArray(seat.sector) ? seat.sector[0] : seat.sector) : null;

  if (!sale || sale.status !== "confirmed" || data.status !== "active") {
    return {
      error: "Somente ingressos de vendas confirmadas e ativas possuem QR Code válido.",
      ctx,
      item: null,
    };
  }

  return {
    error: null,
    ctx,
    item: {
      saleItemId: data.id as string,
      orderNumber: sale.order_number as string,
      schoolName: ctx.school.name,
      eventTitle: (event?.name as string) ?? "Espetáculo",
      eventDate: (event?.event_date as string | null) ?? null,
      eventTime: (event?.event_time as string | null) ?? null,
      venueName: (event?.venue_name_snapshot as string | null) ?? null,
      floorName: (floor?.name as string) ?? "Piso",
      sectorName: (sector?.name as string) ?? "Setor",
      rowLabel: (row?.label as string) ?? "—",
      seatNumber: (seat?.seat_number as string) ?? "—",
      holderName,
      unitPriceCents: Number(data.unit_price_cents ?? 0),
      ticketCode: data.ticket_code as string,
      checkedInAt: (data.checked_in_at as string | null) ?? null,
    },
  };
}

/**
 * Gera QR Code assinado HMAC (sem dados pessoais) para um ingresso confirmado.
 */
export async function getDigitalTicketSignedQrAction(
  saleItemId: string
): Promise<ActionResult<SignedDigitalTicketView>> {
  const loaded = await loadAuthorizedSaleItem(saleItemId);
  if (loaded.error || !loaded.item) {
    return { ok: false, error: loaded.error ?? "Ingresso indisponível." };
  }

  const qrPayload = buildSignedTicketQrPayload(loaded.item.ticketCode);
  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 320,
    margin: 2,
    color: { dark: "#0b2454", light: "#ffffff" },
  });

  return {
    ok: true,
    data: {
      ...loaded.item,
      qrPayload,
      qrDataUrl,
    },
  };
}

/**
 * Permite ao responsável identificar o portador de cada ingresso (ex.: filho ou familiar)
 * sem expor informações de outros usuários.
 */
export async function updateTicketHolderNameAction(
  input: unknown
): Promise<ActionResult<{ holderName: string }>> {
  const parsed = updateHolderSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Nome inválido." };
  }

  const loaded = await loadAuthorizedSaleItem(parsed.data.sale_item_id);
  if (loaded.error || !loaded.item) {
    return { ok: false, error: loaded.error ?? "Sem autorização para alterar este ingresso." };
  }

  const admin = createAdminSupabaseClient();
  const { error } = await admin
    .from("sale_items")
    .update({ holder_name: parsed.data.holder_name })
    .eq("id", parsed.data.sale_item_id);

  if (error) {
    return {
      ok: false,
      error: `Não foi possível salvar o portador (${error.message}). Aplique a migration 0018 no Supabase.`,
    };
  }

  revalidatePath("/portal/meus-ingressos");
  return { ok: true, data: { holderName: parsed.data.holder_name } };
}

/**
 * Envia o ingresso digital com QR Code assinado por e-mail via Resend.
 * Nunca simula envio caso RESEND_API_KEY não esteja configurada.
 */
export async function sendDigitalTicketByEmailAction(
  input: unknown
): Promise<ActionResult<{ sentTo: string }>> {
  const parsed = sendTicketEmailSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "E-mail inválido." };
  }

  const loaded = await loadAuthorizedSaleItem(parsed.data.sale_item_id);
  if (loaded.error || !loaded.item) {
    return { ok: false, error: loaded.error ?? "Ingresso não autorizado." };
  }

  const provider = getConfiguredEmailProvider();
  if (!provider) {
    return {
      ok: false,
      error:
        "Envio de e-mail aguardando configuração de SMTP ou RESEND_API_KEY no servidor. Você pode baixar o ingresso em PDF agora mesmo.",
    };
  }

  const qrPayload = buildSignedTicketQrPayload(loaded.item.ticketCode);
  const qrBuffer = await QRCode.toBuffer(qrPayload, {
    width: 300,
    margin: 2,
    color: { dark: "#0b2454", light: "#ffffff" },
  });

  const t = loaded.item;
  const dateText = t.eventDate
    ? `${formatDateBR(t.eventDate)}${t.eventTime ? ` às ${formatTimeBR(t.eventTime)}` : ""}`
    : "A confirmar";
  const subject = `Seu Ingresso Digital — ${t.eventTitle} (Fileira ${t.rowLabel} Assento ${t.seatNumber})`;
  const filename = `qrcode-${t.rowLabel}${t.seatNumber}.png`;
  const html = `
      <div style="font-family:sans-serif;max-width:560px;margin:0 auto;border:1px solid #dbeafe;border-radius:12px;overflow:hidden;">
        <div style="background:#0b2454;color:#fff;padding:20px 24px;">
          <p style="margin:0;font-size:12px;color:#bfdbfe;text-transform:uppercase;">${t.schoolName}</p>
          <h1 style="margin:6px 0 0;font-size:20px;">${t.eventTitle}</h1>
          <p style="margin:4px 0 0;font-size:13px;color:#dbeafe;">Pedido ${t.orderNumber}</p>
        </div>
        <div style="padding:24px;color:#0f172a;font-size:14px;">
          <p><strong>Data e horário:</strong> ${dateText}</p>
          <p><strong>Local:</strong> ${t.venueName ?? "Teatro"}</p>
          <p><strong>Lugar:</strong> ${t.floorName} · ${t.sectorName} · <strong>Fileira ${t.rowLabel} · Assento ${t.seatNumber}</strong></p>
          <p><strong>Portador:</strong> ${t.holderName ?? "Não informado"}</p>
          <p><strong>Valor:</strong> ${formatCents(t.unitPriceCents)}</p>
          <p style="margin-top:16px;padding:12px;background:#eff6ff;border-radius:8px;font-family:monospace;font-size:12px;">
            Código de validação: ${t.ticketCode.toUpperCase()}
          </p>
          <p style="font-size:12px;color:#475569;margin-top:16px;">
            O QR Code oficial de entrada segue anexado a este e-mail. Apresente-o na portaria do teatro.
          </p>
        </div>
      </div>
    `;

  try {
    if (provider === "smtp") {
      const host = process.env.SMTP_HOST || "smtp.gmail.com";
      const port = Number(process.env.SMTP_PORT || "587");
      const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465;
      const fromAddress =
        process.env.EMAIL_FROM || `"${t.schoolName}" <${process.env.SMTP_USER}>`;

      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });

      await transporter.sendMail({
        from: fromAddress,
        to: parsed.data.recipient_email,
        subject,
        html,
        attachments: [{ filename, content: qrBuffer, contentType: "image/png" }],
      });

      return { ok: true, data: { sentTo: parsed.data.recipient_email } };
    }

    const fromEmail =
      process.env.EMAIL_FROM?.trim() ||
      process.env.RESEND_FROM_EMAIL?.trim() ||
      "BalletTicket <onboarding@resend.dev>";

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [parsed.data.recipient_email],
        subject,
        html,
        attachments: [
          {
            filename,
            content: qrBuffer.toString("base64"),
          },
        ],
      }),
      cache: "no-store",
    });

    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      return { ok: false, error: `Falha ao enviar e-mail via Resend (${res.status}): ${bodyText}` };
    }

    return { ok: true, data: { sentTo: parsed.data.recipient_email } };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Falha ao enviar e-mail: ${err.message}` : "Falha ao enviar e-mail.",
    };
  }
}

export interface GateValidationResponse {
  valid: boolean;
  result:
    | "valid"
    | "already_used"
    | "cancelled"
    | "invalid_signature"
    | "not_found"
    | "wrong_event"
    | "admin_override"
    | "invalid_format";
  message: string;
  order_number?: string;
  event_name?: string;
  holder_name?: string | null;
  floor_name?: string;
  sector_name?: string;
  row_label?: string;
  seat_number?: string;
  checked_in_at?: string;
}

/**
 * Validação de entrada na portaria do teatro (verifica assinatura HMAC + lock FOR UPDATE anti-reuso).
 */
export async function validateTicketAtGateAction(
  input: unknown
): Promise<ActionResult<GateValidationResponse>> {
  const ctx = await requirePermission("box_office:sell");
  const parsed = validateGateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Código inválido." };
  }

  const gateParsed = parseAndVerifyTicketGateInput(parsed.data.raw_code);
  if (!gateParsed.ok) {
    // Registra tentativa com assinatura adulterada na auditoria da portaria
    if (gateParsed.reason === "invalid_signature") {
      const admin = createAdminSupabaseClient();
      await admin.from("ticket_validation_logs").insert({
        school_id: ctx.school.id,
        event_id: parsed.data.event_id ?? null,
        ticket_code_input: parsed.data.raw_code.slice(0, 120),
        validator_id: ctx.user.id,
        result: "invalid_signature",
        notes: gateParsed.message,
      });
    }

    return {
      ok: true,
      data: {
        valid: false,
        result: gateParsed.reason,
        message: gateParsed.message,
      },
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("validate_ticket_checkin", {
    p_ticket_code: gateParsed.ticketCode,
    p_event_id: parsed.data.event_id ?? null,
    p_admin_override: parsed.data.admin_override,
    p_override_reason: parsed.data.override_reason ?? null,
  });

  if (error) {
    return {
      ok: false,
      error:
        error.message.includes("does not exist") || error.message.includes("Could not find")
          ? "Aplique a migration 0019_digital_tickets_and_validation.sql no Supabase SQL Editor."
          : error.message,
    };
  }

  revalidatePath("/admin/bilheteria/validar");
  return { ok: true, data: data as GateValidationResponse };
}
