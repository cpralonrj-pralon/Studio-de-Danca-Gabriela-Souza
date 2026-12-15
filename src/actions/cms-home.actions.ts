"use server";

import { assertCmsActionPermission } from "@/lib/cms/server-permissions";
import {
  addHomeSectionSchema,
  getDefaultHomeSectionConfig,
  reorderHomeSectionsSchema,
  sanitizeCmsConfigLinks,
  saveHomeSectionDraftSchema,
} from "@/lib/cms/home-blocks";
import {
  recordCmsContentVersion,
  recordCmsPublicationLog,
  revalidateAllWebsiteCmsPaths,
} from "@/lib/cms/versioning";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WebsiteHomeSection } from "@/types/cms";

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export async function saveHomeSectionDraftAction(
  input: unknown
): Promise<ActionResult<WebsiteHomeSection>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_home");
    const parsed = saveHomeSectionDraftSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados da seção inválidos." };
    }

    const supabase = await createServerSupabaseClient();
    const { data: prev } = await supabase
      .from("website_home_sections")
      .select("*")
      .eq("id", parsed.data.id)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!prev) {
      return { ok: false, error: "Bloco da Página Principal não encontrado." };
    }

    const safeConfig = sanitizeCmsConfigLinks(parsed.data.draft_config);

    const { data: updated, error } = await supabase
      .from("website_home_sections")
      .update({
        internal_label: parsed.data.internal_label,
        is_visible: parsed.data.is_visible,
        draft_config: safeConfig,
        status: "draft",
        updated_by: ctx.user.id,
      })
      .eq("id", parsed.data.id)
      .eq("school_id", ctx.school.id)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: `Erro ao salvar rascunho: ${error.message}` };
    }

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "home_section",
      entityId: updated.id,
      entityTitle: updated.internal_label,
      changeType: "draft_saved",
      previousStatus: prev.status,
      newStatus: "draft",
      previousData: prev.draft_config as Record<string, unknown>,
      newData: safeConfig,
      summary: "Rascunho do bloco atualizado no editor visual.",
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: updated as WebsiteHomeSection };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao salvar rascunho." };
  }
}

export async function addHomeSectionAction(
  input: unknown
): Promise<ActionResult<WebsiteHomeSection>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_home");
    const parsed = addHomeSectionSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Tipo de bloco inválido." };
    }

    const defaults = getDefaultHomeSectionConfig(parsed.data.section_type);
    const supabase = await createServerSupabaseClient();
    const { data: lastRow } = await supabase
      .from("website_home_sections")
      .select("display_order")
      .eq("school_id", ctx.school.id)
      .order("display_order", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextOrder = (Number(lastRow?.display_order ?? 0) || 0) + 10;

    const { data: inserted, error } = await supabase
      .from("website_home_sections")
      .insert({
        school_id: ctx.school.id,
        section_type: parsed.data.section_type,
        internal_label: parsed.data.internal_label || defaults.internal_label,
        is_visible: true,
        display_order: nextOrder,
        status: "draft",
        draft_config: defaults.config,
        published_config: {},
        updated_by: ctx.user.id,
      })
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: `Erro ao adicionar bloco: ${error.message}` };
    }

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "home_section",
      entityId: inserted.id,
      entityTitle: inserted.internal_label,
      changeType: "created",
      newStatus: "draft",
      newData: defaults.config,
      summary: `Novo bloco '${parsed.data.section_type}' adicionado à Página Principal.`,
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: inserted as WebsiteHomeSection };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao adicionar bloco." };
  }
}

export async function duplicateHomeSectionAction(
  sectionId: string
): Promise<ActionResult<WebsiteHomeSection>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_home");
    const supabase = await createServerSupabaseClient();
    const { data: original } = await supabase
      .from("website_home_sections")
      .select("*")
      .eq("id", sectionId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!original) {
      return { ok: false, error: "Bloco original não encontrado." };
    }

    const { data: created, error } = await supabase
      .from("website_home_sections")
      .insert({
        school_id: ctx.school.id,
        section_type: original.section_type,
        internal_label: `${original.internal_label} (Cópia)`,
        is_visible: original.is_visible,
        display_order: Number(original.display_order) + 1,
        status: "draft",
        draft_config: original.draft_config,
        published_config: {},
        updated_by: ctx.user.id,
      })
      .select("*")
      .single();

    if (error) return { ok: false, error: error.message };

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "home_section",
      entityId: created.id,
      entityTitle: created.internal_label,
      changeType: "duplicated",
      newStatus: "draft",
      newData: created.draft_config as Record<string, unknown>,
      summary: `Bloco duplicado a partir de '${original.internal_label}'.`,
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: created as WebsiteHomeSection };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao duplicar bloco." };
  }
}

