"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { hasPermission } from "@/lib/auth/permissions";
import { requireAuthenticatedContext, requirePermission } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { resolvePublicSchool } from "@/lib/queries/website";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  addWebsiteMediaSchema,
  createWebsiteGallerySchema,
  publicLeadSubmissionSchema,
  saveWebsitePageSchema,
  saveWebsitePostSchema,
  slugifyText,
  updateLeadStatusSchema,
} from "@/lib/validations/website-schemas";

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

function revalidateWebsitePaths() {
  revalidatePath("/");
  revalidatePath("/site");
  revalidatePath("/site/sobre");
  revalidatePath("/site/modalidades");
  revalidatePath("/site/turmas");
  revalidatePath("/site/professores");
  revalidatePath("/site/galeria");
  revalidatePath("/site/espetaculos");
  revalidatePath("/site/noticias");
  revalidatePath("/site/contato");
  revalidatePath("/admin/website");
  revalidatePath("/admin/dashboard");
}

/**
 * Captação pública de leads (Aula Experimental, Pré-matrícula e Contato) com rate limiting
 * e prevenção contra envio duplicado recente.
 */
export async function submitPublicLeadAction(
  input: unknown
): Promise<ActionResult<{ leadId: string; deduplicated: boolean }>> {
  const hdrs = await headers();
  const ip = hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() || hdrs.get("x-real-ip") || "anon";
  const rl = await checkRateLimit(`public-lead:${ip}`, 10, 10 * 60_000);
  if (!rl.allowed) {
    return {
      ok: false,
      error: "Muitas solicitações em pouco tempo. Aguarde alguns minutos e tente novamente.",
    };
  }

  const parsed = publicLeadSubmissionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados do formulário inválidos." };
  }

  const admin = createAdminSupabaseClient();
  const school = await resolvePublicSchool();

  if (!school) {
    return { ok: false, error: "Escola não configurada." };
  }

  const d = parsed.data;
  const cleanDigits = d.whatsapp.replace(/\D/g, "");
  const since24h = new Date(Date.now() - 24 * 60 * 60_000).toISOString();

  // Evita cadastros duplicados recentes do mesmo interessado
  const { data: recentLeads } = await admin
    .from("leads")
    .select("id, student_name, whatsapp")
    .eq("school_id", school.id)
    .gte("created_at", since24h)
    .limit(50);

  const duplicate = (recentLeads ?? []).find(
    (l) =>
      String(l.student_name).trim().toLowerCase() === d.student_name.trim().toLowerCase() &&
      String(l.whatsapp ?? "").replace(/\D/g, "") === cleanDigits
  );

  if (duplicate) {
    return {
      ok: true,
      data: { leadId: duplicate.id as string, deduplicated: true },
    };
  }

  const { data: inserted, error } = await admin
    .from("leads")
    .insert({
      school_id: school.id,
      source: d.source,
      status: "new",
      student_name: d.student_name,
      student_age: d.student_age ?? null,
      guardian_name: d.guardian_name || null,
      phone: d.phone || d.whatsapp,
      whatsapp: d.whatsapp,
      email: d.email || null,
      modality_id: d.modality_id || null,
      modality_interest_text: d.modality_interest_text || null,
      preferred_schedule: d.preferred_schedule || null,
      notes: d.notes || null,
    })
    .select("id")
    .single();

  if (error) {
    return { ok: false, error: "Não foi possível registrar sua solicitação. Tente novamente." };
  }

  await admin.from("lead_history").insert({
    school_id: school.id,
    lead_id: inserted.id,
    previous_status: null,
    new_status: "new",
    note: `Lead recebido pelo Website (${d.source}).`,
  });

  revalidatePath("/admin/website");
  revalidatePath("/admin/dashboard");
  return { ok: true, data: { leadId: inserted.id as string, deduplicated: false } };
}

export async function saveWebsitePageAction(input: unknown): Promise<ActionResult<{ slug: string }>> {
  const { user, school } = await requirePermission("website:manage");
  const parsed = saveWebsitePageSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados da página inválidos." };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("website_pages").upsert(
    {
      school_id: school.id,
      slug: parsed.data.slug,
      title: parsed.data.title,
      subtitle: parsed.data.subtitle ?? null,
      hero_banner_url: parsed.data.hero_banner_url ?? null,
      content_json: parsed.data.content_json,
      seo_title: parsed.data.seo_title ?? null,
      seo_description: parsed.data.seo_description ?? null,
      is_published: parsed.data.is_published,
      updated_by: user.id,
    },
    { onConflict: "school_id,slug" }
  );

  if (error) {
    return { ok: false, error: `Erro ao salvar página: ${error.message}` };
  }

  await supabase.from("audit_logs").insert({
    school_id: school.id,
    actor_id: user.id,
    action: "WEBSITE_PAGE_UPDATED",
    entity_type: "website_pages",
    new_data: { slug: parsed.data.slug, title: parsed.data.title },
  });

  revalidateWebsitePaths();
  return { ok: true, data: { slug: parsed.data.slug } };
}

