"use server";

import {
  BUILTIN_PROTECTED_PAGE_SLUGS,
  sanitizePageContentJson,
  saveCoursesShowcaseSchema,
  saveInstitutionalPageSchema,
} from "@/lib/cms/page-templates";
import { slugifyCmsText } from "@/lib/cms/rich-content";
import { assertCmsActionPermission } from "@/lib/cms/server-permissions";
import {
  recordCmsContentVersion,
  recordCmsPublicationLog,
  revalidateAllWebsiteCmsPaths,
} from "@/lib/cms/versioning";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WebsitePage } from "@/types/website";

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export async function saveInstitutionalPageAction(
  input: unknown
): Promise<ActionResult<WebsitePage>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_pages");
    const parsed = saveInstitutionalPageSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dados da página inválidos.",
      };
    }

    const d = parsed.data;
    const isPublishing = d.status === "published";
    if (isPublishing && !ctx.can("website.publish")) {
      return {
        ok: false,
        error:
          "Você não possui permissão para publicar páginas. Salve como rascunho ou envie para aprovação.",
      };
    }

    const supabase = await createServerSupabaseClient();
    if (isPublishing) {
      const { data: settings } = await supabase
        .from("website_cms_settings")
        .select("require_approval_to_publish")
        .eq("school_id", ctx.school.id)
        .maybeSingle();

      if (settings?.require_approval_to_publish && !ctx.can("website.approve")) {
        return {
          ok: false,
          error:
            "A aprovação obrigatória está ativa. Envie a página como 'Aguardando aprovação' para um Gestor aprovar.",
        };
      }
    }

    const cleanSlug = slugifyCmsText(d.slug);
    if (!cleanSlug) {
      return { ok: false, error: "URL amigável (slug) inválida." };
    }

    // Verifica colisão de slug ao criar ou renomear
    let prevPage: WebsitePage | null = null;
    if (d.id) {
      const { data } = await supabase
        .from("website_pages")
        .select("*")
        .eq("id", d.id)
        .eq("school_id", ctx.school.id)
        .maybeSingle();
      prevPage = (data as WebsitePage | null) ?? null;
    }

    const finalSlug =
      prevPage && BUILTIN_PROTECTED_PAGE_SLUGS.has(prevPage.slug) ? prevPage.slug : cleanSlug;

    let slugCheck = supabase
      .from("website_pages")
      .select("id")
      .eq("school_id", ctx.school.id)
      .eq("slug", finalSlug);
    if (d.id) slugCheck = slugCheck.neq("id", d.id);
    const { data: conflict } = await slugCheck.maybeSingle();
    if (conflict) {
      return { ok: false, error: `Já existe outra página usando a URL "/${finalSlug}".` };
    }

    const safeJson = sanitizePageContentJson(d.content_json);
    const now = new Date().toISOString();

    // Se a página já estava publicada e o colaborador está salvando rascunho,
    // preservamos content_json ao vivo e atualizamos draft_content_json!
    const keepLivePublished =
      Boolean(prevPage?.is_published) &&
      (d.status === "draft" || d.status === "pending_approval");

    const rowPayload = {
      school_id: ctx.school.id,
      slug: finalSlug,
      title: d.title,
      subtitle: d.subtitle || null,
      hero_banner_url: d.hero_banner_url || null,
      template_key: d.template_key || "institutional_basic",
      draft_content_json: safeJson,
      content_json: keepLivePublished ? (prevPage?.content_json ?? safeJson) : safeJson,
      seo_title: d.seo_title || d.title,
      seo_description: d.seo_description || d.subtitle || null,
      seo_og_image_url: d.seo_og_image_url || d.hero_banner_url || null,
      allow_indexing: d.allow_indexing ?? true,
      status: d.status,
      is_published: isPublishing ? true : keepLivePublished ? true : false,
      published_at: isPublishing ? now : prevPage?.published_at || null,
      approved_by: isPublishing ? ctx.user.id : prevPage ? undefined : null,
      approved_at: isPublishing ? now : prevPage ? undefined : null,
      updated_by: ctx.user.id,
    };

    const queryResult = d.id
      ? await supabase
          .from("website_pages")
          .update(rowPayload)
          .eq("id", d.id)
          .eq("school_id", ctx.school.id)
          .select("*")
          .single()
      : await supabase.from("website_pages").insert(rowPayload).select("*").single();

    if (queryResult.error || !queryResult.data) {
      return {
        ok: false,
        error: `Erro ao salvar página: ${queryResult.error?.message ?? "desconhecido"}`,
      };
    }

    const saved = queryResult.data as WebsitePage;
    const changeType = isPublishing
      ? "published"
      : d.status === "pending_approval"
        ? "submitted_for_approval"
        : prevPage
          ? "draft_saved"
          : "created";

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "page",
      entityId: saved.id,
      entityTitle: saved.title,
      changeType,
      previousStatus: prevPage?.status ?? null,
      newStatus: saved.status ?? d.status,
      previousData: prevPage ? (prevPage as unknown as Record<string, unknown>) : null,
      newData: saved as unknown as Record<string, unknown>,
      summary: isPublishing
        ? `Página "/${saved.slug}" publicada no site sem deploy.`
        : `Alterações salvas na página "/${saved.slug}".`,
    });

    if (isPublishing || d.status === "pending_approval" || d.status === "archived") {
      await recordCmsPublicationLog({
        schoolId: ctx.school.id,
        actorId: ctx.user.id,
        entityType: "page",
        entityId: saved.id,
        entityTitle: saved.title,
        action: changeType,
        previousStatus: prevPage?.status ?? null,
        newStatus: d.status,
      });
    }

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: saved };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao salvar página." };
  }
}

