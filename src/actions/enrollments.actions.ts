"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  changeEnrollmentStatusSchema,
  createEnrollmentSchema,
  transferEnrollmentClassSchema,
  updateEnrollmentFinancialSchema,
} from "@/lib/validations/school-schemas";
import type { ActionResult } from "./auth.actions";

export async function createEnrollmentAction(
  input: unknown
): Promise<ActionResult<{ enrollment_id: string; enrollment_number: string }>> {
  await requirePermission("enrollments:manage");
  const parsed = createEnrollmentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados da matrícula inválidos.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("create_school_enrollment", {
    p_student_id: parsed.data.student_id,
    p_financial_guardian_id: parsed.data.financial_guardian_id,
    p_modality_id: parsed.data.modality_id,
    p_class_id: parsed.data.class_id || null,
    p_start_date: parsed.data.start_date,
    p_enrollment_fee_cents: parsed.data.enrollment_fee_cents,
    p_monthly_fee_cents: parsed.data.monthly_fee_cents,
    p_discount_cents: parsed.data.discount_cents,
    p_discount_percent: parsed.data.discount_percent,
    p_scholarship_percent: parsed.data.scholarship_percent,
    p_due_day: parsed.data.due_day,
    p_notes: parsed.data.notes || null,
  });

  if (error) {
    const msg = error.message || "";
    if (msg.includes("CLASS_FULL")) {
      return {
        success: false,
        error: "A turma selecionada atingiu a capacidade máxima de alunos.",
      };
    }
    if (msg.includes("CLASS_CLOSED")) {
      return {
        success: false,
        error: "A turma selecionada está pausada ou arquivada e não aceita novas matrículas.",
      };
    }
    return { success: false, error: msg };
  }

  revalidatePath("/admin/matriculas");
  revalidatePath("/admin/alunos");
  revalidatePath(`/admin/alunos/${parsed.data.student_id}`);
  revalidatePath("/admin/turmas");
  revalidatePath("/admin/frequencia");
  revalidatePath("/admin/dashboard");

  return {
    success: true,
    data: data as { enrollment_id: string; enrollment_number: string },
  };
}

/**
 * Atualiza valores futuros da matrícula sem modificar cobranças antigas,
 * registrando o histórico contratual em enrollment_history.
 */
export async function updateEnrollmentFinancialAction(input: unknown): Promise<ActionResult> {
  const ctx = await requirePermission("enrollments:manage");
  const parsed = updateEnrollmentFinancialSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados financeiros inválidos.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: current } = await supabase
    .from("enrollments")
    .select("*")
    .eq("id", parsed.data.enrollment_id)
    .eq("school_id", ctx.school.id)
    .single();

  if (!current) return { success: false, error: "Matrícula não encontrada." };

  const newValues = {
    monthly_fee_cents: parsed.data.monthly_fee_cents,
    discount_cents: parsed.data.discount_cents,
    discount_percent: parsed.data.discount_percent,
    scholarship_percent: parsed.data.scholarship_percent,
    due_day: parsed.data.due_day,
  };

  const { error } = await supabase
    .from("enrollments")
    .update(newValues)
    .eq("id", current.id)
    .eq("school_id", ctx.school.id);

  if (error) return { success: false, error: error.message };

  await supabase.from("enrollment_history").insert({
    school_id: ctx.school.id,
    enrollment_id: current.id,
    action: "financial_updated",
    actor_id: ctx.user.id,
    previous_data: {
      monthly_fee_cents: current.monthly_fee_cents,
      discount_cents: current.discount_cents,
      discount_percent: current.discount_percent,
      scholarship_percent: current.scholarship_percent,
      due_day: current.due_day,
    },
    new_data: newValues,
    reason: parsed.data.reason,
  });

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "ENROLLMENT_FINANCIAL_UPDATED",
    entity_type: "enrollments",
    entity_id: current.id,
    new_data: { ...newValues, reason: parsed.data.reason },
  });

  revalidatePath("/admin/matriculas");
  revalidatePath(`/admin/alunos/${current.student_id}`);
  return { success: true };
}

