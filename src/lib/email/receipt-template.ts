import {
  formatCents,
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  SALE_TYPE_LABELS,
} from "@/lib/formatters";
import type { ReceiptViewData } from "@/lib/queries/sales-types";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildReceiptEmailContent(
  receipt: ReceiptViewData,
  options?: { qrImageSrc?: string }
): { subject: string; html: string; text: string } {
  const subject = `Comprovante de Ingressos — ${receipt.event_name} (Pedido ${receipt.order_number})`;

  const seatRowsHtml = receipt.items
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e7e2db;font-size:13px;color:#1c1917;">${escapeHtml(item.floor_name)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e7e2db;font-size:13px;color:#1c1917;">${escapeHtml(item.sector_name)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e7e2db;font-size:13px;font-weight:700;color:#1c1917;text-align:center;">${escapeHtml(item.row_label)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e7e2db;font-size:13px;font-weight:700;color:#1c1917;text-align:center;">${escapeHtml(item.seat_number)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e7e2db;font-size:13px;color:#1c1917;text-align:right;white-space:nowrap;">${escapeHtml(formatCents(item.unit_price_cents))}</td>
      </tr>`
    )
    .join("");

  const qrBlockHtml = options?.qrImageSrc
    ? `
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;background:#faf9f7;border:1px solid #e7e2db;border-radius:8px;">
        <tr>
          <td style="padding:14px;width:110px;vertical-align:middle;">
            <img src="${options.qrImageSrc}" alt="QR Code do pedido ${escapeHtml(receipt.order_number)}" width="96" height="96" style="display:block;border-radius:6px;border:1px solid #e7e2db;background:#ffffff;" />
          </td>
          <td style="padding:14px 14px 14px 4px;vertical-align:middle;font-size:12px;color:#57534e;line-height:1.5;">
            <strong style="color:#1c1917;font-size:13px;">Identificador Digital do Pedido</strong><br/>
            Pedido: <span style="font-family:monospace;color:#1c1917;">${escapeHtml(receipt.order_number)}</span><br/>
            O comprovante completo em <strong>PDF</strong> também segue anexado a este e-mail.
          </td>
        </tr>
      </table>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#faf9f7;font-family:Arial,Helvetica,sans-serif;color:#1c1917;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#faf9f7;padding:24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background-color:#ffffff;border:1px solid #e7e2db;border-radius:12px;overflow:hidden;">
          <!-- Cabecalho -->
          <tr>
            <td style="background-color:#6d2842;padding:22px 24px;color:#ffffff;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td>
                    <div style="font-size:20px;font-weight:700;letter-spacing:0.3px;">${escapeHtml(receipt.system_name || "BalletTicket")}</div>
                    <div style="font-size:13px;opacity:0.9;margin-top:2px;">${escapeHtml(receipt.school_display_name || receipt.school_name)}</div>
                  </td>
                  <td align="right" style="vertical-align:top;">
                    <div style="font-size:11px;text-transform:uppercase;opacity:0.85;">Pedido Nº</div>
                    <div style="font-size:16px;font-weight:700;margin-top:2px;">${escapeHtml(receipt.order_number)}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Corpo -->
          <tr>
            <td style="padding:24px;">
              <h1 style="margin:0 0 6px 0;font-size:17px;color:#1c1917;">Comprovante de Venda de Ingressos</h1>
              <p style="margin:0 0 18px 0;font-size:13px;color:#6b635b;">
                Olá${receipt.buyer_name ? `, <strong>${escapeHtml(receipt.buyer_name)}</strong>` : ""}! Confirmamos o registro dos seus ingressos.
              </p>

              <!-- Espetaculo -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#faf9f7;border:1px solid #e7e2db;border-radius:8px;margin-bottom:18px;">
                <tr>
                  <td style="padding:14px 16px;font-size:13px;line-height:1.6;">
                    <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:#6d2842;margin-bottom:4px;">Dados do Espetáculo</div>
                    <div style="font-size:15px;font-weight:700;color:#1c1917;">${escapeHtml(receipt.event_name)}</div>
                    <div><strong>Teatro:</strong> ${escapeHtml(receipt.venue_name)}</div>
                    ${receipt.venue_address ? `<div><strong>Endereço:</strong> ${escapeHtml(receipt.venue_address)}</div>` : ""}
                    <div><strong>Data e Horário:</strong> ${escapeHtml(formatDateBR(receipt.event_date))} às ${escapeHtml(formatTimeBR(receipt.event_time))}</div>
                  </td>
                </tr>
              </table>

              <!-- Assentos -->
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:#6b635b;margin-bottom:8px;">
                Assentos (${receipt.items.length})
              </div>
              <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e7e2db;border-radius:8px;border-collapse:collapse;">
                <thead>
                  <tr style="background:#f5f2ee;">
                    <th align="left" style="padding:8px 10px;font-size:11px;text-transform:uppercase;color:#6b635b;">Piso</th>
                    <th align="left" style="padding:8px 10px;font-size:11px;text-transform:uppercase;color:#6b635b;">Setor</th>
                    <th align="center" style="padding:8px 10px;font-size:11px;text-transform:uppercase;color:#6b635b;">Fileira</th>
                    <th align="center" style="padding:8px 10px;font-size:11px;text-transform:uppercase;color:#6b635b;">Assento</th>
                    <th align="right" style="padding:8px 10px;font-size:11px;text-transform:uppercase;color:#6b635b;">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  ${seatRowsHtml}
                </tbody>
              </table>

              <!-- Resumo financeiro -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;">
                <tr>
                  <td style="font-size:13px;color:#6b635b;line-height:1.6;">
                    <div><strong>Forma de pagamento:</strong> ${escapeHtml(PAYMENT_METHOD_LABELS[receipt.payment_method])}</div>
                    <div><strong>Tipo:</strong> ${escapeHtml(SALE_TYPE_LABELS[receipt.sale_type])} · <strong>Status:</strong> ${escapeHtml(SALE_STATUS_LABELS[receipt.status])}</div>
                    <div><strong>Data da venda:</strong> ${escapeHtml(formatDateTimeBR(receipt.sold_at))}</div>
                  </td>
                  <td align="right" style="vertical-align:bottom;">
                    <div style="font-size:11px;text-transform:uppercase;color:#6b635b;">Valor Total</div>
                    <div style="font-size:22px;font-weight:700;color:#6d2842;">${escapeHtml(formatCents(receipt.total_cents))}</div>
                  </td>
                </tr>
              </table>

              ${qrBlockHtml}
            </td>
          </tr>

          <!-- Rodape -->
          <tr>
            <td style="background:#f5f2ee;padding:14px 24px;text-align:center;font-size:12px;color:#6b635b;border-top:1px solid #e7e2db;">
              ${escapeHtml(receipt.receipt_footer || "Apresente este comprovante na entrada do teatro.")}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const seatLinesText = receipt.items
    .map(
      (i) =>
        `- ${i.floor_name} | ${i.sector_name} | Fileira ${i.row_label} | Assento ${i.seat_number} | ${formatCents(i.unit_price_cents)}`
    )
    .join("\n");

  const text = [
    `${receipt.system_name} — ${receipt.school_display_name}`,
    `COMPROVANTE DE VENDA DE INGRESSOS`,
    `Pedido: ${receipt.order_number}`,
    `Espetáculo: ${receipt.event_name}`,
    `Teatro: ${receipt.venue_name}${receipt.venue_address ? ` (${receipt.venue_address})` : ""}`,
    `Data e Horário: ${formatDateBR(receipt.event_date)} às ${formatTimeBR(receipt.event_time)}`,
    `Comprador: ${receipt.buyer_name || "Não informado"}`,
    `Forma de Pagamento: ${PAYMENT_METHOD_LABELS[receipt.payment_method]}`,
    `Assentos:`,
    seatLinesText,
    `Valor Total: ${formatCents(receipt.total_cents)}`,
    receipt.receipt_footer || "",
  ]
    .filter(Boolean)
    .join("\n");

  return { subject, html, text };
}
