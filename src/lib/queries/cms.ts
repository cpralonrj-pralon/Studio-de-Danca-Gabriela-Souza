import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  WebsiteBlogCategory,
  WebsiteBlogTag,
  WebsiteCmsSettings,
  WebsiteContentVersion,
  WebsiteHomeSection,
  WebsiteNavigationItem,
  WebsitePublicationLog,
} from "@/types/cms";
import type { WebsitePost } from "@/types/website";

export interface CmsDashboardSummary {
  enterpriseMigrationReady: boolean;
  publishedPagesCount: number;
  draftPagesCount: number;
  publishedPostsCount: number;
  draftPostsCount: number;
  scheduledPostsCount: number;
  pendingApprovalCount: number;
  homeSectionsCount: number;
  mediaFilesCount: number;
  navigationItemsCount: number;
  leadsCount: number;
  lastPublisherName: string | null;
  lastPublishedAt: string | null;
  recentVersions: WebsiteContentVersion[];
  recentLogs: WebsitePublicationLog[];
  settings: WebsiteCmsSettings | null;
}

function isMissingTableOrColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "42703" ||
    error.code === "PGRST205" ||
    Boolean(error.message?.includes("does not exist")) ||
    Boolean(error.message?.includes("Could not find the table"))
  );
}

export async function getCmsDashboardSummary(schoolId: string): Promise<CmsDashboardSummary> {
  const supabase = await createServerSupabaseClient();

  const [
    pagesRes,
    postsRes,
    homeRes,
    mediaRes,
    navRes,
    leadsRes,
    versionsRes,
    logsRes,
    settingsRes,
  ] = await Promise.all([
    supabase
      .from("website_pages")
      .select("id, is_published, status")
      .eq("school_id", schoolId),
    supabase
      .from("website_posts")
      .select("id, status, published_at")
      .eq("school_id", schoolId),
    supabase
      .from("website_home_sections")
      .select("id, status")
      .eq("school_id", schoolId),
    supabase
      .from("website_media")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId),
    supabase
      .from("website_navigation_items")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId),
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId),
    supabase
      .from("website_content_versions")
      .select("*, actor:users(full_name)")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("website_publication_logs")
      .select("*, actor:users(full_name)")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("website_cms_settings")
      .select("*")
      .eq("school_id", schoolId)
      .maybeSingle(),
  ]);

  const enterpriseMigrationReady =
    !isMissingTableOrColumn(homeRes.error) && !isMissingTableOrColumn(versionsRes.error);

  const pages = (!pagesRes.error ? pagesRes.data : []) as Array<{
    id: string;
    is_published: boolean;
    status?: string;
  }>;
  const posts = (!postsRes.error ? postsRes.data : []) as Array<{
    id: string;
    status: string;
    published_at: string | null;
  }>;
  const homeSections = (!homeRes.error ? homeRes.data : []) as Array<{
    id: string;
    status: string;
  }>;

  const publishedPagesCount = pages.filter((p) =>
    p.status ? p.status === "published" : p.is_published
  ).length;
  const draftPagesCount = pages.length - publishedPagesCount;

  const publishedPostsCount = posts.filter((p) => p.status === "published").length;
  const draftPostsCount = posts.filter((p) => p.status === "draft").length;
  const scheduledPostsCount = posts.filter((p) => p.status === "scheduled").length;

  const pendingApprovalCount =
    posts.filter((p) => p.status === "pending_approval").length +
    pages.filter((p) => p.status === "pending_approval").length +
    homeSections.filter((s) => s.status === "pending_approval").length;

  const recentVersions: WebsiteContentVersion[] = (
    !versionsRes.error
      ? ((versionsRes.data ?? []) as Array<
          WebsiteContentVersion & {
            actor?: { full_name?: string } | Array<{ full_name?: string }> | null;
          }
        >)
      : []
  ).map((v) => {
    const actorObj = Array.isArray(v.actor) ? v.actor[0] : v.actor;
    return { ...v, actor_name: actorObj?.full_name ?? "Sistema" };
  });

  const recentLogs: WebsitePublicationLog[] = (
    !logsRes.error
      ? ((logsRes.data ?? []) as Array<
          WebsitePublicationLog & {
            actor?: { full_name?: string } | Array<{ full_name?: string }> | null;
          }
        >)
      : []
  ).map((l) => {
    const actorObj = Array.isArray(l.actor) ? l.actor[0] : l.actor;
    return { ...l, actor_name: actorObj?.full_name ?? "Sistema" };
  });

  const lastPub = recentLogs.find((l) => l.action === "published") ?? recentLogs[0] ?? null;

  return {
    enterpriseMigrationReady,
    publishedPagesCount,
    draftPagesCount,
    publishedPostsCount,
    draftPostsCount,
    scheduledPostsCount,
    pendingApprovalCount,
    homeSectionsCount: homeSections.length,
    mediaFilesCount: mediaRes.count ?? 0,
    navigationItemsCount: !navRes.error ? (navRes.count ?? 0) : 0,
    leadsCount: leadsRes.count ?? 0,
    lastPublisherName: lastPub?.actor_name ?? null,
    lastPublishedAt: lastPub?.created_at ?? null,
    recentVersions,
    recentLogs,
    settings: !settingsRes.error ? ((settingsRes.data as WebsiteCmsSettings | null) ?? null) : null,
  };
}

