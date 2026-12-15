import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { processTicketPaymentWebhook } from "@/lib/ticketing/ticket-webhook-processor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip") || "unknown";
}

/**
 * Webhook dedicado para confirmação de pagamentos online da Bilheteria.
 * Valida assinatura criptográfica em tempo constante, garante idempotência
 * e aciona compensação/estorno em caso de conflito pós-expiração.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider } = await context.params;
  const ip = extractClientIp(request);

  const rl = await checkRateLimit(`ticket_webhook:${provider}:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Limite de requisições excedido." },
      { status: 429 }
    );
  }

  let rawBody = "";
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Não foi possível ler o corpo da requisição." },
      { status: 400 }
    );
  }

  if (!rawBody || rawBody.length > 512_000) {
    return NextResponse.json(
      { ok: false, error: "Payload vazio ou acima do limite permitido." },
      { status: 400 }
    );
  }

  const outcome = await processTicketPaymentWebhook({
    providerParam: provider,
    rawBody,
    headers: request.headers,
  });

  return NextResponse.json(
    {
      ok: outcome.ok,
      status: outcome.status,
      event_id: outcome.eventId ?? null,
      sale_id: outcome.saleId ?? null,
      message: outcome.message,
    },
    { status: outcome.httpStatus }
  );
}
