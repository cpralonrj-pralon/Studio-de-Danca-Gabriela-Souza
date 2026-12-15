import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getTicketQrSecret(): string {
  return (
    process.env.TICKET_QR_SECRET?.trim() ||
    process.env.QUEUE_TOKEN_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "balletticket-dev-ticket-qr-secret"
  );
}

function computeTicketSignature(ticketCode: string): string {
  return createHmac("sha256", getTicketQrSecret())
    .update(`BT1:${ticketCode.toLowerCase()}`)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Gera payload de QR Code seguro e assinado (BT1.<uuid>.<hmac16>).
 * NUNCA expõe dados pessoais (nome, CPF, telefone ou e-mail) diretamente no QR Code.
 */
export function buildSignedTicketQrPayload(ticketCode: string): string {
  const normalized = ticketCode.trim().toLowerCase();
  const sig = computeTicketSignature(normalized);
  return `BT1.${normalized}.${sig}`;
}

/**
 * Analisa e verifica a entrada lida pelo scanner da portaria ou digitada manualmente.
 * Suporta:
 *   1) Payload assinado: BT1.<uuid>.<hmac16> (verifica assinatura em tempo constante!)
 *   2) Payload legado JSON: {"ticket":"<uuid>",...} (compatibilidade com vendas V1)
 *   3) UUID direto ou BT1.<uuid> digitado manualmente na portaria
 */
export function parseAndVerifyTicketGateInput(rawInput: string):
  | { ok: true; ticketCode: string; signatureVerified: boolean }
  | { ok: false; reason: "invalid_format" | "invalid_signature"; message: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, reason: "invalid_format", message: "Informe ou escaneie o código do ingresso." };
  }

  // Formato assinado BT1.<uuid>.<sig>
  if (trimmed.startsWith("BT1.")) {
    const parts = trimmed.split(".");
    if (parts.length === 3) {
      const code = parts[1].toLowerCase();
      const providedSig = parts[2].toLowerCase();
      if (!UUID_REGEX.test(code)) {
        return { ok: false, reason: "invalid_format", message: "Código de ingresso malformado." };
      }
      const expectedSig = computeTicketSignature(code);
      const a = Buffer.from(providedSig, "utf8");
      const b = Buffer.from(expectedSig, "utf8");
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return {
          ok: false,
          reason: "invalid_signature",
          message: "Assinatura criptográfica do QR Code inválida ou adulterada!",
        };
      }
      return { ok: true, ticketCode: code, signatureVerified: true };
    }
    if (parts.length === 2 && UUID_REGEX.test(parts[1])) {
      return { ok: true, ticketCode: parts[1].toLowerCase(), signatureVerified: false };
    }
    return { ok: false, reason: "invalid_format", message: "Formato de QR Code inválido." };
  }

  // Formato JSON legado V1
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { ticket?: string };
      if (parsed.ticket && UUID_REGEX.test(parsed.ticket)) {
        return { ok: true, ticketCode: parsed.ticket.toLowerCase(), signatureVerified: false };
      }
    } catch {
      return { ok: false, reason: "invalid_format", message: "QR Code JSON inválido." };
    }
  }

  // UUID puro digitado manualmente
  if (UUID_REGEX.test(trimmed)) {
    return { ok: true, ticketCode: trimmed.toLowerCase(), signatureVerified: false };
  }

  return {
    ok: false,
    reason: "invalid_format",
    message: "Código não reconhecido. Escaneie o QR Code ou informe o código completo do ingresso.",
  };
}
