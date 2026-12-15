"use server";

import {
  findMediaUrlReferences,
  updateMediaMetadataSchema,
} from "@/lib/cms/media-and-nav";
import { assertCmsActionPermission } from "@/lib/cms/server-permissions";
import { revalidateAllWebsiteCmsPaths } from "@/lib/cms/versioning";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export async function updateMediaMetadataAction(
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_media");
    const parsed = updateMediaMetadataSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dados da mídia inválidos.",
      };
    }

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("website_media")
      .update({
        title: parsed.data.title,
        alt_text: parsed.data.alt_text || parsed.data.title,
        category: parsed.data.category,
      })
      .eq("id", parsed.data.id)
      .eq("school_id", ctx.school.id);

    if (error) return { ok: false, error: error.message };

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { id: parsed.data.id } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao atualizar imagem." };
  }
}

export async function deleteMediaSafelyAction(
  mediaId: string
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_media");
    const supabase = await createServerSupabaseClient();

    const { data: media } = await supabase
      .from("website_media")
      .select("id, title, public_url, storage_path")
      .eq("id", mediaId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!media) {
      return { ok: false, error: "Imagem não encontrada na biblioteca." };
    }

    // Regra obrigatória: verificar se a imagem está em uso em páginas, blocos ou artigos
    const [homeRes, pagesRes, postsRes, settingsRes] = await Promise.all([
      supabase
        .from("website_home_sections")
        .select("internal_label, draft_config, published_config")
        .eq("school_id", ctx.school.id),
      supabase
        .from("website_pages")
        .select("title, slug, hero_banner_url, seo_og_image_url, content_json, draft_content_json")
        .eq("school_id", ctx.school.id),
      supabase
        .from("website_posts")
        .select("title, cover_image_url, content, draft_content")
        .eq("school_id", ctx.school.id),
      supabase
        .from("website_cms_settings")
        .select("default_og_image_url")
        .eq("school_id", ctx.school.id)
        .maybeSingle(),
    ]);

    const references = findMediaUrlReferences(media.public_url, {
      homeSections: (homeRes.data ?? []) as Array<{
        internal_label: string;
        draft_config?: Record<string, unknown> | null;
        published_config?: Record<string, unknown> | null;
      }>,
      pages: (pagesRes.data ?? []) as Array<{
        title: string;
        slug: string;
        hero_banner_url?: string | null;
        seo_og_image_url?: string | null;
        content_json?: Record<string, unknown> | null;
        draft_content_json?: Record<string, unknown> | null;
      }>,
      posts: (postsRes.data ?? []) as Array<{
        title: string;
        cover_image_url?: string | null;
        content?: string | null;
        draft_content?: string | null;
      }>,
      defaultOgImageUrl: (settingsRes.data?.default_og_image_url as string | null) ?? null,
    });

    if (references.length > 0) {
      return {
        ok: false,
        error: `Esta imagem está em uso e não pode ser excluída (${references
          .slice(0, 3)
          .join("; ")}). Substitua ou remova o vínculo primeiro.`,
      };
    }

    const { error: deleteErr } = await supabase
      .from("website_media")
      .delete()
      .eq("id", mediaId)
      .eq("school_id", ctx.school.id);

    if (deleteErr) return { ok: false, error: deleteErr.message };

    if (media.storage_path) {
      const admin = createAdminSupabaseClient();
      await admin.storage.from("website-media").remove([media.storage_path]);
    }

    await supabase.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action: "WEBSITE_IMAGE_DELETED",
      entity_type: "website_media",
      entity_id: mediaId,
      previous_data: { title: media.title, storage_path: media.storage_path },
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { deleted: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao excluir imagem." };
  }
}
