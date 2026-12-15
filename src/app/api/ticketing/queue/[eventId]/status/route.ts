import { NextResponse, type NextRequest } from "next/server";
import { joinOrSyncVirtualQueue } from "@/actions/virtual-queue.actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Endpoint leve de polling controlado para Sala de Espera e Fila Virtual.
 * Atualiza posição, dispara sorteio/admissão em lotes quando aplicável e emite cookie HMAC
 * httpOnly assim que o comprador é admitido na bilheteria.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await context.params;
  if (!UUID_REGEX.test(eventId)) {
    return NextResponse.json({ ok: false, error: "Apresentação inválida." }, { status: 400 });
  }

  const payload = await joinOrSyncVirtualQueue(eventId, { setCookies: true });

  return NextResponse.json(
    { ok: true, ...payload },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
