"use server";

import { revalidatePath } from "next/cache";
import { CMS_PERMISSIONS } from "@/lib/cms/permissions";
import {
  saveCollaboratorCmsPermissionsSchema,
  savePublicationSettingsSchema,
  saveSeoSettingsSchema,
} from "@/lib/cms/seo-and-governance";
import { assertCmsActionPermission } from "@/lib/cms/server-permissions";
import {
  recordCmsContentVersion,
  recordCmsPublicationLog,
  revalidateAllWebsiteCmsPaths,
} from "@/lib/cms/versioning";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export async function saveCmsSeoSettingsAction(
  input: unknown
): Promise<ActionResult<{ saved: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.manage_seo");
    const parsed = saveSeoSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Configurações SEO inválidas." };
    }

    const supabase = await createServerSupabaseClient();
    const { data: prev } = await supabase
      .from("website_cms_settings")
      .select("*")
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    const payload = {
      school_id: ctx.school.id,
      default_seo_title: parsed.data.default_seo_title || null,
      default_seo_description: parsed.data.default_seo_description || null,
      default_og_image_url: parsed.data.default_og_image_url || null,
      robots_allow_indexing: parsed.data.robots_allow_indexing,
      updated_by: ctx.user.id,
    };

    const { error } = await supabase
      .from("website_cms_settings")
      .upsert(payload, { onConflict: "school_id" });

    if (error) return { ok: false, error: error.message };

    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "seo",
      entityId: null,
      entityTitle: "Configurações Globais de SEO e Indexação",
      changeType: "updated",
      previousData: (prev as Record<string, unknown> | null) ?? null,
      newData: payload as unknown as Record<string, unknown>,
      summary: `Indexação ${payload.robots_allow_indexing ? "habilitada" : "bloqueada (noindex)"}.`,
    });

    await recordCmsPublicationLog({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: "seo",
      entityId: null,
      entityTitle: "SEO Global & Robots/Sitemap",
      action: "published",
      newStatus: payload.robots_allow_indexing ? "indexable" : "noindex",
    });

    revalidateAllWebsiteCmsPaths();
    revalidatePath("/sitemap.xml");
    revalidatePath("/robots.txt");
    return { ok: true, data: { saved: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao salvar SEO." };
  }
}

export async function saveCmsPublicationSettingsAction(
  input: unknown
): Promise<ActionResult<{ require_approval_to_publish: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.approve");
    const parsed = savePublicationSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Configuração de publicação inválida." };
    }

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("website_cms_settings")
      .upsert(
        {
          school_id: ctx.school.id,
          require_approval_to_publish: parsed.data.require_approval_to_publish,
          updated_by: ctx.user.id,
        },
        { onConflict: "school_id" }
      );

    if (error) return { ok: false, error: error.message };

    await supabase.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action: "WEBSITE_CMS_APPROVAL_POLICY_UPDATED",
      entity_type: "website_cms_settings",
      new_data: { require_approval_to_publish: parsed.data.require_approval_to_publish },
    });

    revalidateAllWebsiteCmsPaths();
    return {
      ok: true,
      data: { require_approval_to_publish: parsed.data.require_approval_to_publish },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao atualizar fluxo de publicação.",
    };
  }
}

export async function triggerWebsiteCacheRevalidationAction(): Promise<
  ActionResult<{ revalidatedAt: string }>
