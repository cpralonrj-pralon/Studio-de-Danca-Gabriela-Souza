import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { sanitizeRedirectPath } from "@/lib/auth/safe-redirect";

const PUBLIC_PATHS = [
  "/login",
  "/esqueci-senha",
  "/redefinir-senha",
  "/auth/callback",
  "/api/webhooks/",
  "/site",
];

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const pathname = request.nextUrl.pathname;

  // Webhooks externos e rotas SEO/API com autenticação própria passam direto pelo middleware
  if (
    pathname.startsWith("/api/webhooks/") ||
    pathname.startsWith("/api/ticketing/events/") ||
    pathname.startsWith("/api/ticketing/queue/") ||
    pathname.startsWith("/api/cron/") ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname === "/api/website/upload"
  ) {
    return supabaseResponse;
  }

  const isPublicWebsite = pathname === "/" || pathname === "/site" || pathname.startsWith("/site/");
  const isPublic = isPublicWebsite || PUBLIC_PATHS.some((p) => pathname.startsWith(p));

  const hasSupabaseSessionCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-"));

  if (!hasSupabaseSessionCookie) {
    if (!isPublic && pathname !== "/login") {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      if (pathname !== "/") {
        loginUrl.searchParams.set("redirect", sanitizeRedirectPath(pathname, "/admin/dashboard"));
      }
      return NextResponse.redirect(loginUrl);
    }
    return supabaseResponse;
  }

  if (!url || !anonKey || url.includes("seu-projeto.supabase.co")) {
    if (!isPublic && pathname !== "/login") {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      return NextResponse.redirect(loginUrl);
    }
    return supabaseResponse;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options?: CookieOptions }>) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Permite /auth/callback executar livremente para trocar code PKCE por sessao
  if (pathname.startsWith("/auth/callback")) {
    return supabaseResponse;
  }

  if (!user && !isPublic) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    if (pathname !== "/") {
      loginUrl.searchParams.set("redirect", sanitizeRedirectPath(pathname, "/admin/dashboard"));
    }
    return NextResponse.redirect(loginUrl);
  }

  if (user) {
    const { data: profile } = await supabase
      .from("users")
      .select("role, is_active")
      .eq("id", user.id)
      .maybeSingle();

    const isActiveProfile = Boolean(profile && profile.is_active);
    const role = profile?.role as string | undefined;

    if (!isActiveProfile) {
      // Evita loop infinito /login <-> /admin/dashboard para usuario inativo ou sem perfil
      if (!isPublic) {
        const loginUrl = request.nextUrl.clone();
        loginUrl.pathname = "/login";
        loginUrl.searchParams.set("error", "conta_inativa");
        return NextResponse.redirect(loginUrl);
      }
      return supabaseResponse;
    }

    const defaultHome = role === "guardian" ? "/portal" : "/admin/dashboard";

    if (pathname === "/login") {
      const targetUrl = request.nextUrl.clone();
      targetUrl.pathname = defaultHome;
      targetUrl.search = "";
      return NextResponse.redirect(targetUrl);
    }

    // Isola portal vs admin
    if (role === "guardian" && pathname.startsWith("/admin")) {
      const portalUrl = request.nextUrl.clone();
      portalUrl.pathname = "/portal";
      portalUrl.search = "";
      return NextResponse.redirect(portalUrl);
    }
  }

  return supabaseResponse;
}
