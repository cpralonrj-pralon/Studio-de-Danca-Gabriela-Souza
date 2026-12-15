import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

export interface QueueAccessTokenPayload {
  entryId: string;
  admissionId: string;
  eventId: string;
  jti: string;
  exp: number; // unix seconds
}

function getQueueSigningSecret(): string {
  const secret =
    process.env.QUEUE_TOKEN_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "balletticket-dev-queue-secret-do-not-use-in-prod";
  return secret;
}

/**
 * Gera token assinado HMAC-SHA256 pelo servidor para comprovar admissão válida da Fila Virtual.
 * Nunca pode ser forjado ou estendido pelo navegador.
 */
export function signQueueAccessToken(payload: QueueAccessTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getQueueSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

/**
 * Valida assinatura em tempo constante, expiração e correspondência do evento.
 */
export function verifyQueueAccessToken(
  token: string | null | undefined,
  expectedEventId: string,
  nowMs: number = Date.now()
): { valid: true; payload: QueueAccessTokenPayload } | { valid: false; reason: string } {
  if (!token || !token.includes(".")) {
    return { valid: false, reason: "TOKEN_MISSING" };
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return { valid: false, reason: "TOKEN_MALFORMED" };
  }

  const [encoded, providedSig] = parts;
  const expectedSig = createHmac("sha256", getQueueSigningSecret())
    .update(encoded)
    .digest("base64url");

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: "INVALID_SIGNATURE" };
  }

  let parsed: QueueAccessTokenPayload;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as QueueAccessTokenPayload;
  } catch {
    return { valid: false, reason: "INVALID_PAYLOAD" };
  }

  if (
    !parsed.entryId ||
    !parsed.admissionId ||
    !parsed.eventId ||
    !parsed.jti ||
    typeof parsed.exp !== "number"
  ) {
    return { valid: false, reason: "INCOMPLETE_PAYLOAD" };
  }

  if (parsed.eventId !== expectedEventId) {
    return { valid: false, reason: "EVENT_MISMATCH" };
  }

  if (Math.floor(nowMs / 1000) >= parsed.exp) {
    return { valid: false, reason: "TOKEN_EXPIRED" };
  }

  return { valid: true, payload: parsed };
}
