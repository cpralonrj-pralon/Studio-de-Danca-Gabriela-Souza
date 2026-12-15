import nodemailer from "nodemailer";
import { getConfiguredEmailProvider, type EmailSendResult } from "@/lib/email/mailer";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Envia e-mail institucional ou de cobrança utilizando Resend API ou SMTP configurado.
 * Nunca simula sucesso quando nenhum provedor está configurado.
 */
export async function sendSchoolNotificationEmail(params: {
  toEmail: string;
  subject: string;
  bodyText: string;
  schoolName: string;
}): Promise<EmailSendResult> {
  const recipient = params.toEmail.trim();
  if (!recipient) {
    return { sent: false, skipped: true, error: "E-mail do destinatário não informado." };
  }

  const provider = getConfiguredEmailProvider();
  if (!provider) {
    return {
      sent: false,
      skipped: true,
      recipient,
      error: "Nenhum provedor de e-mail configurado no servidor (SMTP ou RESEND_API_KEY).",
    };
  }

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1f2937;">
      <div style="background: linear-gradient(135deg, #0b2454, #1d4ed8); color: #ffffff; padding: 20px 24px; border-radius: 10px 10px 0 0;">
        <h2 style="margin: 0; font-size: 18px;">${escapeHtml(params.schoolName)}</h2>
      </div>
      <div style="border: 1px solid #e5e7eb; border-top: none; padding: 24px; border-radius: 0 0 10px 10px; background: #ffffff;">
        <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.6; white-space: pre-line;">${escapeHtml(params.bodyText)}</p>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />
        <p style="margin: 0; font-size: 12px; color: #6b7280;">
          Mensagem enviada automaticamente por ${escapeHtml(params.schoolName)}. Para gerenciar suas preferências de comunicação, acesse o Portal dos Responsáveis.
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
        process.env.EMAIL_FROM || `"${params.schoolName}" <${process.env.SMTP_USER}>`;

      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });

      const info = await transporter.sendMail({
        from: fromAddress,
        to: recipient,
        subject: params.subject,
        text: params.bodyText,
        html,
      });

      return {
        sent: true,
        provider: "smtp",
        recipient,
        messageId: info.messageId,
      };
    }

    const fromAddress = process.env.EMAIL_FROM || "BalletTicket <onboarding@resend.dev>";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [recipient],
        subject: params.subject,
        text: params.bodyText,
        html,
      }),
      cache: "no-store",
    });

    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      return {
        sent: false,
        provider: "resend",
        recipient,
        error: data.message ?? `Erro na API Resend (HTTP ${res.status}).`,
      };
    }

    return {
      sent: true,
      provider: "resend",
      recipient,
      messageId: data.id,
    };
  } catch (err) {
    return {
      sent: false,
      provider,
      recipient,
      error: err instanceof Error ? err.message : "Erro ao enviar e-mail.",
    };
  }
}
