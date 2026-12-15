import QRCode from "qrcode";

/**
 * Gera uma imagem PNG em Data URL para um payload de ingresso.
 * Preparado para evolucao futura de ingresso digital com validacao na portaria.
 */
export async function generateTicketQrDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: 180,
    margin: 1,
    color: {
      dark: "#1C1917",
      light: "#FFFFFF",
    },
  });
}
