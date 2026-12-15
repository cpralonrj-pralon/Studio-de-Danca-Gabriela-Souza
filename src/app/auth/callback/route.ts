import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createServerSupabaseClient, isSupabaseEnvConfigured } from "@/lib/supabase/server";
import { sanitizeRedirectPath } from "@/lib/auth/safe-redirect";

/**
 * Callback oficial PKCE / OTP do Supabase Auth.
 * Processa ?code=... (reset de senha, convites, magic link) e ?token_hash=...&type=...
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = sanitizeRedirectPath(searchParams.get("next"), "/admin/dashboard");

  if (!isSupabaseEnvConfigured()) {
    return NextResponse.redirect(`${origin}/login?error=configuracao_pendente`);
  }

  const supabase = await createServerSupabaseClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
    return NextResponse.redirect(`${origin}/login?error=link_invalido`);
  }

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
    return NextResponse.redirect(`${origin}/login?error=link_invalido`);
  }

  return NextResponse.redirect(`${origin}/login`);
}
