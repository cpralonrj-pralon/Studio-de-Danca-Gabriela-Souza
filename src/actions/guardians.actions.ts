"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { normalizeCpf } from "@/lib/school/formatters";
import {
  guardianSchema,
  linkStudentGuardianSchema,
} from "@/lib/validations/school-schemas";
import type { ActionResult } from "./auth.actions";

export async function upsertGuardianAction(
  input: unknown,
  guardianId?: string
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requirePermission("guardians:manage");
  const parsed = guardianSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do responsável inválidos.",
    };
  }

  const payload = {
    full_name: parsed.data.full_name,
    cpf: normalizeCpf(parsed.data.cpf),
    phone: parsed.data.phone || null,
    whatsapp: parsed.data.whatsapp || null,
    email: parsed.data.email || null,
    address: parsed.data.address || null,
    notes: parsed.data.notes || null,
  };

  const supabase = await createServerSupabaseClient();

  if (guardianId) {
    const { error } = await supabase
      .from("guardians")
      .update(payload)
      .eq("id", guardianId)
      .eq("school_id", ctx.school.id);

    if (error) {
      if (error.message.includes("uq_guardians_school_cpf")) {
        return { success: false, error: "Já existe outro responsável com este CPF." };
      }
      return { success: false, error: error.message };
    }

    await supabase.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action: "GUARDIAN_UPDATED",
      entity_type: "guardians",
      entity_id: guardianId,
      new_data: { full_name: payload.full_name },
    });

    revalidatePath("/admin/responsaveis");
    revalidatePath("/admin/alunos");
    return { success: true, data: { id: guardianId } };
  }

  const { data, error } = await supabase
    .from("guardians")
    .insert({ ...payload, school_id: ctx.school.id })
    .select("id")
    .single();

  if (error || !data) {
    if (error?.message.includes("uq_guardians_school_cpf")) {
      return { success: false, error: "Já existe um responsável cadastrado com este CPF." };
    }
    return { success: false, error: error?.message ?? "Erro ao cadastrar responsável." };
  }

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "GUARDIAN_CREATED",
    entity_type: "guardians",
    entity_id: data.id,
    new_data: { full_name: payload.full_name },
  });

  revalidatePath("/admin/responsaveis");
  return { success: true, data: { id: data.id } };
}

export async function linkStudentGuardianAction(input: unknown): Promise<ActionResult> {
  const ctx = await requirePermission("guardians:manage");
  const parsed = linkStudentGuardianSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do vínculo inválidos.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("student_guardians").upsert(
    {
      school_id: ctx.school.id,
      student_id: parsed.data.student_id,
      guardian_id: parsed.data.guardian_id,
      relationship: parsed.data.relationship,
      is_legal_guardian: parsed.data.is_legal_guardian,
      is_financial_guardian: parsed.data.is_financial_guardian,
      is_primary_contact: parsed.data.is_primary_contact,
    },
    { onConflict: "student_id,guardian_id" }
  );

  if (error) return { success: false, error: error.message };

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "STUDENT_GUARDIAN_LINKED",
    entity_type: "student_guardians",
    entity_id: parsed.data.student_id,
    new_data: {
      guardian_id: parsed.data.guardian_id,
      relationship: parsed.data.relationship,
      is_legal_guardian: parsed.data.is_legal_guardian,
      is_financial_guardian: parsed.data.is_financial_guardian,
    },
  });

  revalidatePath(`/admin/alunos/${parsed.data.student_id}`);
  revalidatePath("/admin/alunos");
  revalidatePath("/admin/responsaveis");
  return { success: true };
}