export async function saveWebsitePostAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const { user, school } = await requirePermission("website:manage");
  const parsed = saveWebsitePostSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados da notícia inválidos." };
  }

  const d = parsed.data;
  const slug = slugifyText(d.slug || d.title) || `post-${Date.now()}`;
  const supabase = await createServerSupabaseClient();

  if (d.id) {
    const { error } = await supabase
      .from("website_posts")
      .update({
        title: d.title,
        slug,
        excerpt: d.excerpt ?? null,
        content: d.content,
        cover_image_url: d.cover_image_url ?? null,
        category: d.category,
        status: d.status,
        published_at: d.status === "published" ? new Date().toISOString() : null,
        seo_title: d.seo_title ?? null,
        seo_description: d.seo_description ?? null,
      })
      .eq("id", d.id)
      .eq("school_id", school.id);

    if (error) return { ok: false, error: `Erro ao atualizar notícia: ${error.message}` };
    revalidateWebsitePaths();
    return { ok: true, data: { id: d.id } };
  }

  const { data: created, error } = await supabase
    .from("website_posts")
    .insert({
      school_id: school.id,
      title: d.title,
      slug,
      excerpt: d.excerpt ?? null,
      content: d.content,
      cover_image_url: d.cover_image_url ?? null,
      category: d.category,
      status: d.status,
      published_at: d.status === "published" ? new Date().toISOString() : null,
      seo_title: d.seo_title ?? null,
      seo_description: d.seo_description ?? null,
      author_id: user.id,
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: `Erro ao criar notícia: ${error.message}` };
  revalidateWebsitePaths();
  return { ok: true, data: { id: created.id as string } };
}

export async function deleteWebsitePostAction(postId: string): Promise<ActionResult<{ deleted: boolean }>> {
  const { school } = await requirePermission("website:manage");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("website_posts")
    .delete()
    .eq("id", postId)
    .eq("school_id", school.id);
  if (error) return { ok: false, error: error.message };
  revalidateWebsitePaths();
  return { ok: true, data: { deleted: true } };
}

export async function toggleWebsitePostStatusAction(
  postId: string,
  nextStatus: "published" | "draft"
): Promise<ActionResult<{ status: string }>> {
  const { school } = await requirePermission("website:manage");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("website_posts")
    .update({
      status: nextStatus,
      published_at: nextStatus === "published" ? new Date().toISOString() : null,
    })
    .eq("id", postId)
    .eq("school_id", school.id);
  if (error) return { ok: false, error: error.message };
  revalidateWebsitePaths();
  return { ok: true, data: { status: nextStatus } };
}

export async function createWebsiteGalleryAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const { school } = await requirePermission("website:manage");
  const parsed = createWebsiteGallerySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados da galeria inválidos." };
  }
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("website_galleries")
    .insert({
      school_id: school.id,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      cover_image_url: parsed.data.cover_image_url ?? null,
      is_published: parsed.data.is_published,
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: error.message };
  revalidateWebsitePaths();
  return { ok: true, data: { id: data.id as string } };
}

export async function addWebsiteMediaAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const { user, school } = await requirePermission("website:manage");
  const parsed = addWebsiteMediaSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados da mídia inválidos." };
  }
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("website_media")
    .insert({
      school_id: school.id,
      gallery_id: parsed.data.gallery_id ?? null,
      title: parsed.data.title,
      alt_text: parsed.data.alt_text ?? parsed.data.title,
      media_type: parsed.data.media_type,
      public_url: parsed.data.public_url,
      uploaded_by: user.id,
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: error.message };
  revalidateWebsitePaths();
  return { ok: true, data: { id: data.id as string } };
}

export async function deleteWebsiteMediaAction(mediaId: string): Promise<ActionResult<{ deleted: boolean }>> {
  const { school } = await requirePermission("website:manage");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("website_media")
    .delete()
    .eq("id", mediaId)
    .eq("school_id", school.id);
  if (error) return { ok: false, error: error.message };
  revalidateWebsitePaths();
  return { ok: true, data: { deleted: true } };
}

export async function updateLeadStatusAction(input: unknown): Promise<ActionResult<{ updated: boolean }>> {
  const ctx = await requireAuthenticatedContext();
  const allowed =
    hasPermission(ctx.user.role, "website:manage") ||
    hasPermission(ctx.user.role, "students:manage");
  if (!allowed) {
    return { ok: false, error: "Sem permissão para atualizar status de leads." };
  }

  const parsed = updateLeadStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await createServerSupabaseClient();
  const { data: current } = await supabase
    .from("leads")
    .select("id, status")
    .eq("id", parsed.data.lead_id)
    .eq("school_id", ctx.school.id)
    .maybeSingle();

  if (!current) return { ok: false, error: "Lead não encontrado." };

  const { error } = await supabase
    .from("leads")
    .update({
      status: parsed.data.status,
      trial_scheduled_at: parsed.data.trial_scheduled_at || null,
    })
    .eq("id", parsed.data.lead_id)
    .eq("school_id", ctx.school.id);

  if (error) return { ok: false, error: error.message };

  await supabase.from("lead_history").insert({
    school_id: ctx.school.id,
    lead_id: parsed.data.lead_id,
    previous_status: current.status,
    new_status: parsed.data.status,
    note: parsed.data.note || null,
    actor_id: ctx.user.id,
  });

  revalidateWebsitePaths();
  return { ok: true, data: { updated: true } };
}

export async function convertLeadToStudentAction(
  leadId: string,
  note?: string
): Promise<
  ActionResult<{
    student_id: string;
    guardian_id: string | null;
    reused_student: boolean;
    reused_guardian: boolean;
  }>
> {
  await requirePermission("students:manage");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("convert_lead_to_student", {
    p_lead_id: leadId,
    p_note: note ?? null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateWebsitePaths();
  revalidatePath("/admin/alunos");
  revalidatePath("/admin/responsaveis");

  const res = (data ?? {}) as {
    student_id: string;
    guardian_id: string | null;
    reused_student: boolean;
    reused_guardian: boolean;
  };
  return { ok: true, data: res };
}
