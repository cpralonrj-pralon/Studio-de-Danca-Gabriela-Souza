"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  DEFAULT_DANCE_MODALITIES,
  normalizeCpf,
  slugifyModality,
} from "@/lib/school/formatters";
import {
  modalitySchema,
  schoolClassSchema,
  teacherSchema,
} from "@/lib/validations/school-schemas";
import type { ActionResult } from "./auth.actions";

export async function upsertModalityAction(
  input: unknown,
  modalityId?: string
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requirePermission("classes:manage");
  const parsed = modalitySchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados da modalidade inválidos.",
    };
  }

  const slug = slugifyModality(parsed.data.name) || `mod-${Date.now()}`;
  const payload = {
    name: parsed.data.name,
    slug,
    description: parsed.data.description || null,
    age_range: parsed.data.age_range || null,
    default_enrollment_fee_cents: parsed.data.default_enrollment_fee_cents,
    default_monthly_fee_cents: parsed.data.default_monthly_fee_cents,
    color: parsed.data.color,
    is_active: parsed.data.is_active,
    display_order: parsed.data.display_order,
  };

  const supabase = await createServerSupabaseClient();
  if (modalityId) {
    const { error } = await supabase
      .from("modalities")
      .update(payload)
      .eq("id", modalityId)
      .eq("school_id", ctx.school.id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/turmas");
    revalidatePath("/admin/matriculas");
    return { success: true, data: { id: modalityId } };
  }

  const { data, error } = await supabase
    .from("modalities")
    .insert({ ...payload, school_id: ctx.school.id })
    .select("id")
    .single();
  if (error || !data) return { success: false, error: error?.message ?? "Erro ao criar modalidade." };

  revalidatePath("/admin/turmas");
  revalidatePath("/admin/matriculas");
  return { success: true, data: { id: data.id } };
}

export async function seedDefaultModalitiesAction(): Promise<ActionResult<{ inserted: number }>> {
  const ctx = await requirePermission("classes:manage");
  const supabase = await createServerSupabaseClient();

  const rows = DEFAULT_DANCE_MODALITIES.map((m) => ({
    school_id: ctx.school.id,
    name: m.name,
    slug: slugifyModality(m.name),
    age_range: m.age_range,
    default_enrollment_fee_cents: m.default_enrollment_fee_cents,
    default_monthly_fee_cents: m.default_monthly_fee_cents,
    color: m.color,
    is_active: true,
    display_order: m.display_order,
  }));

  const { data, error } = await supabase
    .from("modalities")
    .upsert(rows, { onConflict: "school_id,slug", ignoreDuplicates: true })
    .select("id");

  if (error) return { success: false, error: error.message };

  revalidatePath("/admin/turmas");
  revalidatePath("/admin/matriculas");
  return { success: true, data: { inserted: data?.length ?? 0 } };
}

export async function upsertTeacherAction(
  input: unknown,
  teacherId?: string
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requirePermission("classes:manage");
  const parsed = teacherSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do professor inválidos.",
    };
  }

  const payload = {
    full_name: parsed.data.full_name,
    cpf: normalizeCpf(parsed.data.cpf),
    phone: parsed.data.phone || null,
    email: parsed.data.email || null,
    specialties: parsed.data.specialties,
    bio: parsed.data.bio || null,
    is_active: parsed.data.is_active,
    user_id: parsed.data.user_id || null,
  };

  const supabase = await createServerSupabaseClient();
  if (teacherId) {
    const { error } = await supabase
      .from("teachers")
      .update(payload)
      .eq("id", teacherId)
      .eq("school_id", ctx.school.id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/professores");
    revalidatePath("/admin/turmas");
    return { success: true, data: { id: teacherId } };
  }

  const { data, error } = await supabase
    .from("teachers")
    .insert({ ...payload, school_id: ctx.school.id })
    .select("id")
    .single();
  if (error || !data) return { success: false, error: error?.message ?? "Erro ao cadastrar professor." };

  revalidatePath("/admin/professores");
  revalidatePath("/admin/turmas");
  return { success: true, data: { id: data.id } };
}

export async function upsertClassAction(
  input: unknown,
  classId?: string
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requirePermission("classes:manage");
  const parsed = schoolClassSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados da turma inválidos.",
    };
  }

  const { schedules, ...classFields } = parsed.data;
  const payload = {
    modality_id: classFields.modality_id,
    teacher_id: classFields.teacher_id || null,
    name: classFields.name,
    age_range: classFields.age_range || null,
    room: classFields.room || null,
    capacity: classFields.capacity,
    status: classFields.status,
    notes: classFields.notes || null,
  };

  const supabase = await createServerSupabaseClient();
  let targetId = classId;

  if (targetId) {
    // Verifica se nova capacidade nao fica abaixo dos alunos atualmente ativos
    const { count: activeCount } = await supabase
      .from("class_students")
      .select("id", { count: "exact", head: true })
      .eq("class_id", targetId)
      .eq("status", "active");

    if ((activeCount ?? 0) > payload.capacity) {
      return {
        success: false,
        error: `Esta turma já possui ${activeCount} aluno(s) ativo(s). A capacidade não pode ser menor que esse número.`,
      };
    }

    const { error } = await supabase
      .from("classes")
      .update(payload)
      .eq("id", targetId)
      .eq("school_id", ctx.school.id);
    if (error) return { success: false, error: error.message };
  } else {
    const { data, error } = await supabase
      .from("classes")
      .insert({ ...payload, school_id: ctx.school.id })
      .select("id")
      .single();
    if (error || !data) return { success: false, error: error?.message ?? "Erro ao criar turma." };
    targetId = data.id;
  }

  // Sincroniza grade horaria da turma
  await supabase.from("class_schedules").delete().eq("class_id", targetId).eq("school_id", ctx.school.id);
  if (schedules.length > 0) {
    const scheduleRows = schedules.map((s) => ({
      school_id: ctx.school.id,
      class_id: targetId!,
      day_of_week: s.day_of_week,
      start_time: s.start_time,
      end_time: s.end_time,
    }));
    const { error: schedErr } = await supabase.from("class_schedules").insert(scheduleRows);
    if (schedErr) return { success: false, error: schedErr.message };
  }

  revalidatePath("/admin/turmas");
  revalidatePath("/admin/matriculas");
  revalidatePath("/admin/frequencia");
  revalidatePath("/admin/dashboard");
  return { success: true, data: { id: targetId! } };
}
