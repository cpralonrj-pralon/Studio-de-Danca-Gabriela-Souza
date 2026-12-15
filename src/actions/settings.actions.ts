"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createUserSchema, schoolSettingsSchema } from "@/lib/validations/schemas";
import type { UserRole } from "@/types/domain";
import type { ActionResult } from "./auth.actions";

export async function updateSchoolSettingsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requirePermission("settings:manage");
  const parsed = schoolSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados de configuração inválidos.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("schools")
    .update({
      name: parsed.data.name,
      system_name: parsed.data.system_name,
      document: parsed.data.document || null,
      phone: parsed.data.phone || null,
      email: parsed.data.email || null,
      receipt_footer: parsed.data.receipt_footer || null,
    })
    .eq("id", ctx.school.id);

  if (error) return { success: false, error: error.message };

  // Atualiza identidade visual e LGPD em school_settings quando a migration 0006 estiver aplicada
  if (
    parsed.data.primary_color ||
    parsed.data.accent_color ||
    parsed.data.lgpd_dpo_email !== undefined
  ) {
    await supabase.from("school_settings").upsert(
      {
        school_id: ctx.school.id,
        ...(parsed.data.primary_color ? { primary_color: parsed.data.primary_color } : {}),
        ...(parsed.data.accent_color ? { accent_color: parsed.data.accent_color } : {}),
        ...(parsed.data.lgpd_dpo_email !== undefined
          ? { lgpd_dpo_email: parsed.data.lgpd_dpo_email || null }
          : {}),
      },
      { onConflict: "school_id" }
    );
  }

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "SCHOOL_SETTINGS_UPDATED",
    entity_type: "schools",
    entity_id: ctx.school.id,
    new_data: {
      name: parsed.data.name,
      system_name: parsed.data.system_name,
      primary_color: parsed.data.primary_color ?? null,
    },
  });

  revalidatePath("/", "layout");
  revalidatePath("/admin/configuracoes");
  return { success: true };
}

export async function createStaffUserAction(input: unknown): Promise<ActionResult> {
  const ctx = await requirePermission("settings:manage");
  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do usuário inválidos.",
    };
  }

  let adminClient;
  try {
    adminClient = createAdminSupabaseClient();
  } catch {
    return {
      success: false,
      error:
        "Configure SUPABASE_SERVICE_ROLE_KEY no servidor (.env.local) para criar novos usuários pela interface.",
    };
  }

  const { data: createdAuth, error: authError } = await adminClient.auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: { full_name: parsed.data.full_name },
  });

  if (authError || !createdAuth.user) {
    return { success: false, error: authError?.message ?? "Erro ao criar conta de acesso." };
  }

  const { error: profileError } = await adminClient.from("users").insert({
    id: createdAuth.user.id,
    school_id: ctx.school.id,
    full_name: parsed.data.full_name,
    email: parsed.data.email,
    role: parsed.data.role,
    is_active: true,
  });

  if (profileError) {
    // Rollback da conta em auth.users para não deixar usuário órfão
    await adminClient.auth.admin.deleteUser(createdAuth.user.id).catch(() => {});
    return { success: false, error: profileError.message };
  }

  // Se o novo usuário tem perfil Responsável ou Professor, vincula automaticamente pelo e-mail
  if (parsed.data.role === "guardian") {
    await adminClient
      .from("guardians")
      .update({ user_id: createdAuth.user.id })
      .eq("school_id", ctx.school.id)
      .is("user_id", null)
      .ilike("email", parsed.data.email.trim());
  } else if (parsed.data.role === "teacher") {
    await adminClient
      .from("teachers")
      .update({ user_id: createdAuth.user.id })
      .eq("school_id", ctx.school.id)
      .is("user_id", null)
      .ilike("email", parsed.data.email.trim());
  }

  await adminClient.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "USER_CREATED",
    entity_type: "users",
    entity_id: createdAuth.user.id,
    new_data: { email: parsed.data.email, role: parsed.data.role },
  });

  revalidatePath("/admin/configuracoes");
  return { success: true };
}