export async function transferEnrollmentClassAction(input: unknown): Promise<ActionResult> {
  const ctx = await requirePermission("enrollments:manage");
  const parsed = transferEnrollmentClassSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados da transferência inválidos.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: current } = await supabase
    .from("enrollments")
    .select("*")
    .eq("id", parsed.data.enrollment_id)
    .eq("school_id", ctx.school.id)
    .single();

  if (!current) return { success: false, error: "Matrícula não encontrada." };
  if (current.class_id === parsed.data.new_class_id) {
    return { success: false, error: "O aluno já está vinculado a esta turma." };
  }

  const { data: targetClass } = await supabase
    .from("classes")
    .select("id, modality_id, name")
    .eq("id", parsed.data.new_class_id)
    .eq("school_id", ctx.school.id)
    .single();

  if (!targetClass) return { success: false, error: "Turma de destino não encontrada." };

  const today = new Date().toISOString().slice(0, 10);

  // Insere na nova turma primeiro (dispara trigger de capacidade antes de remover da antiga)
  const { error: insertClassErr } = await supabase.from("class_students").insert({
    school_id: ctx.school.id,
    class_id: targetClass.id,
    student_id: current.student_id,
    enrollment_id: current.id,
    status: "active",
    joined_at: today,
  });

  if (insertClassErr) {
    if (insertClassErr.message.includes("CLASS_FULL")) {
      return { success: false, error: "A turma de destino já atingiu a capacidade máxima." };
    }
    if (insertClassErr.message.includes("uq_class_students_active")) {
      return { success: false, error: "O aluno já está ativo na turma de destino." };
    }
    return { success: false, error: insertClassErr.message };
  }

  if (current.class_id) {
    await supabase
      .from("class_students")
      .update({ status: "transferred", left_at: today })
      .eq("school_id", ctx.school.id)
      .eq("class_id", current.class_id)
      .eq("student_id", current.student_id)
      .eq("status", "active");
  }

  await supabase
    .from("enrollments")
    .update({ class_id: targetClass.id, modality_id: targetClass.modality_id })
    .eq("id", current.id)
    .eq("school_id", ctx.school.id);

  await supabase.from("enrollment_history").insert({
    school_id: ctx.school.id,
    enrollment_id: current.id,
    action: "class_transferred",
    actor_id: ctx.user.id,
    previous_data: { class_id: current.class_id, modality_id: current.modality_id },
    new_data: { class_id: targetClass.id, modality_id: targetClass.modality_id, class_name: targetClass.name },
    reason: parsed.data.reason,
  });

  revalidatePath("/admin/matriculas");
  revalidatePath("/admin/turmas");
  revalidatePath("/admin/frequencia");
  revalidatePath(`/admin/alunos/${current.student_id}`);
  return { success: true };
}

export async function changeEnrollmentStatusAction(input: unknown): Promise<ActionResult> {
  const ctx = await requirePermission("enrollments:manage");
  const parsed = changeEnrollmentStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Informe a ação e o motivo.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: current } = await supabase
    .from("enrollments")
    .select("*")
    .eq("id", parsed.data.enrollment_id)
    .eq("school_id", ctx.school.id)
    .single();

  if (!current) return { success: false, error: "Matrícula não encontrada." };

  const statusByAction = {
    renewed: "active",
    reactivated: "active",
    suspended: "suspended",
    paused: "paused",
    cancelled: "cancelled",
  } as const;

  const nextStatus = statusByAction[parsed.data.action];
  const today = new Date().toISOString().slice(0, 10);

  const { error } = await supabase
    .from("enrollments")
    .update({
      status: nextStatus,
      end_date: nextStatus === "cancelled" ? today : null,
    })
    .eq("id", current.id)
    .eq("school_id", ctx.school.id);

  if (error) return { success: false, error: error.message };

  // Sincroniza vaga na turma
  if (current.class_id) {
    if (nextStatus === "cancelled" || nextStatus === "paused" || nextStatus === "suspended") {
      await supabase
        .from("class_students")
        .update({ status: "removed", left_at: today })
        .eq("school_id", ctx.school.id)
        .eq("enrollment_id", current.id)
        .eq("status", "active");
    } else if (nextStatus === "active") {
      await supabase
        .from("class_students")
        .insert({
          school_id: ctx.school.id,
          class_id: current.class_id,
          student_id: current.student_id,
          enrollment_id: current.id,
          status: "active",
          joined_at: today,
        })
        .select("id");
    }
  }

  await supabase.from("enrollment_history").insert({
    school_id: ctx.school.id,
    enrollment_id: current.id,
    action: parsed.data.action,
    actor_id: ctx.user.id,
    previous_data: { status: current.status },
    new_data: { status: nextStatus },
    reason: parsed.data.reason,
  });

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: `ENROLLMENT_${parsed.data.action.toUpperCase()}`,
    entity_type: "enrollments",
    entity_id: current.id,
    old_data: { status: current.status },
    new_data: { status: nextStatus, reason: parsed.data.reason },
  });

  revalidatePath("/admin/matriculas");
  revalidatePath("/admin/turmas");
  revalidatePath("/admin/alunos");
  revalidatePath(`/admin/alunos/${current.student_id}`);
  revalidatePath("/admin/dashboard");
  return { success: true };
}
