"use server";

import {
  blogCategorySchema,
  blogTagSchema,
  saveBlogPostSchema,
  slugifyCmsText,
} from "@/lib/cms/rich-content";
import { assertCmsActionPermission } from "@/lib/cms/server-permissions";
import {
  recordCmsContentVersion,
  recordCmsPublicationLog,
  revalidateAllWebsiteCmsPaths,
} from "@/lib/cms/versioning";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WebsiteBlogCategory, WebsiteBlogTag } from "@/types/cms";
import type { WebsitePost, WebsitePostStatus } from "@/types/website";

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

async function ensureUniquePostSlug(
  schoolId: string,
  desiredSlug: string,
  excludeId?: string | null
): Promise<string> {
  const supabase = await createServerSupabaseClient();
  const base = slugifyCmsText(desiredSlug) || `artigo-${Date.now()}`;
  let candidate = base;
  let attempt = 1;

  while (attempt <= 20) {
    let query = supabase
      .from("website_posts")
      .select("id")
      .eq("school_id", schoolId)
      .eq("slug", candidate);

    if (excludeId) {
      query = query.neq("id", excludeId);
    }

    const { data } = await query.maybeSingle();
    if (!data) return candidate;
    attempt += 1;
    candidate = `${base}-${attempt}`;
  }

  return `${base}-${Date.now()}`;
}

