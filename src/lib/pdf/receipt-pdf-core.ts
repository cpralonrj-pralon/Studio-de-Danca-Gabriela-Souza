import { jsPDF } from "jspdf";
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

/**
 * Construtor único e compartilhado do PDF de comprovante (usado no cliente e no servidor).
 */
export function buildReceiptPdfDocument(
  receipt: ReceiptViewData,
  qrDataUrl?: string
): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 18;

  // Cabeçalho institucional
  doc.setFillColor(109, 40, 66); // #6D2842
  doc.rect(0, 0, pageWidth, 28, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(receipt.system_name || "BalletTicket", 15, 13);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(receipt.school_display_name || receipt.school_name, 15, 20);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`Pedido: ${receipt.order_number}`, pageWidth - 15, 13, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`Status: ${SALE_STATUS_LABELS[receipt.status]}`, pageWidth - 15, 20, {
    align: "right",
  });

  y = 40;
  doc.setTextColor(28, 25, 23);

  // Título
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("COMPROVANTE DE VENDA DE INGRESSOS", 15, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(107, 99, 91);
  doc.text(
    `${SALE_TYPE_LABELS[receipt.sale_type]} · Emitido em ${formatDateTimeBR(receipt.sold_at)}`,
    15,
    y
  );

  if (receipt.status === "cancelled") {
    y += 7;
    doc.setTextColor(185, 28, 28);
    doc.setFont("helvetica", "bold");
    doc.text(
      `COMPROVANTE CANCELADO${receipt.cancellation_reason ? ` — Motivo: ${receipt.cancellation_reason}` : ""}`,
      15,
      y
    );
  }

  y += 9;
  doc.setDrawColor(231, 226, 219);
  doc.line(15, y, pageWidth - 15, y);
  y += 8;

  // Dados do Espetáculo
  doc.setTextColor(28, 25, 23);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Dados do Espetáculo", 15, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Espetáculo: ${receipt.event_name}`, 15, y);
  y += 5.5;
  doc.text(`Escola: ${receipt.school_display_name || receipt.school_name}`, 15, y);
  y += 5.5;
  doc.text(`Teatro: ${receipt.venue_name}`, 15, y);
  y += 5.5;
  if (receipt.venue_address) {
    doc.text(`Endereço: ${receipt.venue_address}`, 15, y);
    y += 5.5;
  }
  doc.text(
    `Data e Horário: ${formatDateBR(receipt.event_date)} às ${formatTimeBR(receipt.event_time)}`,
    15,
    y
  );

  y += 9;
  doc.line(15, y, pageWidth - 15, y);
  y += 8;

  // Comprador e Pagamento
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Comprador e Pagamento", 15, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Comprador: ${receipt.buyer_name || "Não informado"}`, 15, y);
  y += 5.5;
  if (receipt.buyer_phone) {
    doc.text(`Telefone: ${receipt.buyer_phone}`, 15, y);
    y += 5.5;
  }
  if (receipt.buyer_email) {
    doc.text(`E-mail: ${receipt.buyer_email}`, 15, y);
    y += 5.5;
  }
  doc.text(
    `Forma de Pagamento: ${PAYMENT_METHOD_LABELS[receipt.payment_method]}`,
    15,
    y
  );
  y += 5.5;
  doc.text(`Atendimento: ${receipt.operator_name}`, 15, y);

  y += 9;
  doc.line(15, y, pageWidth - 15, y);
  y += 8;

  // Tabela de Assentos
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`Assentos (${receipt.items.length})`, 15, y);
  y += 7;

  doc.setFillColor(245, 242, 238);
  doc.rect(15, y - 4.5, pageWidth - 30, 7, "F");
  doc.setFontSize(9);
  doc.text("Piso", 17, y);
  doc.text("Setor", 65, y);
  doc.text("Fileira", 112, y);
  doc.text("Assento", 135, y);
  doc.text("Valor", pageWidth - 17, y, { align: "right" });
  y += 6;

  doc.setFont("helvetica", "normal");
  for (const item of receipt.items) {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    doc.text(item.floor_name.slice(0, 24), 17, y);
    doc.text(item.sector_name.slice(0, 22), 65, y);
    doc.text(item.row_label, 112, y);
    doc.text(item.seat_number, 135, y);
    doc.text(formatCents(item.unit_price_cents), pageWidth - 17, y, { align: "right" });
    y += 5.5;
  }

  y += 4;
  doc.line(15, y, pageWidth - 15, y);
  y += 7;

  if (receipt.discount_cents > 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(107, 99, 91);
    doc.text(`Subtotal: ${formatCents(receipt.subtotal_cents)}`, pageWidth - 15, y, {
      align: "right",
    });
    y += 5;
    doc.text(`Desconto / Cortesia: -${formatCents(receipt.discount_cents)}`, pageWidth - 15, y, {
      align: "right",
    });
    y += 6.5;
  }

  // Total
  doc.setTextColor(28, 25, 23);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Valor Total:", 130, y);
  doc.text(formatCents(receipt.total_cents), pageWidth - 15, y, { align: "right" });

  if (qrDataUrl && y < 245) {
    y += 10;
    doc.addImage(qrDataUrl, "PNG", 15, y, 28, 28);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(107, 99, 91);
    doc.text("Código QR de identificação digital do pedido", 48, y + 10);
    doc.text(`Pedido: ${receipt.order_number}`, 48, y + 16);
    y += 32;
  } else {
    y += 12;
  }

  if (receipt.receipt_footer) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(107, 99, 91);
    doc.text(receipt.receipt_footer, pageWidth / 2, Math.min(y + 6, 282), {
      align: "center",
    });
  }

  return doc;
}
