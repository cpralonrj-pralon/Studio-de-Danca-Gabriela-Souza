import { jsPDF } from "jspdf";
import { formatCents, formatDateTimeBR } from "@/lib/formatters";
import { BILLING_PAYMENT_METHOD_LABELS } from "@/lib/financial/engine";
import { formatCpf } from "@/lib/school/formatters";
import type { BillingReceiptListItem } from "@/types/financial";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Construtor único do Recibo Financeiro Escolar em PDF (suporta Pagamento e Estorno vinculado).
 */
export function buildBillingReceiptPdfDocument(receipt: BillingReceiptListItem): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const snap = receipt.snapshot;
  const isRefund = receipt.kind === "refund";
  let y = 18;

  // Cabeçalho
  if (isRefund) {
    doc.setFillColor(180, 35, 35);
  } else {
    doc.setFillColor(109, 40, 66);
  }
  doc.rect(0, 0, pageWidth, 28, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(snap.school_name || "Escola de Dança", 15, 13);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  if (snap.school_document) {
    doc.text(`CNPJ/CPF: ${snap.school_document}`, 15, 20);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(receipt.receipt_number, pageWidth - 15, 13, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(isRefund ? "COMPROVANTE DE ESTORNO" : "RECIBO DE PAGAMENTO", pageWidth - 15, 20, {
    align: "right",
  });

  y = 40;
  doc.setTextColor(28, 25, 23);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13.5);
  doc.text(
    isRefund
      ? "COMPROVANTE DE ESTORNO FINANCEIRO"
      : "RECIBO DE QUITAÇÃO FINANCEIRA ESCOLAR",
    15,
    y
  );
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(107, 99, 91);
  doc.text(`Emitido em ${formatDateTimeBR(receipt.issued_at)}`, 15, y);

  if (isRefund && snap.original_receipt_number) {
    y += 5.5;
    doc.setTextColor(180, 35, 35);
    doc.setFont("helvetica", "bold");
    doc.text(
      `Vinculado ao recibo original: ${snap.original_receipt_number}${snap.refund_reason ? ` · Motivo: ${snap.refund_reason}` : ""}`,
      15,
      y
    );
  }

  y += 9;
  doc.setDrawColor(231, 226, 219);
  doc.line(15, y, pageWidth - 15, y);
  y += 8;

  // Dados do pagador
  doc.setTextColor(28, 25, 23);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Responsável Pagador e Forma de Pagamento", 15, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Responsável: ${snap.guardian_name}`, 15, y);
  y += 5.5;
  if (snap.guardian_cpf) {
    doc.text(`CPF: ${formatCpf(snap.guardian_cpf)}`, 15, y);
    y += 5.5;
  }
  if (snap.guardian_email) {
    doc.text(`E-mail: ${snap.guardian_email}`, 15, y);
    y += 5.5;
  }
  doc.text(
    `Forma de Pagamento: ${BILLING_PAYMENT_METHOD_LABELS[receipt.payment_method]}`,
    15,
    y
  );
  y += 5.5;
  doc.text(`Data do Pagamento: ${formatDateTimeBR(snap.paid_at || receipt.issued_at)}`, 15, y);

  y += 9;
  doc.line(15, y, pageWidth - 15, y);
  y += 8;

  // Tabela de cobranças quitadas / estornadas
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Discriminação das Cobranças", 15, y);
  y += 7;

  doc.setFillColor(245, 242, 238);
  doc.rect(15, y - 4.5, pageWidth - 30, 7, "F");
  doc.setFontSize(8.5);
  doc.text("Cobrança", 17, y);
  doc.text("Aluno", 46, y);
  doc.text("Descrição / Competência", 95, y);
  doc.text("Valor", pageWidth - 17, y, { align: "right" });
  y += 6;

  doc.setFont("helvetica", "normal");
  for (const item of snap.items ?? []) {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    doc.text(item.charge_number, 17, y);
    doc.text(item.student_name.slice(0, 22), 46, y);
    const desc = `${item.description}${item.competence_month ? ` (${item.competence_month})` : ""}`;
    doc.text(desc.slice(0, 38), 95, y);
    doc.text(formatCents(item.allocated_cents), pageWidth - 17, y, { align: "right" });
    y += 5.5;
  }

  y += 4;
  doc.line(15, y, pageWidth - 15, y);
  y += 8;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(isRefund ? "Valor Estornado:" : "Valor Total Recebido:", 115, y);
  doc.text(formatCents(receipt.amount_cents), pageWidth - 15, y, { align: "right" });

  if (snap.notes) {
    y += 10;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(107, 99, 91);
    doc.text(`Observações: ${snap.notes}`, 15, y);
  }

  const footer =
    receipt.receipt_footer || "Recibo válido como comprovante de quitação financeira escolar.";
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8.5);
  doc.setTextColor(107, 99, 91);
  doc.text(footer, pageWidth / 2, Math.min(y + 18, 282), { align: "center" });

  return doc;
}