export async function saveBlogPostAction(
  input: unknown
): Promise<ActionResult<WebsitePost>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_blog");
    const parsed = saveBlogPostSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dados do artigo inválidos.",
      };
    }

    const payload = parsed.data;
    const targetStatus: WebsitePostStatus = payload.status;
    const isPublishingOrScheduling = targetStatus === "published" || targetStatus === "scheduled";

    if (isPublishingOrScheduling && !ctx.can("website.publish")) {
      return {
        ok: false,
        error:
          "Você não possui permissão para publicar ou agendar artigos. Salve como rascunho ou envie para aprovação.",
      };
    }

    const supabase = await createServerSupabaseClient();

    if (isPublishingOrScheduling) {
      const { data: cmsSettings } = await supabase
        .from("website_cms_settings")
        .select("require_approval_to_publish")
        .eq("school_id", ctx.school.id)
        .maybeSingle();

      if (cmsSettings?.require_approval_to_publish && !ctx.can("website.approve")) {
        return {
          ok: false,
          error:
            "A aprovação obrigatória está ativa. Envie o artigo como 'Aguardando aprovação' para um Gestor aprovar e publicar.",
        };
      }
    }

    let scheduledIso: string | null = null;
    if (targetStatus === "scheduled") {
      if (!payload.scheduled_for) {
        return { ok: false, error: "Informe a data e horário para agendar a publicação." };
      }
      const parsedDate = new Date(payload.scheduled_for);
      if (Number.isNaN(parsedDate.getTime())) {
        return { ok: false, error: "Data de agendamento inválida." };
      }
      scheduledIso = parsedDate.toISOString();
    }

    // Resolve nome da categoria se category_id foi fornecido
    let resolvedCategoryName = payload.category_name?.trim() || "Novidades";
    if (payload.category_id) {
      const { data: catRow } = await supabase
        .from("website_blog_categories")
        .select("name")
        .eq("id", payload.category_id)
        .eq("school_id", ctx.school.id)
        .maybeSingle();
      if (catRow?.name) resolvedCategoryName = catRow.name;
    }

    const finalSlug = await ensureUniquePostSlug(
      ctx.school.id,
      payload.slug?.trim() || payload.title,
      payload.id
    );

    const now = new Date().toISOString();
    let prevPost: WebsitePost | null = null;
    if (payload.id) {
      const { data } = await supabase
        .from("website_posts")
        .select("*")
        .eq("id", payload.id)
        .eq("school_id", ctx.school.id)
        .maybeSingle();
      prevPost = (data as WebsitePost | null) ?? null;
    }

    const rowData = {
      school_id: ctx.school.id,
      title: payload.title,
      subtitle: payload.subtitle || null,
      slug: finalSlug,
      excerpt: payload.excerpt || payload.subtitle || payload.content.slice(0, 180),
      content: payload.content,
      draft_content: payload.content,
      cover_image_url: payload.cover_image_url || null,
      featured_image_alt: payload.featured_image_alt || payload.title,
      category: resolvedCategoryName,
      category_id: payload.category_id || null,
      author_name: payload.author_name?.trim() || ctx.user.full_name,
      status: targetStatus,
      published_at:
        targetStatus === "published"
          ? prevPost?.published_at || now
          : targetStatus === "scheduled"
            ? scheduledIso
            : prevPost?.published_at || null,
      scheduled_for: targetStatus === "scheduled" ? scheduledIso : null,
      seo_title: payload.seo_title || payload.title,
      seo_description:
        payload.seo_description || payload.excerpt || payload.subtitle || payload.content.slice(0, 155),
      allow_indexing: payload.allow_indexing ?? true,
      approved_by: isPublishingOrScheduling ? ctx.user.id : prevPost ? undefined : null,
      approved_at: isPublishingOrScheduling ? now : prevPost ? undefined : null,
    };

    const queryResult = payload.id
      ? await supabase
          .from("website_posts")
          .update(rowData)
          .eq("id", payload.id)
          .eq("school_id", ctx.school.id)
          .select("*")
          .single()
      : await supabase.from("website_posts").insert(rowData).select("*").single();

    if (queryResult.error || !queryResult.data) {
      return {
        ok: false,
        error: `Erro ao salvar artigo: ${queryResult.error?.message ?? "desconhecido"}`,
      };
    }

    const saved = queryResult.data as WebsitePost;

    // Sincroniza tags do artigo
    await supabase
      .from("website_blog_post_tags")
      .delete()
      .eq("post_id", saved.id)
      .eq("school_id", ctx.school.id);

    if (payload.tag_ids.length > 0) {
      await supabase.from("website_blog_post_tags").insert(
        payload.tag_ids.map((tagId) => ({
          school_id: ctx.school.id,
          post_id: saved.id,
          tag_id: tagId,
        }))
      );
    }

    const changeType =
      targetStatus === "published"
        ? "published"
        : targetStatus === "scheduled"
          ? "scheduled"
          : targetStatus === "pending_approval"
            ? "submitted_for_approval"
            : prevPost
              ? "draft_saved"
              : "created";

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "post",
      entityId: saved.id,
      entityTitle: saved.title,
      changeType,
      previousStatus: prevPost?.status ?? null,
      newStatus: saved.status,
      previousData: prevPost ? (prevPost as unknown as Record<string, unknown>) : null,
      newData: saved as unknown as Record<string, unknown>,
      summary:
        targetStatus === "published"
          ? "Artigo publicado no Blog sem deploy."
          : targetStatus === "scheduled"
            ? `Artigo agendado para ${scheduledIso}.`
            : "Artigo salvo no gerenciador de Blog.",
    });

    if (
      targetStatus === "published" ||
      targetStatus === "scheduled" ||
      targetStatus === "pending_approval"
    ) {
      await recordCmsPublicationLog({
        schoolId: ctx.school.id,
        actorId: ctx.user.id,
        entityType: "post",
        entityId: saved.id,
        entityTitle: saved.title,
        action: changeType,
        previousStatus: prevPost?.status ?? null,
        newStatus: saved.status,
        notes:
          targetStatus === "scheduled"
            ? `Agendado para ${scheduledIso}`
            : `Status atualizado para ${saved.status}`,
      });
    }

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: saved };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao salvar artigo." };
  }
}

export async function autosaveBlogPostDraftAction(input: {
  id: string;
  title: string;
  subtitle?: string | null;
  content: string;
}): Promise<ActionResult<{ savedAt: string }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_blog");
    if (!input.id || input.title.trim().length < 2) {
      return { ok: false, error: "Dados insuficientes para salvamento automático." };
    }

    const supabase = await createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("website_posts")
      .select("id, status")
      .eq("id", input.id)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!existing) {
      return { ok: false, error: "Artigo não encontrado para autosave." };
    }

    // Se já publicado, grava apenas em draft_content para não quebrar a versão pública ao vivo
    const updatePayload =
      existing.status === "published"
        ? { draft_content: input.content }
        : {
            title: input.title.trim(),
            subtitle: input.subtitle?.trim() || null,
            content: input.content,
            draft_content: input.content,
          };

    const { error } = await supabase
      .from("website_posts")
      .update(updatePayload)
      .eq("id", input.id)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };
    return { ok: true, data: { savedAt: new Date().toISOString() } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro no autosave." };
  }
}

