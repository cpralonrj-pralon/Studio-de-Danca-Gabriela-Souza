import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Endpoint leve de reconciliação periódica do mapa de assentos.
 * Retorna EXCLUSIVAMENTE o estado anônimo de disponibilidade por assento (ZERO PII),
 * complementando o canal Supabase Realtime.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await context.params;
  if (!UUID_REGEX.test(eventId)) {
    return NextResponse.json({ ok: false, error: "Apresentação inválida." }, { status: 400 });
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  const rl = await checkRateLimit(`seat_reconcile:${eventId}:${ip}`, 90, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Muitas consultas simultâneas. Aguarde alguns segundos." },
      { status: 429 }
    );
  }

  // Identifica usuário logado (se houver) apenas para sinalizar `reserved_by_me`
  let currentUserId: string | null = null;
  try {
    const supabase = await createServerSupabaseClient();
    const { data } = await supabase.auth.getUser();
    currentUserId = data.user?.id ?? null;
  } catch {
    currentUserId = null;
  }

  const admin = createAdminSupabaseClient();

  // Expira reservas vencidas no banco antes de devolver o snapshot reconciliado
  try {
    await admin.rpc("expire_ticket_reservations", { p_event_id: eventId });
  } catch {
    // Tolera ambiente antes da aplicação da migration 0016
  }

  const { data: ev } = await admin
    .from("events")
    .select("id, status")
    .eq("id", eventId)
    .in("status", ["preparing", "open", "closed"])
    .maybeSingle();

  if (!ev) {
    return NextResponse.json({ ok: false, error: "Apresentação não disponível." }, { status: 404 });
  }

  const extRes = await admin
    .from("event_seats")
    .select("id, status, hold_kind, reserved_until, reserved_by_user_id, price_cents")
    .eq("event_id", eventId);

  let rows: Array<{
    id: string;
    status: string;
    hold_kind?: string | null;
    reserved_until?: string | null;
    reserved_by_user_id?: string | null;
    price_cents: number;
  }> = [];

  if (extRes.error) {
    const baseRes = await admin
      .from("event_seats")
      .select("id, status, reserved_until, price_cents")
      .eq("event_id", eventId);
    rows = baseRes.data ?? [];
  } else {
    rows = extRes.data ?? [];
  }

  return NextResponse.json(
    {
      ok: true,
      event_id: eventId,
      server_now: new Date().toISOString(),
      seats: rows.map((r) => ({
        event_seat_id: r.id,
        status: r.status,
        hold_kind: r.hold_kind ?? null,
        reserved_until: r.reserved_until ?? null,
        reserved_by_me: Boolean(currentUserId && r.reserved_by_user_id === currentUserId),
        price_cents: r.price_cents,
      })),
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