export async function getHomeSectionsForAdmin(schoolId: string): Promise<{
  ready: boolean;
  sections: WebsiteHomeSection[];
}> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("website_home_sections")
    .select("*")
    .eq("school_id", schoolId)
    .order("display_order", { ascending: true });

  if (isMissingTableOrColumn(error)) {
    return { ready: false, sections: [] };
  }
  return { ready: true, sections: (data ?? []) as WebsiteHomeSection[] };
}

export async function getBlogCategoriesForAdmin(schoolId: string): Promise<WebsiteBlogCategory[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("website_blog_categories")
    .select("*")
    .eq("school_id", schoolId)
    .order("name", { ascending: true });

  if (error) return [];
  return (data ?? []) as WebsiteBlogCategory[];
}

export interface BlogAdminBundle {
  posts: Array<WebsitePost & { tag_ids: string[] }>;
  categories: WebsiteBlogCategory[];
  tags: WebsiteBlogTag[];
  versionsByPost: Record<string, WebsiteContentVersion[]>;
  requireApproval: boolean;
}

export async function getBlogAdminBundle(schoolId: string): Promise<BlogAdminBundle> {
  const supabase = await createServerSupabaseClient();
  const [postsRes, catsRes, tagsRes, postTagsRes, versionsRes, settingsRes] = await Promise.all([
    supabase
      .from("website_posts")
      .select("*")
      .eq("school_id", schoolId)
      .order("updated_at", { ascending: false })
      .limit(200),
    supabase
      .from("website_blog_categories")
      .select("*")
      .eq("school_id", schoolId)
      .order("name", { ascending: true }),
    supabase
      .from("website_blog_tags")
      .select("*")
      .eq("school_id", schoolId)
      .order("name", { ascending: true }),
    supabase
      .from("website_blog_post_tags")
      .select("post_id, tag_id")
      .eq("school_id", schoolId),
    supabase
      .from("website_content_versions")
      .select("*, actor:users(full_name)")
      .eq("school_id", schoolId)
      .eq("entity_type", "post")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("website_cms_settings")
      .select("require_approval_to_publish")
      .eq("school_id", schoolId)
      .maybeSingle(),
  ]);

  const tags = (!tagsRes.error ? (tagsRes.data ?? []) : []) as WebsiteBlogTag[];
  const tagMap = new Map(tags.map((t) => [t.id, t]));
  const tagIdsByPost = new Map<string, string[]>();
  if (!postTagsRes.error) {
    for (const row of postTagsRes.data ?? []) {
      const pid = row.post_id as string;
      const tid = row.tag_id as string;
      const existing = tagIdsByPost.get(pid) ?? [];
      existing.push(tid);
      tagIdsByPost.set(pid, existing);
    }
  }

  const posts = ((!postsRes.error ? (postsRes.data ?? []) : []) as WebsitePost[]).map((p) => {
    const tids = tagIdsByPost.get(p.id) ?? [];
    return {
      ...p,
      tag_ids: tids,
      tags: tids
        .map((id) => tagMap.get(id))
        .filter((t): t is WebsiteBlogTag => Boolean(t))
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug })),
    };
  });

  const versionsByPost: Record<string, WebsiteContentVersion[]> = {};
  if (!versionsRes.error) {
    for (const raw of (versionsRes.data ?? []) as Array<
      WebsiteContentVersion & {
        actor?: { full_name?: string } | Array<{ full_name?: string }> | null;
      }
    >) {
      if (!raw.entity_id) continue;
      const actorObj = Array.isArray(raw.actor) ? raw.actor[0] : raw.actor;
      const entry: WebsiteContentVersion = {
        ...raw,
        actor_name: actorObj?.full_name ?? "Sistema",
      };
      if (!versionsByPost[raw.entity_id]) versionsByPost[raw.entity_id] = [];
      versionsByPost[raw.entity_id].push(entry);
    }
  }

  return {
    posts,
    categories: (!catsRes.error ? (catsRes.data ?? []) : []) as WebsiteBlogCategory[],
    tags,
    versionsByPost,
    requireApproval: Boolean(settingsRes.data?.require_approval_to_publish),
  };
}

export async function getNavigationItemsForAdmin(schoolId: string): Promise<{
  ready: boolean;
  items: WebsiteNavigationItem[];
}> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("website_navigation_items")
    .select("*")
    .eq("school_id", schoolId)
    .order("location", { ascending: true })
    .order("display_order", { ascending: true });

  if (isMissingTableOrColumn(error)) {
    return { ready: false, items: [] };
  }
  return { ready: true, items: (data ?? []) as WebsiteNavigationItem[] };
}
