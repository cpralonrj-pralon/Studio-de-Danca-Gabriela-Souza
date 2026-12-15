import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Comparação em tempo constante contra ataques de timing.
 */
export function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/**
 * Calcula HMAC-SHA256 em hexadecimal minúsculo.
 */
export function computeHmacSha256Hex(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

/**
 * Valida header no formato `sha256=<hex>` ou `<hex>` usando HMAC-SHA256.
 */
export function verifyHmacSha256Signature(
  secret: string,
  payload: string,
  providedHeader: string | null | undefined
): boolean {
  if (!secret || !providedHeader) return false;
  const cleaned = providedHeader.trim().replace(/^sha256=/i, "");
  if (!cleaned) return false;
  const expected = computeHmacSha256Hex(secret, payload);
  return safeCompareStrings(expected.toLowerCase(), cleaned.toLowerCase());
}

/**
 * Faz parsing de headers chave=valor separados por vírgula (Stripe / Mercado Pago).
 * Exemplo: "t=1700000000,v1=abcdef..."
 */
export function parseKeyValueSignatureHeader(header: string): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const part of header.split(",")) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    if (!key || !value) continue;
    if (!result[key]) result[key] = [];
    result[key].push(value);
  }
  return result;
}
