"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { customerSchema } from "@/lib/validations/schemas";
import type { ActionResult } from "./auth.actions";

export async function upsertCustomerAction(
  input: unknown,
  customerId?: string
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requirePermission("customers:manage");
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do cliente inválidos.",
    };
  }

  const payload = {
    full_name: parsed.data.full_name,
    phone: parsed.data.phone || null,
    email: parsed.data.email || null,
    notes: parsed.data.notes || null,
  };

  const supabase = await createServerSupabaseClient();
  if (customerId) {
    const { error } = await supabase
      .from("customers")
      .update(payload)
      .eq("id", customerId)
      .eq("school_id", ctx.school.id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/clientes");
    revalidatePath(`/admin/clientes/${customerId}`);
    return { success: true, data: { id: customerId } };
  }

  const { data, error } = await supabase
    .from("customers")
    .insert({ ...payload, school_id: ctx.school.id })
    .select("id")
    .single();
  if (error) return { success: false, error: error.message };

  revalidatePath("/admin/clientes");
  return { success: true, data: { id: data.id } };
}