export async function updateUserAccessAction(
  targetUserId: string,
  role: UserRole,
  isActive: boolean
): Promise<ActionResult> {
  const ctx = await requirePermission("settings:manage");
  if (targetUserId === ctx.user.id && (!isActive || role !== "admin")) {
    return {
      success: false,
      error: "Você não pode desativar ou remover o perfil Administrador da sua própria conta.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("users")
    .update({ role, is_active: isActive })
    .eq("id", targetUserId)
    .eq("school_id", ctx.school.id);

  if (error) return { success: false, error: error.message };

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "USER_ACCESS_UPDATED",
    entity_type: "users",
    entity_id: targetUserId,
    new_data: { role, is_active: isActive },
  });

  revalidatePath("/admin/configuracoes");
  return { success: true };
}

const resetUserPasswordSchema = z.object({
  target_user_id: z.string().uuid("Usuário inválido."),
  new_password: z
    .string()
    .min(8, "A nova senha deve ter pelo menos 8 caracteres.")
    .max(72, "A senha deve ter no máximo 72 caracteres."),
});

/**
 * Redefine diretamente a senha de um usuário da mesma escola (somente Administrador).
 * A nova senha nunca é gravada nos logs de auditoria.
 */
export async function resetUserPasswordAction(
  input: unknown
): Promise<ActionResult<{ email: string }>> {
  const ctx = await requirePermission("settings:manage");
  const parsed = resetUserPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados inválidos para redefinição de senha.",
    };
  }

  let adminClient;
  try {
    adminClient = createAdminSupabaseClient();
  } catch {
    return {
      success: false,
      error:
        "Configure SUPABASE_SERVICE_ROLE_KEY no servidor (.env.local) para redefinir senhas pelo painel.",
    };
  }

  const { data: targetUser, error: fetchErr } = await adminClient
    .from("users")
    .select("id, email, full_name, role")
    .eq("id", parsed.data.target_user_id)
    .eq("school_id", ctx.school.id)
    .maybeSingle();

  if (fetchErr || !targetUser) {
    return { success: false, error: "Usuário não encontrado nesta escola." };
  }

  const { error: updErr } = await adminClient.auth.admin.updateUserById(
    targetUser.id as string,
    { password: parsed.data.new_password }
  );

  if (updErr) {
    return { success: false, error: `Falha ao redefinir senha: ${updErr.message}` };
  }

  await adminClient.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "USER_PASSWORD_RESET",
    entity_type: "users",
    entity_id: targetUser.id as string,
    new_data: {
      email: targetUser.email,
      role: targetUser.role,
      self_reset: targetUser.id === ctx.user.id,
    },
  });

  revalidatePath("/admin/configuracoes");
  return { success: true, data: { email: String(targetUser.email) } };
}

/**
 * Envia e-mail oficial de recuperação de senha para um usuário da mesma escola.
 */
export async function sendUserPasswordResetEmailAction(
  targetUserId: string
): Promise<ActionResult<{ email: string }>> {
  const ctx = await requirePermission("settings:manage");
  const parsedId = z.string().uuid("Usuário inválido.").safeParse(targetUserId);
  if (!parsedId.success) {
    return { success: false, error: "Usuário inválido." };
  }

  const supabase = await createServerSupabaseClient();
  const { data: targetUser } = await supabase
    .from("users")
    .select("id, email, role")
    .eq("id", parsedId.data)
    .eq("school_id", ctx.school.id)
    .maybeSingle();

  if (!targetUser?.email) {
    return { success: false, error: "Usuário não encontrado nesta escola." };
  }

  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") || hdrs.get("host") || "localhost:3000";
  const proto = hdrs.get("x-forwarded-proto") || (host.includes("localhost") ? "http" : "https");
  const redirectTo = `${proto}://${host}/redefinir-senha`;

  const { error } = await supabase.auth.resetPasswordForEmail(String(targetUser.email), {
    redirectTo,
  });

  if (error) {
    return { success: false, error: `Falha ao enviar e-mail de redefinição: ${error.message}` };
  }

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "USER_PASSWORD_RESET_EMAIL_SENT",
    entity_type: "users",
    entity_id: targetUser.id as string,
    new_data: { email: targetUser.email, role: targetUser.role },
  });

  revalidatePath("/admin/configuracoes");
  return { success: true, data: { email: String(targetUser.email) } };
}