export function generateBillingReceiptPdfBuffer(receipt: BillingReceiptListItem): Buffer {
  const doc = buildBillingReceiptPdfDocument(receipt);
  return Buffer.from(doc.output("arraybuffer"));
}

export function buildBillingReceiptEmailContent(receipt: BillingReceiptListItem): {
  subject: string;
  html: string;
  text: string;
} {
  const snap = receipt.snapshot;
  const isRefund = receipt.kind === "refund";
  const subject = isRefund
    ? `Comprovante de Estorno ${receipt.receipt_number} — ${snap.school_name}`
    : `Recibo de Pagamento ${receipt.receipt_number} — ${snap.school_name}`;

  const rowsHtml = (snap.items ?? [])
    .map(
      (it) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e7e2db;font-size:13px;">${escapeHtml(it.charge_number)}</td>
        <td style="padding:8px;border-bottom:1px solid #e7e2db;font-size:13px;">${escapeHtml(it.student_name)}</td>
        <td style="padding:8px;border-bottom:1px solid #e7e2db;font-size:13px;">${escapeHtml(it.description)}</td>
        <td style="padding:8px;border-bottom:1px solid #e7e2db;font-size:13px;text-align:right;">${escapeHtml(formatCents(it.allocated_cents))}</td>
      </tr>`
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<body style="margin:0;padding:24px;background:#faf9f7;font-family:Arial,sans-serif;color:#1c1917;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e7e2db;border-radius:10px;overflow:hidden;">
    <tr>
      <td style="background:${isRefund ? "#b42323" : "#6d2842"};padding:20px 24px;color:#ffffff;">
        <div style="font-size:18px;font-weight:700;">${escapeHtml(snap.school_name)}</div>
        <div style="font-size:13px;opacity:0.9;margin-top:4px;">${isRefund ? "Comprovante de Estorno" : "Recibo de Pagamento"} · ${escapeHtml(receipt.receipt_number)}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <p style="margin:0 0 12px 0;font-size:14px;">Olá, <strong>${escapeHtml(snap.guardian_name)}</strong>!</p>
        <p style="margin:0 0 18px 0;font-size:13px;color:#57534e;">
          ${isRefund ? `Confirmamos o registro do estorno vinculado ao recibo ${escapeHtml(snap.original_receipt_number ?? "")}.` : "Confirmamos o recebimento do pagamento escolar abaixo. O recibo completo em PDF segue em anexo."}
        </p>
        <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e7e2db;border-collapse:collapse;">
          <thead>
            <tr style="background:#f5f2ee;">
              <th align="left" style="padding:8px;font-size:11px;text-transform:uppercase;">Cobrança</th>
              <th align="left" style="padding:8px;font-size:11px;text-transform:uppercase;">Aluno</th>
              <th align="left" style="padding:8px;font-size:11px;text-transform:uppercase;">Descrição</th>
              <th align="right" style="padding:8px;font-size:11px;text-transform:uppercase;">Valor</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <p style="margin:16px 0 0 0;font-size:15px;font-weight:700;text-align:right;color:${isRefund ? "#b42323" : "#6d2842"};">
          ${isRefund ? "Total Estornado" : "Total Recebido"}: ${escapeHtml(formatCents(receipt.amount_cents))}
        </p>
        <p style="margin:8px 0 0 0;font-size:12px;color:#6b635b;">
          Forma: ${escapeHtml(BILLING_PAYMENT_METHOD_LABELS[receipt.payment_method])} · Emitido em ${escapeHtml(formatDateTimeBR(receipt.issued_at))}
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${snap.school_name} — ${receipt.receipt_number}`,
    `Responsável: ${snap.guardian_name}`,
    `${isRefund ? "Total Estornado" : "Total Recebido"}: ${formatCents(receipt.amount_cents)}`,
    `Forma: ${BILLING_PAYMENT_METHOD_LABELS[receipt.payment_method]}`,
    `Data: ${formatDateTimeBR(receipt.issued_at)}`,
  ].join("\n");

  return { subject, html, text };
}