export async function duplicateBlogPostAction(
  postId: string
): Promise<ActionResult<WebsitePost>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_blog");
    const supabase = await createServerSupabaseClient();
    const { data: original } = await supabase
      .from("website_posts")
      .select("*")
      .eq("id", postId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!original) return { ok: false, error: "Artigo original não encontrado." };

    const newSlug = await ensureUniquePostSlug(ctx.school.id, `${original.slug}-copia`);
    const { data: copy, error } = await supabase
      .from("website_posts")
      .insert({
        school_id: ctx.school.id,
        title: `${original.title} (Cópia)`,
        subtitle: original.subtitle,
        slug: newSlug,
        excerpt: original.excerpt,
        content: original.content,
        draft_content: original.draft_content ?? original.content,
        cover_image_url: original.cover_image_url,
        featured_image_alt: original.featured_image_alt,
        category: original.category,
        category_id: original.category_id,
        author_name: original.author_name || ctx.user.full_name,
        status: "draft",
        seo_title: original.seo_title,
        seo_description: original.seo_description,
        allow_indexing: original.allow_indexing ?? true,
      })
      .select("*")
      .single();

    if (error || !copy) {
      return { ok: false, error: error?.message ?? "Erro ao duplicar artigo." };
    }

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: copy as WebsitePost };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao duplicar artigo." };
  }
}

export async function changeBlogPostStatusAction(
  postId: string,
  nextStatus: WebsitePostStatus
): Promise<ActionResult<WebsitePost>> {
  try {
    const requiresPublish = nextStatus === "published" || nextStatus === "scheduled";
    const ctx = await assertCmsActionPermission(
      requiresPublish ? "website.publish" : "website.manage_blog"
    );

    const supabase = await createServerSupabaseClient();
    const { data: prev } = await supabase
      .from("website_posts")
      .select("*")
      .eq("id", postId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!prev) return { ok: false, error: "Artigo não encontrado." };

    if (requiresPublish) {
      const { data: settings } = await supabase
        .from("website_cms_settings")
        .select("require_approval_to_publish")
        .eq("school_id", ctx.school.id)
        .maybeSingle();
      if (settings?.require_approval_to_publish && !ctx.can("website.approve")) {
        return {
          ok: false,
          error: "A aprovação obrigatória está ativa. Solicite aprovação de um Gestor.",
        };
      }
    }

    const now = new Date().toISOString();
    const { data: updated, error } = await supabase
      .from("website_posts")
      .update({
        status: nextStatus,
        published_at: nextStatus === "published" ? prev.published_at || now : prev.published_at,
        content:
          nextStatus === "published" && prev.draft_content ? prev.draft_content : prev.content,
      })
      .eq("id", postId)
      .eq("school_id", ctx.school.id)
      .select("*")
      .single();

    if (error || !updated) return { ok: false, error: error?.message ?? "Erro ao alterar status." };

    const logAction =
      nextStatus === "published"
        ? "published"
        : prev.status === "published" && nextStatus === "draft"
          ? "unpublished"
          : nextStatus;

    await recordCmsPublicationLog({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "post",
      entityId: updated.id,
      entityTitle: updated.title,
      action: logAction,
      previousStatus: prev.status,
      newStatus: nextStatus,
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: updated as WebsitePost };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao atualizar status." };
  }
}

export async function deleteBlogPostAction(
  postId: string
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_blog");
    const supabase = await createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("website_posts")
      .select("*")
      .eq("id", postId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!existing) return { ok: false, error: "Artigo não encontrado." };

    const { error } = await supabase
      .from("website_posts")
      .delete()
      .eq("id", postId)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "post",
      entityId: null,
      entityTitle: existing.title,
      changeType: "deleted",
      previousStatus: existing.status,
      newStatus: "archived",
      previousData: existing as unknown as Record<string, unknown>,
      newData: {},
      summary: `Artigo '${existing.title}' excluído do Blog.`,
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { deleted: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao excluir artigo." };
  }
}

export async function restoreBlogPostVersionAction(
  postId: string,
  versionId: string
): Promise<ActionResult<WebsitePost>> {
  try {
    const ctx = await assertCmsActionPermission("website.restore_versions");
    const supabase = await createServerSupabaseClient();

    const [{ data: post }, { data: version }] = await Promise.all([
      supabase
        .from("website_posts")
        .select("*")
        .eq("id", postId)
        .eq("school_id", ctx.school.id)
        .maybeSingle(),
      supabase
        .from("website_content_versions")
        .select("*")
        .eq("id", versionId)
        .eq("school_id", ctx.school.id)
        .eq("entity_type", "post")
        .eq("entity_id", postId)
        .maybeSingle(),
    ]);

    if (!post || !version) {
      return { ok: false, error: "Artigo ou versão anterior não encontrados." };
    }

    const snap = (version.new_data ?? {}) as Record<string, unknown>;
    const restoredTitle =
      typeof snap.title === "string" && snap.title.trim() ? snap.title : post.title;
    const restoredContent =
      typeof snap.content === "string" && snap.content.trim() ? snap.content : post.content;

    const { data: updated, error } = await supabase
      .from("website_posts")
      .update({
        title: restoredTitle,
        subtitle: typeof snap.subtitle === "string" ? snap.subtitle : post.subtitle,
        excerpt: typeof snap.excerpt === "string" ? snap.excerpt : post.excerpt,
        content: restoredContent,
        draft_content: restoredContent,
        cover_image_url:
          typeof snap.cover_image_url === "string" ? snap.cover_image_url : post.cover_image_url,
        seo_title: typeof snap.seo_title === "string" ? snap.seo_title : post.seo_title,
        seo_description:
          typeof snap.seo_description === "string" ? snap.seo_description : post.seo_description,
      })
      .eq("id", postId)
      .eq("school_id", ctx.school.id)
      .select("*")
      .single();

    if (error || !updated) {
      return { ok: false, error: error?.message ?? "Erro ao restaurar versão." };
    }

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "post",
      entityId: postId,
      entityTitle: updated.title,
      changeType: "restored",
      previousStatus: post.status,
      newStatus: updated.status,
      previousData: post as unknown as Record<string, unknown>,
      newData: updated as unknown as Record<string, unknown>,
      summary: `Versão v${version.version_number} restaurada sem apagar histórico.`,
    });

    await recordCmsPublicationLog({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "post",
      entityId: postId,
      entityTitle: updated.title,
      action: "restored",
      previousStatus: post.status,
      newStatus: updated.status,
      notes: `Restaurada versão v${version.version_number}`,
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: updated as WebsitePost };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao restaurar versão." };
  }
}

