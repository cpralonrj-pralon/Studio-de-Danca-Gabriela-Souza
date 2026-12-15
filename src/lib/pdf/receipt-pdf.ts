"use client";

import { buildReceiptPdfDocument } from "./receipt-pdf-core";
import type { ReceiptViewData } from "@/lib/queries/sales-types";

export async function downloadReceiptPdf(receipt: ReceiptViewData, qrDataUrl?: string) {
  const doc = buildReceiptPdfDocument(receipt, qrDataUrl);
  doc.save(`comprovante-${receipt.order_number}.pdf`);
}
