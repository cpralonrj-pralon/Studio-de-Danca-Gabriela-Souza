"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { saveAttendanceBatchSchema } from "@/lib/validations/school-schemas";
import type { ActionResult } from "./auth.actions";

/**
 * Registra ou atualiza a chamada de uma turma em uma data específica.
 * Professores só conseguem salvar turmas vinculadas (validado também em RLS).
 * Regra de negócio: faltas nunca alteram cobranças automaticamente.
 */
export async function saveClassAttendanceAction(
  input: unknown
): Promise<ActionResult<{ savedCount: number }>> {
  const ctx = await requirePermission("attendance:manage");
  const parsed = saveAttendanceBatchSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados de frequência inválidos.",
    };
  }

  const supabase = await createServerSupabaseClient();

  const rows = parsed.data.records.map((rec) => ({
    school_id: ctx.school.id,
    class_id: parsed.data.class_id,
    student_id: rec.student_id,
    attendance_date: parsed.data.attendance_date,
    status: rec.status,
    notes: rec.notes || null,
    recorded_by: ctx.user.id,
  }));

  const { error } = await supabase
    .from("attendance_records")
    .upsert(rows, { onConflict: "class_id,student_id,attendance_date" });

  if (error) {
    return { success: false, error: error.message };
  }

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "ATTENDANCE_RECORDED",
    entity_type: "attendance_records",
    entity_id: parsed.data.class_id,
    new_data: {
      attendance_date: parsed.data.attendance_date,
      count: rows.length,
    },
  });

  revalidatePath("/admin/frequencia");
  revalidatePath("/admin/dashboard");
  return { success: true, data: { savedCount: rows.length } };
}