export async function createBlogCategoryAction(
  input: unknown
): Promise<ActionResult<WebsiteBlogCategory>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_blog");
    const parsed = blogCategorySchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Categoria inválida." };
    }

    const slug = slugifyCmsText(parsed.data.name);
    if (!slug) return { ok: false, error: "Nome de categoria inválido." };

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("website_blog_categories")
      .insert({
        school_id: ctx.school.id,
        name: parsed.data.name,
        slug,
        description: parsed.data.description || null,
        color: parsed.data.color || "#1D4ED8",
      })
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return { ok: false, error: "Já existe uma categoria com esse nome." };
      }
      return { ok: false, error: error.message };
    }

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: data as WebsiteBlogCategory };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao criar categoria." };
  }
}

export async function deleteBlogCategoryAction(
  categoryId: string
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_blog");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("website_blog_categories")
      .delete()
      .eq("id", categoryId)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };
    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { deleted: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao excluir categoria." };
  }
}

export async function createBlogTagAction(
  input: unknown
): Promise<ActionResult<WebsiteBlogTag>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_blog");
    const parsed = blogTagSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Tag inválida." };
    }

    const slug = slugifyCmsText(parsed.data.name);
    if (!slug) return { ok: false, error: "Nome de tag inválido." };

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("website_blog_tags")
      .insert({
        school_id: ctx.school.id,
        name: parsed.data.name,
        slug,
      })
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return { ok: false, error: "Já existe uma tag com esse nome." };
      }
      return { ok: false, error: error.message };
    }

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: data as WebsiteBlogTag };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao criar tag." };
  }
}

export async function deleteBlogTagAction(
  tagId: string
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_blog");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("website_blog_tags")
      .delete()
      .eq("id", tagId)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };
    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { deleted: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao excluir tag." };
  }
}
