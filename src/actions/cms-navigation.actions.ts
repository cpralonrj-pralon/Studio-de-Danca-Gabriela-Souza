"use server";

import {
  reorderNavigationItemsSchema,
  saveNavigationItemSchema,
} from "@/lib/cms/media-and-nav";
import { assertCmsActionPermission } from "@/lib/cms/server-permissions";
import {
  recordCmsContentVersion,
  recordCmsPublicationLog,
  revalidateAllWebsiteCmsPaths,
} from "@/lib/cms/versioning";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WebsiteNavigationItem } from "@/types/cms";

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export async function saveNavigationItemAction(
  input: unknown
): Promise<ActionResult<WebsiteNavigationItem>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_navigation");
    const parsed = saveNavigationItemSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dados do item de menu inválidos.",
      };
    }

    const d = parsed.data;
    if (d.id && d.parent_id && d.id === d.parent_id) {
      return { ok: false, error: "Um item não pode ser submenu de si mesmo." };
    }

    const supabase = await createServerSupabaseClient();
    const isExternal = d.href.startsWith("http://") || d.href.startsWith("https://");

    let saved: WebsiteNavigationItem;
    if (d.id) {
      const { data, error } = await supabase
        .from("website_navigation_items")
        .update({
          location: d.location,
          parent_id: d.parent_id || null,
          label: d.label,
          href: d.href,
          is_external: d.is_external || isExternal,
          open_in_new_tab: d.open_in_new_tab ?? isExternal,
          is_visible: d.is_visible ?? true,
          updated_by: ctx.user.id,
        })
        .eq("id", d.id)
        .eq("school_id", ctx.school.id)
        .select("*")
        .single();

      if (error || !data) {
        return { ok: false, error: error?.message ?? "Erro ao atualizar item de menu." };
      }
      saved = data as WebsiteNavigationItem;
    } else {
      const { data: lastRow } = await supabase
        .from("website_navigation_items")
        .select("display_order")
        .eq("school_id", ctx.school.id)
        .eq("location", d.location)
        .order("display_order", { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextOrder = (Number(lastRow?.display_order ?? 0) || 0) + 10;

      const { data, error } = await supabase
        .from("website_navigation_items")
        .insert({
          school_id: ctx.school.id,
          location: d.location,
          parent_id: d.parent_id || null,
          label: d.label,
          href: d.href,
          is_external: d.is_external || isExternal,
          open_in_new_tab: d.open_in_new_tab ?? isExternal,
          is_visible: d.is_visible ?? true,
          display_order: nextOrder,
          updated_by: ctx.user.id,
        })
        .select("*")
        .single();

      if (error || !data) {
        return { ok: false, error: error?.message ?? "Erro ao criar item de menu." };
      }
      saved = data as WebsiteNavigationItem;
    }

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "navigation",
      entityId: saved.id,
      entityTitle: `Menu (${saved.location}): ${saved.label}`,
      changeType: d.id ? "updated" : "created",
      newStatus: saved.is_visible ? "published" : "draft",
      newData: saved as unknown as Record<string, unknown>,
      summary: `Item de navegação "${saved.label}" (${saved.href}) salvo.`,
    });

    await recordCmsPublicationLog({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "navigation",
      entityId: saved.id,
      entityTitle: `Menu: ${saved.label}`,
      action: "published",
      newStatus: saved.is_visible ? "visible" : "hidden",
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: saved };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao salvar item de menu." };
  }
}

export async function toggleNavigationVisibilityAction(
  itemId: string,
  isVisible: boolean
): Promise<ActionResult<{ is_visible: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_navigation");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("website_navigation_items")
      .update({ is_visible: isVisible, updated_by: ctx.user.id })
      .eq("id", itemId)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };
    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { is_visible: isVisible } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao alterar visibilidade." };
  }
}

export async function reorderNavigationItemsAction(
  input: unknown
): Promise<ActionResult<{ count: number }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_navigation");
    const parsed = reorderNavigationItemsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Ordem inválida." };

    const supabase = await createServerSupabaseClient();
    await Promise.all(
      parsed.data.ordered_ids.map((id, idx) =>
        supabase
          .from("website_navigation_items")
          .update({ display_order: (idx + 1) * 10, updated_by: ctx.user.id })
          .eq("id", id)
          .eq("school_id", ctx.school.id)
      )
    );

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { count: parsed.data.ordered_ids.length } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao reordenar menu." };
  }
}

export async function deleteNavigationItemAction(
  itemId: string
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_navigation");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("website_navigation_items")
      .delete()
      .eq("id", itemId)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };
    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { deleted: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao excluir item de menu." };
  }
}
