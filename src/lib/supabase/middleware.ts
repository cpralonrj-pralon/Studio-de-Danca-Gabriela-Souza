import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getDefaultHomeRoute } from "@/lib/auth/permissions";
import { sanitizeRedirectPath } from "@/lib/auth/safe-redirect";
import type { UserRole } from "@/types/domain";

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

  // Website institucional público e Server Actions de autenticação (POST em /login, /esqueci-senha, etc.)
  // não devem pagar ida extra ao Supabase no middleware nem sofrer redirect 307 em POST
  if (
    isPublicWebsite ||
    pathname.startsWith("/auth/callback") ||
    (isPublic && request.method !== "GET")
  ) {
    return supabaseResponse;
  }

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

  if (!user && !isPublic) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    if (pathname !== "/") {
      loginUrl.searchParams.set("redirect", sanitizeRedirectPath(pathname, "/admin/dashboard"));
    }
    return NextResponse.redirect(loginUrl);
  }

  // Somente em GET /login com usuário já autenticado consultamos o perfil para redirecionar à home certa.
  // Nas rotas /admin/* e /portal/*, os próprios Layouts já validam perfil/role com React.cache() sem duplicar queries.
  if (user && pathname === "/login" && request.method === "GET") {
    const { data: profile } = await supabase
      .from("users")
      .select("role, is_active")
      .eq("id", user.id)
      .maybeSingle();

    if (profile && profile.is_active) {
      const defaultHome = getDefaultHomeRoute(profile.role as UserRole | undefined);
      const targetUrl = request.nextUrl.clone();
      targetUrl.pathname = defaultHome;
      targetUrl.search = "";
      return NextResponse.redirect(targetUrl);
    }
  }

  return supabaseResponse;
}
