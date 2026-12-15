import nodemailer from "nodemailer";
import { getConfiguredEmailProvider, type EmailSendResult } from "@/lib/email/mailer";
import {
  buildBillingReceiptEmailContent,
  generateBillingReceiptPdfBuffer,
} from "@/lib/pdf/billing-receipt-pdf";
import type { BillingReceiptListItem } from "@/types/financial";

export async function sendBillingReceiptEmail(
  receipt: BillingReceiptListItem,
  overrideRecipient?: string | null
): Promise<EmailSendResult> {
  const recipient = (overrideRecipient ?? receipt.snapshot.guardian_email ?? "").trim();
  if (!recipient) {
    return {
      sent: false,
      skipped: true,
      error: "E-mail do responsável não informado.",
    };
  }

  const provider = getConfiguredEmailProvider();
  if (!provider) {
    return {
      sent: false,
      skipped: true,
      recipient,
      error: "Provedor de e-mail não configurado no .env.local (SMTP ou RESEND_API_KEY).",
    };
  }

  try {
    const pdfBuffer = generateBillingReceiptPdfBuffer(receipt);
    const pdfFilename = `recibo-${receipt.receipt_number}.pdf`;
    const { subject, html, text } = buildBillingReceiptEmailContent(receipt);
    const fromName = receipt.snapshot.school_name || "BalletTicket";

    if (provider === "smtp") {
      const host = process.env.SMTP_HOST || "smtp.gmail.com";
      const port = Number(process.env.SMTP_PORT || "587");
      const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465;
      const fromAddress = process.env.EMAIL_FROM || `"${fromName}" <${process.env.SMTP_USER}>`;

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
        subject,
        text,
        html,
        attachments: [
          {
            filename: pdfFilename,
            content: pdfBuffer,
            contentType: "application/pdf",
          },
        ],
      });

      return {
        sent: true,
        provider: "smtp",
        messageId: info.messageId,
        recipient,
      };
    }

    const fromAddress = process.env.EMAIL_FROM || `${fromName} <onboarding@resend.dev>`;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [recipient],
        subject,
        html,
        text,
        attachments: [
          {
            filename: pdfFilename,
            content: pdfBuffer.toString("base64"),
          },
        ],
      }),
    });

    const body = (await response.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!response.ok) {
      return {
        sent: false,
        provider: "resend",
        recipient,
        error: body.message || `Falha no envio via Resend (HTTP ${response.status}).`,
      };
    }

    return {
      sent: true,
      provider: "resend",
      messageId: body.id,
      recipient,
    };
  } catch (err) {
    return {
      sent: false,
      provider,
      recipient,
      error: err instanceof Error ? err.message : "Erro ao enviar recibo por e-mail.",
    };
  }
}
