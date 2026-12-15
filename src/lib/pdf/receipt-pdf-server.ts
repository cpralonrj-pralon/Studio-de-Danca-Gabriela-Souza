import QRCode from "qrcode";
import { buildReceiptPdfDocument } from "./receipt-pdf-core";
import type { ReceiptViewData } from "@/lib/queries/sales-types";

export async function generateReceiptQrArtifacts(receipt: ReceiptViewData): Promise<{
  payload: string;
  pngBuffer: Buffer;
  dataUrl: string;
}> {
  const payload =
    receipt.items[0]?.qr_payload ??
    JSON.stringify({
      v: 1,
      order: receipt.order_number,
      event_id: receipt.event_id,
    });

  const pngBuffer = await QRCode.toBuffer(payload, {
    type: "png",
    width: 220,
    margin: 1,
    color: { dark: "#1C1917", light: "#FFFFFF" },
  });

  const dataUrl = `data:image/png;base64,${pngBuffer.toString("base64")}`;
  return { payload, pngBuffer, dataUrl };
}

/**
 * Gera o PDF do comprovante no servidor (Node.js) para envio em anexo no e-mail.
 */
export async function generateReceiptPdfBuffer(
  receipt: ReceiptViewData,
  qrDataUrl?: string
): Promise<Buffer> {
  const doc = buildReceiptPdfDocument(receipt, qrDataUrl);
  const arrayBuffer = doc.output("arraybuffer");
  return Buffer.from(arrayBuffer);
}
