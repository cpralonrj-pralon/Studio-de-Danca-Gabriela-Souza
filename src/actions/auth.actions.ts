"use server";

import { redirect } from "next/navigation";
import { createServerSupabaseClient, isSupabaseEnvConfigured } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from "@/lib/validations/schemas";

export interface ActionResult<T = undefined> {
  success: boolean;
  error?: string;
  data?: T;
}

export async function loginAction(formData: {
  email: string;
  password: string;
}): Promise<ActionResult<{ role?: string }>> {
  if (!isSupabaseEnvConfigured()) {
    return {
      success: false,
      error: "Supabase não configurado. Preencha NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no .env.local.",
    };
  }

  const parsed = loginSchema.safeParse(formData);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const rl = await checkRateLimit(`auth:login:${normalizedEmail}`, 10, 5 * 60 * 1000);
  if (!rl.allowed) {
    return {
      success: false,
      error: "Muitas tentativas de login. Aguarde alguns minutos antes de tentar novamente.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: authData, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password: parsed.data.password,
  });

  if (error || !authData.user) {
    return { success: false, error: "E-mail ou senha inválidos." };
  }

  const { data: profile } = await supabase
    .from("users")
    .select("role, is_active")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (!profile || !profile.is_active) {
    await supabase.auth.signOut();
    return {
      success: false,
      error: "Sua conta está desativada ou ainda não foi vinculada à escola. Contate a administração.",
    };
  }

  return { success: true, data: { role: profile.role } };
}

export async function logoutAction() {
  if (isSupabaseEnvConfigured()) {
    const supabase = await createServerSupabaseClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}

export async function forgotPasswordAction(formData: {
  email: string;
}): Promise<ActionResult> {
  if (!isSupabaseEnvConfigured()) {
    return { success: false, error: "Supabase não configurado no ambiente." };
  }

  const parsed = forgotPasswordSchema.safeParse(formData);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "E-mail inválido" };
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const rl = await checkRateLimit(`auth:forgot:${normalizedEmail}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    return {
      success: false,
      error: "Limite de solicitações atingido. Aguarde alguns minutos e tente novamente.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");

  const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
    redirectTo: `${appUrl}/auth/callback?next=/redefinir-senha`,
  });

  if (error) {
    return { success: false, error: "Não foi possível enviar o e-mail de recuperação." };
  }

  return { success: true };
}

export async function resetPasswordAction(formData: {
  password: string;
  confirmPassword: string;
}): Promise<ActionResult> {
  if (!isSupabaseEnvConfigured()) {
    return { success: false, error: "Supabase não configurado no ambiente." };
  }

  const parsed = resetPasswordSchema.safeParse(formData);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Senha inválida" };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    return {
      success: false,
      error: "Não foi possível atualizar a senha. Solicite um novo link de recuperação.",
    };
  }

  return { success: true };
}
