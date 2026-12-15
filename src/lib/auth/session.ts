import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerSupabaseClient, isSupabaseEnvConfigured } from "@/lib/supabase/server";
import { getDefaultHomeRoute, hasPermission, type Permission } from "@/lib/auth/permissions";
import type { School, SchoolSettings, UserProfile } from "@/types/domain";

export interface AuthenticatedContext {
  user: UserProfile;
  school: School;
  settings: SchoolSettings;
}

type SessionResolution =
  | { status: "unauthenticated" }
  | { status: "inactive" }
  | { status: "authenticated"; context: AuthenticatedContext };

export function buildDefaultSchoolSettings(schoolId: string): SchoolSettings {
  return {
    school_id: schoolId,
    logo_url: "/images/school-logo.jpg",
    primary_color: "#1D4ED8",
    secondary_color: "#EFF6FF",
    accent_color: "#3B82F6",
    timezone: "America/Sao_Paulo",
    website_enabled: true,
    portal_enabled: true,
    ticketing_enabled: true,
    lgpd_dpo_email: null,
    lgpd_policy_version: "1.0",
  };
}

/**
 * Memoiza a resolução da sessão por requisição HTTP usando React.cache().
 * Evita múltiplas chamadas repetidas a supabase.auth.getUser() e às tabelas users/schools/school_settings
 * entre Layout, Page e subcomponentes na mesma navegação.
 */
const resolveSessionForRequest = cache(async (): Promise<SessionResolution> => {
  if (!isSupabaseEnvConfigured()) {
    return { status: "unauthenticated" };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    return { status: "unauthenticated" };
  }

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("*")
    .eq("id", authUser.id)
    .single();

  if (profileError || !profile || !profile.is_active) {
    return { status: "inactive" };
  }

  const [{ data: school, error: schoolError }, { data: settingsRow }] = await Promise.all([
    supabase.from("schools").select("*").eq("id", profile.school_id).single(),
    supabase
      .from("school_settings")
      .select("*")
      .eq("school_id", profile.school_id)
      .maybeSingle(),
  ]);

  if (schoolError || !school) {
    return { status: "inactive" };
  }

  const settings: SchoolSettings = settingsRow
    ? ({
        ...buildDefaultSchoolSettings(school.id),
        ...(settingsRow as Partial<SchoolSettings>),
      } as SchoolSettings)
    : buildDefaultSchoolSettings(school.id);

  return {
    status: "authenticated",
    context: {
      user: profile as UserProfile,
      school: school as School,
      settings,
    },
  };
});

export async function getAuthenticatedContext(): Promise<AuthenticatedContext | null> {
  const res = await resolveSessionForRequest();
  return res.status === "authenticated" ? res.context : null;
}

export async function requireAuthenticatedContext(): Promise<AuthenticatedContext> {
  const res = await resolveSessionForRequest();
  if (res.status === "unauthenticated") {
    redirect("/login");
  }
  if (res.status === "inactive") {
    // Evita loop infinito quando há sessão no Supabase Auth mas perfil está inativo/ausente
    redirect("/login?error=conta_inativa");
  }
  return res.context;
}

export async function requirePermission(permission: Permission): Promise<AuthenticatedContext> {
  const ctx = await requireAuthenticatedContext();
  if (!hasPermission(ctx.user.role, permission)) {
    const home = getDefaultHomeRoute(ctx.user.role);
    redirect(`${home}?error=acesso_negado`);
  }
  return ctx;
}
