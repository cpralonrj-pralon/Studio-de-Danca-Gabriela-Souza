import "server-only";

import { redirect } from "next/navigation";
import { getAuthenticatedContext, type AuthenticatedContext } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  resolveEffectiveCmsPermissions,
  type CmsPermission,
  type UserPermissionOverride,
} from "./permissions";

export interface CmsAuthenticatedContext extends AuthenticatedContext {
  cmsPermissions: Set<CmsPermission>;
  cmsPermissionsList: CmsPermission[];
  can: (permission: CmsPermission) => boolean;
}

export async function getServerCmsContext(): Promise<CmsAuthenticatedContext | null> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) return null;

  let overrides: UserPermissionOverride[] = [];
  if (ctx.user.role !== "admin") {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("user_permissions")
      .select("permission_code, granted")
      .eq("school_id", ctx.school.id)
      .eq("user_id", ctx.user.id);

    if (!error && data) {
      overrides = data as UserPermissionOverride[];
    }
  }

  const cmsPermissions = resolveEffectiveCmsPermissions(ctx.user.role, overrides);
  return {
    ...ctx,
    cmsPermissions,
    cmsPermissionsList: Array.from(cmsPermissions),
    can: (perm: CmsPermission) => cmsPermissions.has(perm),
  };
}

export async function requireCmsPermission(
  permission: CmsPermission
): Promise<CmsAuthenticatedContext> {
  const cmsCtx = await getServerCmsContext();
  if (!cmsCtx) {
    redirect("/login");
  }
  if (!cmsCtx.can(permission)) {
    redirect("/admin/dashboard?error=acesso_negado");
  }
  return cmsCtx;
}

export async function assertCmsActionPermission(
  permission: CmsPermission
): Promise<CmsAuthenticatedContext> {
  const cmsCtx = await getServerCmsContext();
  if (!cmsCtx) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }
  if (!cmsCtx.can(permission)) {
    throw new Error(`Permissão insuficiente (${permission}) para executar esta ação.`);
  }
  return cmsCtx;
}
