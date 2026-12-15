"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { eventSchema } from "@/lib/validations/schemas";
import type { ActionResult } from "./auth.actions";

export async function createEventAction(
  input: unknown
): Promise<ActionResult<{ id: string; syncedSeats: number }>> {
  const ctx = await requirePermission("events:manage");
  const parsed = eventSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do espetáculo inválidos",
    };
  }

  const supabase = await createServerSupabaseClient();
  const payload = {
    ...parsed.data,
    school_id: ctx.school.id,
    sales_open_at: parsed.data.sales_open_at || null,
    sales_close_at: parsed.data.sales_close_at || null,
  };

  const { data, error } = await supabase.from("events").insert(payload).select("id").single();
  if (error) {
    return { success: false, error: error.message };
  }

  const { data: syncedCount } = await supabase.rpc("sync_event_seats", {
    p_event_id: data.id,
  });

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "EVENT_CREATED",
    entity_type: "events",
    entity_id: data.id,
    new_data: { name: parsed.data.name, status: parsed.data.status },
  });

  revalidatePath("/admin/espetaculos");
  revalidatePath("/admin/dashboard");
  revalidatePath("/admin/bilheteria");
  revalidatePath("/admin/mapa-assentos");

  return {
    success: true,
    data: { id: data.id, syncedSeats: Number(syncedCount ?? 0) },
  };
}

export async function updateEventAction(
  eventId: string,
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requirePermission("events:manage");
  const parsed = eventSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do espetáculo inválidos",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("events")
    .update({
      ...parsed.data,
      sales_open_at: parsed.data.sales_open_at || null,
      sales_close_at: parsed.data.sales_close_at || null,
    })
    .eq("id", eventId)
    .eq("school_id", ctx.school.id);

  if (error) {
    return { success: false, error: error.message };
  }

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "EVENT_UPDATED",
    entity_type: "events",
    entity_id: eventId,
    new_data: { name: parsed.data.name, status: parsed.data.status },
  });

  revalidatePath("/admin/espetaculos");
  revalidatePath(`/admin/espetaculos/${eventId}`);
  revalidatePath("/admin/dashboard");
  revalidatePath("/admin/bilheteria");
  revalidatePath("/admin/mapa-assentos");

  return { success: true, data: { id: eventId } };
}

export async function syncEventSeatsAction(
  eventId: string
): Promise<ActionResult<{ inserted: number }>> {
  await requirePermission("events:manage");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("sync_event_seats", {
    p_event_id: eventId,
  });

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath(`/admin/espetaculos/${eventId}`);
  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/bilheteria");
  revalidatePath("/admin/dashboard");
  return { success: true, data: { inserted: Number(data ?? 0) } };
}

export async function updateEventSectorPriceAction(
  eventId: string,
  sectorId: string,
  priceCents: number
): Promise<ActionResult> {
  const ctx = await requirePermission("events:manage");
  if (!Number.isInteger(priceCents) || priceCents < 0) {
    return { success: false, error: "Preço inválido." };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("event_seats")
    .update({ price_cents: priceCents })
    .eq("event_id", eventId)
    .eq("sector_id", sectorId)
    .in("status", ["available", "blocked"]);

  if (error) {
    return { success: false, error: error.message };
  }

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "EVENT_SECTOR_PRICE_UPDATED",
    entity_type: "events",
    entity_id: eventId,
    new_data: { sector_id: sectorId, price_cents: priceCents },
  });

  revalidatePath(`/admin/espetaculos/${eventId}`);
  revalidatePath("/admin/bilheteria");
  revalidatePath("/admin/mapa-assentos");
  return { success: true };
}

export async function toggleEventSeatBlockAction(
  eventSeatId: string,
  block: boolean,
  reason?: string
): Promise<ActionResult<{ status: string }>> {
  await requirePermission("venue:manage");
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase.rpc("toggle_event_seat_block", {
    p_event_seat_id: eventSeatId,
    p_block: block,
    p_reason: reason || null,
  });

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/bilheteria");
  revalidatePath("/admin/dashboard");
  return { success: true, data: { status: String(data) } };
}
