import { jsPDF } from "jspdf";
import { formatCents, formatDateBR, formatTimeBR } from "@/lib/formatters";
import { formatTicketSeatDisplay } from "@/lib/venue-presets/lonas-culturais";

export interface DigitalTicketPdfData {
  schoolName: string;
  orderNumber: string;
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
  qrDataUrl: string;
}

/**
 * Gera e faz download de um ingresso digital individual em PDF (Identidade Azul e Branco)
 * contendo QR Code assinado (sem dados pessoais expostos no QR) e todos os detalhes do assento.
 */
export function downloadDigitalTicketPdf(ticket: DigitalTicketPdfData) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a5" });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Cabeçalho Azul Royal
  doc.setFillColor(11, 36, 84); // #0b2454
  doc.rect(0, 0, pageWidth, 34, "F");

  doc.setTextColor(191, 219, 254); // blue-200
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(ticket.schoolName.toUpperCase(), 14, 12);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(ticket.eventTitle.slice(0, 44), 14, 22);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`Ingresso Digital Oficial · Pedido ${ticket.orderNumber}`, 14, 29);

  // Cartão de Informações do Espetáculo e Assento
  doc.setDrawColor(219, 234, 254);
  doc.setFillColor(248, 251, 255);
  doc.roundedRect(12, 42, pageWidth - 24, 54, 3, 3, "FD");

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.text("DATA E HORÁRIO", 18, 51);
  doc.text("LOCAL / TEATRO", 82, 51);

  doc.setTextColor(11, 36, 84);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  const dateLabel = ticket.eventDate
    ? `${formatDateBR(ticket.eventDate)}${ticket.eventTime ? ` às ${formatTimeBR(ticket.eventTime)}` : ""}`
    : "A confirmar";
  doc.text(dateLabel, 18, 57);
  doc.text((ticket.venueName ?? "Teatro").slice(0, 28), 82, 57);

  doc.setTextColor(100, 116, 139);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("PISO / SETOR", 18, 69);
  doc.text("LUGAR RESERVADO", 82, 69);

  doc.setTextColor(29, 78, 216); // #1d4ed8
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`${ticket.floorName} · ${ticket.sectorName}`.slice(0, 32), 18, 75);
  doc.text(formatTicketSeatDisplay(ticket.rowLabel, ticket.seatNumber).slice(0, 32), 82, 75);

  doc.setTextColor(100, 116, 139);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("PORTADOR", 18, 86);
  doc.text("VALOR", 104, 86);

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text((ticket.holderName || "Portador não informado").slice(0, 38), 18, 92);
  doc.text(formatCents(ticket.unitPriceCents), 104, 92);

  // Área do QR Code de Validação na Portaria
  const qrSize = 58;
  const qrX = (pageWidth - qrSize) / 2;
  const qrY = 106;

  doc.setDrawColor(191, 219, 254);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8, 3, 3, "FD");
  doc.addImage(ticket.qrDataUrl, "PNG", qrX, qrY, qrSize, qrSize);

  doc.setTextColor(11, 36, 84);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("Apresente este QR Code na entrada do teatro", pageWidth / 2, qrY + qrSize + 12, {
    align: "center",
  });

  doc.setTextColor(100, 116, 139);
  doc.setFont("courier", "normal");
  doc.setFontSize(8);
  doc.text(`Código de validação: ${ticket.ticketCode.toUpperCase()}`, pageWidth / 2, qrY + qrSize + 18, {
    align: "center",
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.text(
    "Ingresso individual e intransferível após leitura na portaria · QR Code protegido sem exposição de dados pessoais.",
    pageWidth / 2,
    qrY + qrSize + 26,
    { align: "center", maxWidth: pageWidth - 24 }
  );

  const safeCode = `${ticket.orderNumber}-${ticket.rowLabel}${ticket.seatNumber}`.replace(
    /[^a-zA-Z0-9_-]/g,
    ""
  );
  doc.save(`ingresso-${safeCode}.pdf`);
}
