import "server-only";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function recordCmsContentVersion(params: {
  schoolId: string;
  actorId: string;
  entityType: "home_section" | "page" | "post" | "navigation" | "seo" | "course_showcase";
  entityId: string | null;
  entityTitle: string;
  changeType: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  previousData?: Record<string, unknown> | null;
  newData: Record<string, unknown>;
  summary?: string;
}) {
  const supabase = await createServerSupabaseClient();

  let nextVersion = 1;
  if (params.entityId) {
    const { data: latest } = await supabase
      .from("website_content_versions")
      .select("version_number")
      .eq("school_id", params.schoolId)
      .eq("entity_type", params.entityType)
      .eq("entity_id", params.entityId)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latest?.version_number) {
      nextVersion = Number(latest.version_number) + 1;
    }
  }

  await supabase.from("website_content_versions").insert({
    school_id: params.schoolId,
    entity_type: params.entityType,
    entity_id: params.entityId,
    entity_title: params.entityTitle,
    version_number: nextVersion,
    change_type: params.changeType,
    previous_status: params.previousStatus ?? null,
    new_status: params.newStatus ?? null,
    previous_data: params.previousData ?? null,
    new_data: params.newData,
    summary: params.summary ?? null,
    actor_id: params.actorId,
  });
}

export async function recordCmsPublicationLog(params: {
  schoolId: string;
  actorId: string;
  entityType: string;
  entityId: string | null;
  entityTitle: string;
  action: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  notes?: string | null;
}) {
  const supabase = await createServerSupabaseClient();
  await supabase.from("website_publication_logs").insert({
    school_id: params.schoolId,
    entity_type: params.entityType,
    entity_id: params.entityId,
    entity_title: params.entityTitle,
    action: params.action,
    previous_status: params.previousStatus ?? null,
    new_status: params.newStatus ?? null,
    notes: params.notes ?? null,
    actor_id: params.actorId,
  });
}

export function revalidateAllWebsiteCmsPaths() {
  revalidatePath("/", "layout");
  revalidatePath("/site", "layout");
  revalidatePath("/site/noticias", "layout");
  revalidatePath("/admin/website", "layout");
}