export async function unlinkStudentGuardianAction(
  linkId: string,
  studentId: string
): Promise<ActionResult> {
  const ctx = await requirePermission("guardians:manage");
  const supabase = await createServerSupabaseClient();

  const { error } = await supabase
    .from("student_guardians")
    .delete()
    .eq("id", linkId)
    .eq("student_id", studentId)
    .eq("school_id", ctx.school.id);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/admin/alunos/${studentId}`);
  revalidatePath("/admin/alunos");
  revalidatePath("/admin/responsaveis");
  return { success: true };
}

const provisionPortalAccessSchema = z.object({
  guardian_id: z.string().uuid("Responsável inválido."),
  email: z.string().trim().email("Informe um e-mail válido para acesso ao Portal."),
  password: z
    .string()
    .optional()
    .transform((v) => (v ?? "").trim()),
});

/**
 * Cria ou vincula a conta de login do Portal do Responsável (role = 'guardian')
 * diretamente a partir da tela de Responsáveis, preenchendo `guardians.user_id`.
 */
export async function provisionGuardianPortalAccessAction(
  input: unknown
): Promise<ActionResult<{ mode: "linked_existing" | "created_new"; email: string }>> {
  const ctx = await requirePermission("guardians:manage");
  const parsed = provisionPortalAccessSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados inválidos para acesso ao Portal.",
    };
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  let adminClient;
  try {
    adminClient = createAdminSupabaseClient();
  } catch {
    return {
      success: false,
      error: "Configure SUPABASE_SERVICE_ROLE_KEY no servidor para criar acessos ao Portal.",
    };
  }

  const { data: guardian, error: gErr } = await adminClient
    .from("guardians")
    .select("id, full_name, email, user_id")
    .eq("id", parsed.data.guardian_id)
    .eq("school_id", ctx.school.id)
    .maybeSingle();

  if (gErr || !guardian) {
    return { success: false, error: "Responsável não encontrado nesta escola." };
  }

  if (guardian.user_id) {
    return { success: false, error: "Este responsável já possui acesso ativo ao Portal." };
  }

  // 1. Verifica se já existe usuário com este e-mail nesta escola
  const { data: existingUser } = await adminClient
    .from("users")
    .select("id, role, email")
    .eq("school_id", ctx.school.id)
    .ilike("email", normalizedEmail)
    .maybeSingle();

  if (existingUser?.id) {
    const { error: linkErr } = await adminClient
      .from("guardians")
      .update({ user_id: existingUser.id, email: normalizedEmail })
      .eq("id", guardian.id)
      .eq("school_id", ctx.school.id);

    if (linkErr) {
      return { success: false, error: linkErr.message };
    }

    await adminClient.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action: "GUARDIAN_PORTAL_LINKED",
      entity_type: "guardians",
      entity_id: guardian.id,
      new_data: { user_id: existingUser.id, email: normalizedEmail },
    });

    revalidatePath("/admin/responsaveis");
    revalidatePath("/portal");
    return { success: true, data: { mode: "linked_existing", email: normalizedEmail } };
  }

  // 2. Cria nova conta no Supabase Auth + public.users (role = 'guardian') e vincula `guardians.user_id`
  if (parsed.data.password.length < 8) {
    return {
      success: false,
      error:
        "Nenhum login existente encontrado para este e-mail. Defina uma senha inicial com pelo menos 8 caracteres.",
    };
  }

  const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
    email: normalizedEmail,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: { full_name: guardian.full_name },
  });

  if (authErr || !createdAuth.user) {
    return {
      success: false,
      error: authErr?.message ?? "Não foi possível criar a conta no Supabase Auth.",
    };
  }

  const { error: profileErr } = await adminClient.from("users").insert({
    id: createdAuth.user.id,
    school_id: ctx.school.id,
    full_name: guardian.full_name,
    email: normalizedEmail,
    role: "guardian",
    is_active: true,
  });

  if (profileErr) {
    await adminClient.auth.admin.deleteUser(createdAuth.user.id).catch(() => {});
    return { success: false, error: profileErr.message };
  }

  const { error: bindErr } = await adminClient
    .from("guardians")
    .update({ user_id: createdAuth.user.id, email: normalizedEmail })
    .eq("id", guardian.id)
    .eq("school_id", ctx.school.id);

  if (bindErr) {
    return { success: false, error: bindErr.message };
  }

  await adminClient.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "GUARDIAN_PORTAL_PROVISIONED",
    entity_type: "guardians",
    entity_id: guardian.id,
    new_data: { user_id: createdAuth.user.id, email: normalizedEmail },
  });

  revalidatePath("/admin/responsaveis");
  revalidatePath("/admin/configuracoes");
  revalidatePath("/portal");
  return { success: true, data: { mode: "created_new", email: normalizedEmail } };
}
