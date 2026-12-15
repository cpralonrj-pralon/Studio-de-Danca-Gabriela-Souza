import { redirect } from "next/navigation";
import { createServerSupabaseClient, isSupabaseEnvConfigured } from "@/lib/supabase/server";
import { getDefaultHomeRoute, hasPermission, type Permission } from "@/lib/auth/permissions";
import type { School, SchoolSettings, UserProfile } from "@/types/domain";

export interface AuthenticatedContext {
  user: UserProfile;
  school: School;
  settings: SchoolSettings;
}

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

export async function getAuthenticatedContext(): Promise<AuthenticatedContext | null> {
  if (!isSupabaseEnvConfigured()) {
    return null;
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("*")
    .eq("id", authUser.id)
    .single();

  if (profileError || !profile || !profile.is_active) {
    return null;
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
    return null;
  }

  const settings: SchoolSettings = settingsRow
    ? ({
        ...buildDefaultSchoolSettings(school.id),
        ...(settingsRow as Partial<SchoolSettings>),
      } as SchoolSettings)
    : buildDefaultSchoolSettings(school.id);

  return {
    user: profile as UserProfile,
    school: school as School,
    settings,
  };
}

export async function requireAuthenticatedContext(): Promise<AuthenticatedContext> {
  if (!isSupabaseEnvConfigured()) {
    redirect("/login");
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    redirect("/login");
  }

  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    // Evita loop infinito quando ha sessao no Supabase Auth mas perfil esta inativo/ausente
    redirect("/login?error=conta_inativa");
  }
  return ctx;
}

export async function requirePermission(permission: Permission): Promise<AuthenticatedContext> {
  const ctx = await requireAuthenticatedContext();
  if (!hasPermission(ctx.user.role, permission)) {
    const home = getDefaultHomeRoute(ctx.user.role);
    redirect(`${home}?error=acesso_negado`);
  }
  return ctx;
}