export async function deleteInstitutionalPageAction(
  pageId: string
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_pages");
    const supabase = await createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("website_pages")
      .select("*")
      .eq("id", pageId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!existing) return { ok: false, error: "Página não encontrada." };
    if (BUILTIN_PROTECTED_PAGE_SLUGS.has(existing.slug)) {
      return {
        ok: false,
        error: `A página padrão "/${existing.slug}" faz parte da estrutura do site e não pode ser excluída (você pode editá-la normalmente).`,
      };
    }

    const { error } = await supabase
      .from("website_pages")
      .delete()
      .eq("id", pageId)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "page",
      entityId: null,
      entityTitle: existing.title,
      changeType: "deleted",
      previousStatus: existing.status ?? null,
      newStatus: "archived",
      previousData: existing as unknown as Record<string, unknown>,
      newData: {},
      summary: `Página institucional "/${existing.slug}" excluída.`,
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { deleted: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao excluir página." };
  }
}

export async function restoreInstitutionalPageVersionAction(
  pageId: string,
  versionId: string
): Promise<ActionResult<WebsitePage>> {
  try {
    const ctx = await assertCmsActionPermission("website.restore_versions");
    const supabase = await createServerSupabaseClient();

    const [{ data: page }, { data: version }] = await Promise.all([
      supabase
        .from("website_pages")
        .select("*")
        .eq("id", pageId)
        .eq("school_id", ctx.school.id)
        .maybeSingle(),
      supabase
        .from("website_content_versions")
        .select("*")
        .eq("id", versionId)
        .eq("school_id", ctx.school.id)
        .eq("entity_type", "page")
        .eq("entity_id", pageId)
        .maybeSingle(),
    ]);

    if (!page || !version) {
      return { ok: false, error: "Página ou versão anterior não encontradas." };
    }

    const snap = (version.new_data ?? {}) as Record<string, unknown>;
    const restoredContent =
      (snap.content_json as Record<string, unknown> | undefined) ??
      (snap.draft_content_json as Record<string, unknown> | undefined) ??
      (page.content_json as Record<string, unknown>);

    const { data: updated, error } = await supabase
      .from("website_pages")
      .update({
        title: typeof snap.title === "string" && snap.title.trim() ? snap.title : page.title,
        subtitle: typeof snap.subtitle === "string" ? snap.subtitle : page.subtitle,
        hero_banner_url:
          typeof snap.hero_banner_url === "string" ? snap.hero_banner_url : page.hero_banner_url,
        content_json: restoredContent,
        draft_content_json: restoredContent,
        seo_title: typeof snap.seo_title === "string" ? snap.seo_title : page.seo_title,
        seo_description:
          typeof snap.seo_description === "string" ? snap.seo_description : page.seo_description,
        updated_by: ctx.user.id,
      })
      .eq("id", pageId)
      .eq("school_id", ctx.school.id)
      .select("*")
      .single();

    if (error || !updated) {
      return { ok: false, error: error?.message ?? "Erro ao restaurar versão." };
    }

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "page",
      entityId: pageId,
      entityTitle: updated.title,
      changeType: "restored",
      previousStatus: page.status ?? null,
      newStatus: updated.status ?? null,
      previousData: page as unknown as Record<string, unknown>,
      newData: updated as unknown as Record<string, unknown>,
      summary: `Versão v${version.version_number} restaurada sem apagar histórico.`,
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: updated as WebsitePage };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao restaurar versão." };
  }
}

export async function saveCoursesShowcaseAction(
  input: unknown
): Promise<ActionResult<{ savedCount: number }>> {
  try {
    const ctx = await assertCmsActionPermission("website.edit_pages");
    const parsed = saveCoursesShowcaseSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dados da vitrine de cursos inválidos.",
      };
    }

    const supabase = await createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("website_pages")
      .select("*")
      .eq("school_id", ctx.school.id)
      .eq("slug", "modalidades")
      .maybeSingle();

    const safeJson = sanitizePageContentJson({
      ...((existing?.content_json as Record<string, unknown> | null) ?? {}),
      course_cards: parsed.data.cards,
    });

    const now = new Date().toISOString();
    const payload = {
      school_id: ctx.school.id,
      slug: "modalidades",
      title: parsed.data.page_title,
      subtitle: parsed.data.page_subtitle || null,
      hero_banner_url: parsed.data.hero_banner_url || null,
      content_json: safeJson,
      draft_content_json: safeJson,
      status: "published" as const,
      is_published: true,
      published_at: now,
      updated_by: ctx.user.id,
    };

    const res = existing
      ? await supabase
          .from("website_pages")
          .update(payload)
          .eq("id", existing.id)
          .eq("school_id", ctx.school.id)
      : await supabase.from("website_pages").insert(payload);

    if (res.error) return { ok: false, error: res.error.message };

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "course_showcase",
      entityId: existing?.id ?? null,
      entityTitle: "Vitrine de Cursos e Modalidades",
      changeType: "published",
      newStatus: "published",
      newData: safeJson,
      summary: `Vitrine atualizada com ${parsed.data.cards.length} curso(s)/modalidade(s).`,
    });

    await recordCmsPublicationLog({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "course_showcase",
      entityId: existing?.id ?? null,
      entityTitle: "Cursos e Modalidades",
      action: "published",
      newStatus: "published",
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { savedCount: parsed.data.cards.length } };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao salvar vitrine de cursos.",
    };
  }
}
