"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { slugifyCmsText } from "@/lib/cms/rich-content";
import { updateEventOnlineSettingsSchema } from "@/lib/ticketing/online-catalog";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

/**
 * Atualiza configurações de venda online, agrupamento em espetáculo (múltiplas apresentações),
 * classificação indicativa, estágio de venda e limite por pedido.
 */
export async function updateEventOnlineSettingsAction(
  input: unknown
): Promise<ActionResult<{ eventId: string; showId: string | null }>> {
  const { user, school } = await requirePermission("events:manage");
  const parsed = updateEventOnlineSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await createServerSupabaseClient();
  const data = parsed.data;

  let showId: string | null = null;
  if (data.show_title && data.show_title.trim().length >= 2) {
    const slug = slugifyCmsText(data.show_title);
    const { data: existingShow } = await supabase
      .from("shows")
      .select("id")
      .eq("school_id", school.id)
      .eq("slug", slug)
      .maybeSingle();

    if (existingShow?.id) {
      showId = existingShow.id as string;
    } else {
      const { data: createdShow, error: showErr } = await supabase
        .from("shows")
        .insert({
          school_id: school.id,
          slug,
          title: data.show_title.trim(),
          cover_image_url: data.cover_image_url || null,
          age_rating: data.age_rating || null,
          important_info: data.important_info || null,
          is_published: true,
        })
        .select("id")
        .single();

      if (showErr) {
        return {
          ok: false,
          error: `Não foi possível vincular o espetáculo (${showErr.message}). Aplique a migration 0015 no Supabase.`,
        };
      }
      showId = createdShow.id as string;
    }
  }

  const { data: currentEvent } = await supabase
    .from("events")
    .select("status, sales_close_at")
    .eq("id", data.event_id)
    .eq("school_id", school.id)
    .maybeSingle();

  const isReopeningStage =
    data.public_sale_stage === "open" ||
    data.public_sale_stage === "waiting_room" ||
    data.public_sale_stage === "awaiting_open";
  const hasStalePastCloseDate =
    Boolean(currentEvent?.sales_close_at) &&
    new Date(currentEvent!.sales_close_at as string).getTime() <= Date.now();

  const { error } = await supabase
    .from("events")
    .update({
      show_id: showId,
      performance_label: data.performance_label || null,
      cover_image_url: data.cover_image_url || null,
      age_rating: data.age_rating || null,
      important_info: data.important_info || null,
      online_sales_enabled: data.online_sales_enabled,
      public_sale_stage: data.public_sale_stage,
      max_tickets_per_order: data.max_tickets_per_order,
      reservation_duration_minutes: data.reservation_duration_minutes,
      ...(isReopeningStage && hasStalePastCloseDate ? { sales_close_at: null } : {}),
      ...(data.public_sale_stage === "open" && currentEvent?.status === "closed"
        ? { status: "open" }
        : {}),
    })
    .eq("id", data.event_id)
    .eq("school_id", school.id);

  if (error) {
    return {
      ok: false,
      error: `Falha ao salvar configuração online (${error.message}). Verifique se a migration 0015 foi aplicada.`,
    };
  }

  await supabase.from("audit_logs").insert({
    school_id: school.id,
    actor_id: user.id,
    action: "EVENT_ONLINE_SETTINGS_UPDATED",
    entity_type: "events",
    entity_id: data.event_id,
    new_data: {
      show_id: showId,
      performance_label: data.performance_label || null,
      online_sales_enabled: data.online_sales_enabled,
      public_sale_stage: data.public_sale_stage,
      max_tickets_per_order: data.max_tickets_per_order,
      reservation_duration_minutes: data.reservation_duration_minutes,
    },
  });

  revalidatePath("/site/espetaculos");
  revalidatePath(`/site/espetaculos/${data.event_id}`);
  revalidatePath("/portal/espetaculos");
  revalidatePath("/portal/comprar-ingressos");
  revalidatePath(`/admin/espetaculos/${data.event_id}`);
  revalidatePath("/admin/espetaculos");

  return { ok: true, data: { eventId: data.event_id, showId } };
}