export async function deleteHomeSectionAction(
  sectionId: string
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_home");
    const supabase = await createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("website_home_sections")
      .select("*")
      .eq("id", sectionId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!existing) return { ok: false, error: "Bloco não encontrado." };

    const { error } = await supabase
      .from("website_home_sections")
      .delete()
      .eq("id", sectionId)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "home_section",
      entityId: null,
      entityTitle: existing.internal_label,
      changeType: "deleted",
      previousStatus: existing.status,
      newStatus: "archived",
      previousData: existing.draft_config as Record<string, unknown>,
      newData: {},
      summary: `Bloco '${existing.internal_label}' removido da Página Principal.`,
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { deleted: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao remover bloco." };
  }
}

export async function toggleHomeSectionVisibilityAction(
  sectionId: string,
  isVisible: boolean
): Promise<ActionResult<{ is_visible: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_home");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("website_home_sections")
      .update({ is_visible: isVisible, updated_by: ctx.user.id })
      .eq("id", sectionId)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { is_visible: isVisible } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao alterar visibilidade." };
  }
}

export async function reorderHomeSectionsAction(
  input: unknown
): Promise<ActionResult<{ count: number }>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_home");
    const parsed = reorderHomeSectionsSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Ordem de seções inválida." };
    }

    const supabase = await createServerSupabaseClient();
    const updates = parsed.data.ordered_ids.map((id, idx) =>
      supabase
        .from("website_home_sections")
        .update({ display_order: (idx + 1) * 10, updated_by: ctx.user.id })
        .eq("id", id)
        .eq("school_id", ctx.school.id)
    );
    await Promise.all(updates);

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { count: parsed.data.ordered_ids.length } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao reordenar seções." };
  }
}

export async function submitHomeForApprovalAction(
  note?: string
): Promise<ActionResult<{ submitted: number }>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_home");
    const supabase = await createServerSupabaseClient();

    const { data: drafts } = await supabase
      .from("website_home_sections")
      .select("id")
      .eq("school_id", ctx.school.id)
      .eq("status", "draft");

    const count = drafts?.length ?? 0;
    if (count > 0) {
      await supabase
        .from("website_home_sections")
        .update({ status: "pending_approval", updated_by: ctx.user.id })
        .eq("school_id", ctx.school.id)
        .eq("status", "draft");
    }

    await recordCmsPublicationLog({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "home_section",
      entityId: null,
      entityTitle: "Página Principal",
      action: "submitted_for_approval",
      previousStatus: "draft",
      newStatus: "pending_approval",
      notes: note ?? `${count} bloco(s) enviado(s) para aprovação.`,
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { submitted: count } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao enviar para aprovação." };
  }
}

export async function publishHomeSectionsAction(
  notes?: string
): Promise<ActionResult<{ publishedCount: number }>> {
  try {
    const ctx = await assertCmsActionPermission("website.publish");
    const supabase = await createServerSupabaseClient();

    const { data: cmsSettings } = await supabase
      .from("website_cms_settings")
      .select("require_approval_to_publish")
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (cmsSettings?.require_approval_to_publish && !ctx.can("website.approve")) {
      return {
        ok: false,
        error:
          "A aprovação obrigatória está ativa. Envie as alterações para aprovação de um Gestor de Conteúdo ou Administrador.",
      };
    }

    const { data: sections, error } = await supabase
      .from("website_home_sections")
      .select("*")
      .eq("school_id", ctx.school.id)
      .order("display_order", { ascending: true });

    if (error) return { ok: false, error: error.message };

    const now = new Date().toISOString();
    const list = (sections ?? []) as WebsiteHomeSection[];

    for (const sec of list) {
      await supabase
        .from("website_home_sections")
        .update({
          published_config: sec.draft_config,
          status: "published",
          published_at: now,
          approved_by: ctx.user.id,
          approved_at: now,
          updated_by: ctx.user.id,
        })
        .eq("id", sec.id)
        .eq("school_id", ctx.school.id);
    }

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "home_section",
      entityId: null,
      entityTitle: "Página Principal (Publicação Completa)",
      changeType: "published",
      newStatus: "published",
      newData: {
        sections: list.map((s) => ({
          id: s.id,
          section_type: s.section_type,
          internal_label: s.internal_label,
          is_visible: s.is_visible,
          display_order: s.display_order,
          config: s.draft_config,
        })),
      },
      summary: notes || `Publicação dinâmica de ${list.length} bloco(s) da Página Principal.`,
    });

    await recordCmsPublicationLog({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "home_section",
      entityId: null,
      entityTitle: "Página Principal",
      action: "published",
      newStatus: "published",
      notes: notes || `${list.length} bloco(s) publicado(s) no site sem deploy.`,
    });

    await supabase.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action: "WEBSITE_HOME_PUBLISHED",
      entity_type: "website_home_sections",
      new_data: { sections_count: list.length },
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { publishedCount: list.length } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao publicar Home." };
  }
}
