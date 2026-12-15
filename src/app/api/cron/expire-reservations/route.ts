import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorizedCronRequest(request: NextRequest): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return false;

  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(configuredSecret, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Endpoint backend para expiração periódica confiável das reservas de 20 minutos
 * (invocável por Vercel Cron, Supabase pg_cron/Edge Function ou agendador interno).
 * Não depende de timers do navegador.
 */
async function handleExpire(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "Não autorizado para executar manutenção de reservas." },
      { status: 401 }
    );
  }

  const admin = createAdminSupabaseClient();
  const [resExpire, queueExpire] = await Promise.all([
    admin.rpc("expire_ticket_reservations", { p_event_id: null }),
    admin.rpc("expire_queue_admissions", { p_event_id: null }),
  ]);

  if (resExpire.error) {
    return NextResponse.json(
      { ok: false, error: resExpire.error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    expired_reservations: Number(resExpire.data ?? 0),
    expired_queue_admissions: queueExpire.error ? 0 : Number(queueExpire.data ?? 0),
    executed_at: new Date().toISOString(),
  });
}

export async function GET(request: NextRequest) {
  return handleExpire(request);
}

export async function POST(request: NextRequest) {
  return handleExpire(request);
}
