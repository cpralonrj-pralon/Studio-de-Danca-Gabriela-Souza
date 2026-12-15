import nodemailer from "nodemailer";
import {
  generateReceiptPdfBuffer,
  generateReceiptQrArtifacts,
} from "@/lib/pdf/receipt-pdf-server";
import { buildReceiptEmailContent } from "@/lib/email/receipt-template";
import type { ReceiptViewData } from "@/lib/queries/sales-types";

export interface EmailSendResult {
  sent: boolean;
  skipped?: boolean;
  provider?: "smtp" | "resend";
  messageId?: string;
  recipient?: string;
  error?: string;
}

export function getConfiguredEmailProvider(): "smtp" | "resend" | null {
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    return "smtp";
  }
  if (process.env.RESEND_API_KEY) {
    return "resend";
  }
  return null;
}

/**
 * Envia o comprovante de venda (HTML completo + PDF em anexo + QR Code)
 * usando SMTP (Gmail com Senha de App ou outro SMTP) ou Resend API.
 */
export async function sendSaleReceiptEmail(
  receipt: ReceiptViewData,
  overrideRecipient?: string | null
): Promise<EmailSendResult> {
  const recipient = (overrideRecipient ?? receipt.buyer_email ?? "").trim();
  if (!recipient) {
    return {
      sent: false,
      skipped: true,
      error: "E-mail do comprador não informado.",
    };
  }

  const provider = getConfiguredEmailProvider();
  if (!provider) {
    return {
      sent: false,
      skipped: true,
      recipient,
      error:
        "Provedor de e-mail não configurado no .env.local (configure SMTP_USER/SMTP_PASS ou RESEND_API_KEY).",
    };
  }

  try {
    const qr = await generateReceiptQrArtifacts(receipt);
    const pdfBuffer = await generateReceiptPdfBuffer(receipt, qr.dataUrl);
    const pdfFilename = `comprovante-${receipt.order_number}.pdf`;
    const fromName = receipt.school_display_name || receipt.system_name || "BalletTicket";

    if (provider === "smtp") {
      const host = process.env.SMTP_HOST || "smtp.gmail.com";
      const port = Number(process.env.SMTP_PORT || "587");
      const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465;
      const fromAddress = process.env.EMAIL_FROM || `"${fromName}" <${process.env.SMTP_USER}>`;

      const { subject, html, text } = buildReceiptEmailContent(receipt, {
        qrImageSrc: "cid:ticket-qr@balletticket",
      });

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
          {
            filename: `qrcode-${receipt.order_number}.png`,
            content: qr.pngBuffer,
            cid: "ticket-qr@balletticket",
            contentType: "image/png",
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

    // Provedor Resend API (sem dependencia extra)
    const fromAddress =
      process.env.EMAIL_FROM || `${fromName} <onboarding@resend.dev>`;
    const { subject, html, text } = buildReceiptEmailContent(receipt, {
      qrImageSrc: qr.dataUrl,
    });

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

    const body = (await response.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
    };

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
      error: err instanceof Error ? err.message : "Erro desconhecido ao enviar e-mail.",
    };
  }
}