> {
  try {
    await assertCmsActionPermission("website.publish");
    revalidateAllWebsiteCmsPaths();
    revalidatePath("/sitemap.xml");
    revalidatePath("/robots.txt");
    return { ok: true, data: { revalidatedAt: new Date().toISOString() } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao revalidar cache." };
  }
}

export async function resolvePendingCmsItemAction(input: {
  entityType: "home_section" | "page" | "post";
  entityId: string;
  decision: "approve_and_publish" | "return_to_draft";
  notes?: string;
}): Promise<ActionResult<{ resolved: boolean }>> {
  try {
    const ctx = await assertCmsActionPermission("website.approve");
    const supabase = await createServerSupabaseClient();
    const now = new Date().toISOString();

    if (input.entityType === "home_section") {
      const { data: sec } = await supabase
        .from("website_home_sections")
        .select("*")
        .eq("id", input.entityId)
        .eq("school_id", ctx.school.id)
        .maybeSingle();

      if (!sec) return { ok: false, error: "Bloco não encontrado." };

      if (input.decision === "approve_and_publish") {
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
      } else {
        await supabase
          .from("website_home_sections")
          .update({ status: "draft", updated_by: ctx.user.id })
          .eq("id", sec.id)
          .eq("school_id", ctx.school.id);
      }

      await recordCmsPublicationLog({
        schoolId: ctx.school.id,
        actorId: ctx.user.id,
        entityType: "home_section",
        entityId: sec.id,
        entityTitle: sec.internal_label,
        action: input.decision === "approve_and_publish" ? "approved" : "returned_to_draft",
        previousStatus: sec.status,
        newStatus: input.decision === "approve_and_publish" ? "published" : "draft",
        notes: input.notes ?? null,
      });
    } else if (input.entityType === "page") {
      const { data: page } = await supabase
        .from("website_pages")
        .select("*")
        .eq("id", input.entityId)
        .eq("school_id", ctx.school.id)
        .maybeSingle();

      if (!page) return { ok: false, error: "Página não encontrada." };

      if (input.decision === "approve_and_publish") {
        const nextContent =
          page.draft_content_json && Object.keys(page.draft_content_json).length > 0
            ? page.draft_content_json
            : page.content_json;
        await supabase
          .from("website_pages")
          .update({
            content_json: nextContent,
            status: "published",
            is_published: true,
            published_at: now,
            approved_by: ctx.user.id,
            approved_at: now,
            updated_by: ctx.user.id,
          })
          .eq("id", page.id)
          .eq("school_id", ctx.school.id);
      } else {
        await supabase
          .from("website_pages")
          .update({ status: "draft", updated_by: ctx.user.id })
          .eq("id", page.id)
          .eq("school_id", ctx.school.id);
      }

      await recordCmsPublicationLog({
        schoolId: ctx.school.id,
        actorId: ctx.user.id,
        entityType: "page",
        entityId: page.id,
        entityTitle: page.title,
        action: input.decision === "approve_and_publish" ? "approved" : "returned_to_draft",
        previousStatus: page.status,
        newStatus: input.decision === "approve_and_publish" ? "published" : "draft",
        notes: input.notes ?? null,
      });
    } else {
      const { data: post } = await supabase
        .from("website_posts")
        .select("*")
        .eq("id", input.entityId)
        .eq("school_id", ctx.school.id)
        .maybeSingle();

      if (!post) return { ok: false, error: "Artigo não encontrado." };

      if (input.decision === "approve_and_publish") {
        await supabase
          .from("website_posts")
          .update({
            content: post.draft_content || post.content,
            status: "published",
            published_at: post.published_at || now,
            approved_by: ctx.user.id,
            approved_at: now,
          })
          .eq("id", post.id)
          .eq("school_id", ctx.school.id);
      } else {
        await supabase
          .from("website_posts")
          .update({ status: "draft" })
          .eq("id", post.id)
          .eq("school_id", ctx.school.id);
      }

      await recordCmsPublicationLog({
        schoolId: ctx.school.id,
        actorId: ctx.user.id,
        entityType: "post",
        entityId: post.id,
        entityTitle: post.title,
        action: input.decision === "approve_and_publish" ? "approved" : "returned_to_draft",
        previousStatus: post.status,
        newStatus: input.decision === "approve_and_publish" ? "published" : "draft",
        notes: input.notes ?? null,
      });
    }

    revalidateAllWebsiteCmsPaths();
    revalidatePath("/sitemap.xml");
    return { ok: true, data: { resolved: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao processar aprovação." };
  }
}

export async function restoreGlobalCmsVersionAction(
  versionId: string
): Promise<ActionResult<{ restoredTitle: string }>> {
  try {
    const ctx = await assertCmsActionPermission("website.restore_versions");
    const supabase = await createServerSupabaseClient();

    const { data: version } = await supabase
      .from("website_content_versions")
      .select("*")
      .eq("id", versionId)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!version) return { ok: false, error: "Versão não encontrada." };

    const snap = (version.new_data ?? {}) as Record<string, unknown>;
    const now = new Date().toISOString();

    if (version.entity_type === "home_section") {
      if (version.entity_id) {
        const { data: current } = await supabase
          .from("website_home_sections")
          .select("*")
          .eq("id", version.entity_id)
          .eq("school_id", ctx.school.id)
          .maybeSingle();

        if (!current) {
          return { ok: false, error: "O bloco original foi removido e não pode ser restaurado diretamente." };
        }

        await supabase
          .from("website_home_sections")
          .update({
            draft_config: snap,
            published_config: snap,
            status: "published",
            published_at: now,
            updated_by: ctx.user.id,
          })
          .eq("id", current.id)
          .eq("school_id", ctx.school.id);
      } else if (Array.isArray(snap.sections)) {
        // Restauração de publicação completa da Home
        const list = snap.sections as Array<{
          id: string;
          internal_label?: string;
          is_visible?: boolean;
          display_order?: number;
          config?: Record<string, unknown>;
        }>;
        for (const item of list) {
          if (!item.id) continue;
          await supabase
            .from("website_home_sections")
            .update({
              ...(item.internal_label ? { internal_label: item.internal_label } : {}),
              ...(typeof item.is_visible === "boolean" ? { is_visible: item.is_visible } : {}),
              ...(typeof item.display_order === "number"
                ? { display_order: item.display_order }
                : {}),
              ...(item.config ? { draft_config: item.config, published_config: item.config } : {}),
              status: "published",
              published_at: now,
              updated_by: ctx.user.id,
            })
            .eq("id", item.id)
            .eq("school_id", ctx.school.id);
        }
      } else {
        return { ok: false, error: "Snapshot de bloco incompatível para restauração automática." };
      }
    } else if (version.entity_type === "page" && version.entity_id) {
      const restoredJson =
        (snap.content_json as Record<string, unknown> | undefined) ??
        (snap.draft_content_json as Record<string, unknown> | undefined) ??
        {};
      await supabase
        .from("website_pages")
        .update({
          ...(typeof snap.title === "string" ? { title: snap.title } : {}),
          ...(typeof snap.subtitle === "string" ? { subtitle: snap.subtitle } : {}),
          ...(typeof snap.hero_banner_url === "string"
            ? { hero_banner_url: snap.hero_banner_url }
            : {}),
          content_json: restoredJson,
          draft_content_json: restoredJson,
          updated_by: ctx.user.id,
        })
        .eq("id", version.entity_id)
        .eq("school_id", ctx.school.id);
    } else if (version.entity_type === "post" && version.entity_id) {
      await supabase
        .from("website_posts")
        .update({
          ...(typeof snap.title === "string" ? { title: snap.title } : {}),
          ...(typeof snap.subtitle === "string" ? { subtitle: snap.subtitle } : {}),
          ...(typeof snap.content === "string"
            ? { content: snap.content, draft_content: snap.content }
            : {}),
          ...(typeof snap.cover_image_url === "string"
            ? { cover_image_url: snap.cover_image_url }
            : {}),
        })
        .eq("id", version.entity_id)
        .eq("school_id", ctx.school.id);
    } else if (version.entity_type === "seo") {
      await supabase
        .from("website_cms_settings")
        .upsert(
          {
            school_id: ctx.school.id,
            default_seo_title:
              typeof snap.default_seo_title === "string" ? snap.default_seo_title : null,
            default_seo_description:
              typeof snap.default_seo_description === "string"
                ? snap.default_seo_description
                : null,
            default_og_image_url:
              typeof snap.default_og_image_url === "string" ? snap.default_og_image_url : null,
            robots_allow_indexing:
              typeof snap.robots_allow_indexing === "boolean" ? snap.robots_allow_indexing : true,
            updated_by: ctx.user.id,
          },
          { onConflict: "school_id" }
        );
    } else {
      return {
        ok: false,
        error: "Este tipo de registro é apenas informativo e não suporta restauração direta.",
      };
    }

    // Registra a restauração como nova versão sem apagar o histórico existente
    await recordCmsContentVersion({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: version.entity_type,
      entityId: version.entity_id,
      entityTitle: version.entity_title,
      changeType: "restored",
      previousStatus: null,
      newStatus: "restored",
      newData: snap,
      summary: `Restaurada versão v${version.version_number} de ${version.entity_title} sem apagar histórico.`,
    });

    await recordCmsPublicationLog({
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      entityType: version.entity_type,
      entityId: version.entity_id,
      entityTitle: version.entity_title,
      action: "restored",
      notes: `Restaurada versão v${version.version_number}`,
    });

    revalidateAllWebsiteCmsPaths();
    revalidatePath("/sitemap.xml");
    revalidatePath("/robots.txt");
    return { ok: true, data: { restoredTitle: version.entity_title } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao restaurar versão." };
  }
}

export async function updateCollaboratorCmsPermissionsAction(
  input: unknown
): Promise<ActionResult<{ updatedCount: number }>> {
  try {
    const ctx = await assertCmsActionPermission("website.approve");
    if (ctx.user.role !== "admin") {
      return {
        ok: false,
        error: "Somente Administradores podem alterar permissões individuais de colaboradores.",
      };
    }

    const parsed = saveCollaboratorCmsPermissionsSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Matriz de permissões inválida." };
    }

    const supabase = await createServerSupabaseClient();
    const { data: targetUser } = await supabase
      .from("users")
      .select("id, full_name, role")
      .eq("id", parsed.data.target_user_id)
      .eq("school_id", ctx.school.id)
      .maybeSingle();

    if (!targetUser) {
      return { ok: false, error: "Colaborador não encontrado nesta escola." };
    }

    const rows = CMS_PERMISSIONS.map((perm) => ({
      school_id: ctx.school.id,
      user_id: targetUser.id,
      permission_code: perm,
      granted: Boolean(parsed.data.grants[perm]),
    }));

    const { error } = await supabase
      .from("user_permissions")
      .upsert(rows, { onConflict: "school_id,user_id,permission_code" });

    if (error) return { ok: false, error: error.message };

    await supabase.from("audit_logs").insert({
      school_id: ctx.school.id,
      actor_id: ctx.user.id,
      action: "WEBSITE_CMS_USER_PERMISSIONS_UPDATED",
      entity_type: "user_permissions",
      entity_id: targetUser.id,
      new_data: { target_name: targetUser.full_name, grants: parsed.data.grants },
    });

    revalidateAllWebsiteCmsPaths();
    return { ok: true, data: { updatedCount: rows.length } };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao salvar permissões do colaborador.",
    };
  }
}
