import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WebsiteHomeSection, WebsiteNavigationItem } from "@/types/cms";
import type {
  LeadHistoryEntry,
  WebsiteGallery,
  WebsiteLead,
  WebsiteMedia,
  WebsitePage,
  WebsitePost,
} from "@/types/website";

export interface PublicWebsiteBundle {
  school: {
    id: string;
    name: string;
    system_name: string;
    phone: string | null;
    email: string | null;
    primary_color: string | null;
    logo_url?: string | null;
  };
  pages: Record<string, WebsitePage>;
  modalities: Array<{
    id: string;
    name: string;
    description: string | null;
    color: string | null;
  }>;
  classes: Array<{
    id: string;
    name: string;
    modality_name: string;
    age_range: string | null;
    room: string | null;
    capacity: number;
    enrolled_count: number;
    status: string;
    teacher_name: string | null;
    schedules: Array<{ day_of_week: number; start_time: string; end_time: string }>;
  }>;
  teachers: Array<{
    id: string;
    full_name: string;
    specialties: string | null;
    bio: string | null;
  }>;
  events: Array<{
    id: string;
    title: string;
    description: string | null;
    event_date: string;
    event_time: string;
    venue_name_snapshot: string;
    venue_address_snapshot: string | null;
    status: string;
  }>;
  posts: WebsitePost[];
  galleries: Array<WebsiteGallery & { media: WebsiteMedia[] }>;
  homeSections: WebsiteHomeSection[];
  navigationItems: WebsiteNavigationItem[];
}

export interface WebsiteDashboardMetrics {
  totalLeads: number;
  trialClassLeads: number;
  preEnrollmentLeads: number;
  convertedLeads: number;
  conversionRatePercent: number;
}

export interface WebsiteAdminOverview {
  migrationReady: boolean;
  pages: WebsitePage[];
  posts: WebsitePost[];
  galleries: WebsiteGallery[];
  media: WebsiteMedia[];
  leads: WebsiteLead[];
  historyByLead: Record<string, LeadHistoryEntry[]>;
  modalities: Array<{ id: string; name: string }>;
  metrics: WebsiteDashboardMetrics;
}

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    Boolean(error.message?.includes("does not exist")) ||
    Boolean(error.message?.includes("Could not find the table"))
  );
}

export interface PublicSchoolIdentity {
  id: string;
  name: string;
  system_name: string;
  phone: string | null;
  email: string | null;
}

/**
 * Resolve deterministicamente qual escola ativa deve ser exibida no Website Público:
 * 1. Variável de ambiente PUBLIC_SCHOOL_ID / NEXT_PUBLIC_SCHOOL_ID (se configurada)
 * 2. Escola vinculada a um usuário administrador/equipe ativo (evita cair em escolas de teste órfãs)
 * 3. Fallback para a escola mais recente cadastrada.
 */
export async function resolvePublicSchool(): Promise<PublicSchoolIdentity | null> {
  const admin = createAdminSupabaseClient();
  const configuredSchoolId =
    process.env.PUBLIC_SCHOOL_ID?.trim() || process.env.NEXT_PUBLIC_SCHOOL_ID?.trim();

  if (configuredSchoolId) {
    const { data: configured } = await admin
      .from("schools")
      .select("id, name, system_name, phone, email")
      .eq("id", configuredSchoolId)
      .maybeSingle();
    if (configured) return configured as PublicSchoolIdentity;
  }

  const { data: activeStaff } = await admin
    .from("users")
    .select("school_id, role")
    .eq("is_active", true)
    .in("role", ["admin", "communication", "secretary", "financial"])
    .order("created_at", { ascending: true })
    .limit(10);

  const preferredStaff =
    (activeStaff ?? []).find((u) => u.role === "admin") ?? (activeStaff ?? [])[0];

  if (preferredStaff?.school_id) {
    const { data: activeSchool } = await admin
      .from("schools")
      .select("id, name, system_name, phone, email")
      .eq("id", preferredStaff.school_id)
      .maybeSingle();
    if (activeSchool) return activeSchool as PublicSchoolIdentity;
  }

  const { data: fallbackSchool } = await admin
    .from("schools")
    .select("id, name, system_name, phone, email")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return (fallbackSchool as PublicSchoolIdentity | null) ?? null;
}

/**
 * Carrega exclusivamente informações públicas e institucionais da escola para o Website.
 * NUNCA retorna dados privados de alunos, responsáveis, vendas, leads ou contatos pessoais de professores.
 */
export async function getPublicWebsiteData(): Promise<PublicWebsiteBundle | null> {
  const admin = createAdminSupabaseClient();
  const school = await resolvePublicSchool();
  if (!school) return null;

  const [
    settingsRes,
    pagesRes,
    modalitiesRes,
    classesRes,
    enrolledRes,
    teachersRes,
    eventsRes,
    postsRes,
    galleriesRes,
    mediaRes,
    homeSectionsRes,
    navRes,
  ] = await Promise.all([
    admin
      .from("school_settings")
      .select("primary_color, logo_url")
      .eq("school_id", school.id)
      .maybeSingle(),
    admin
      .from("website_pages")
      .select("*")
      .eq("school_id", school.id)
      .eq("is_published", true),
    admin
      .from("modalities")
      .select("id, name, description, color")
      .eq("school_id", school.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    admin
      .from("classes")
      .select(
        `
        id, name, age_range, room, capacity, status,
        modality:modalities(name),
        teacher:teachers(full_name),
        schedules:class_schedules(day_of_week, start_time, end_time)
      `
      )
      .eq("school_id", school.id)
      .in("status", ["active", "full"])
      .order("name", { ascending: true }),
    admin
      .from("class_students")
      .select("class_id")
      .eq("school_id", school.id)
      .eq("status", "active"),
    admin
      .from("teachers")
      .select("id, full_name, specialties, bio")
      .eq("school_id", school.id)
      .eq("is_active", true)
      .order("full_name", { ascending: true }),
    admin
      .from("events")
      .select(
        "id, title, description, event_date, event_time, venue_name_snapshot, venue_address_snapshot, status"
      )
      .eq("school_id", school.id)
      .in("status", ["preparing", "open", "closed", "completed"])
      .order("event_date", { ascending: true })
      .limit(20),
    admin
      .from("website_posts")
      .select("*")
      .eq("school_id", school.id)
      .in("status", ["published", "scheduled"])
      .order("published_at", { ascending: false })
      .limit(50),
    admin
      .from("website_galleries")
      .select("*")
      .eq("school_id", school.id)
      .eq("is_published", true)
      .order("display_order", { ascending: true }),
    admin
      .from("website_media")
      .select("*")
      .eq("school_id", school.id)
      .order("display_order", { ascending: true }),
    admin
      .from("website_home_sections")
      .select("*")
      .eq("school_id", school.id)
      .eq("is_visible", true)
      .not("published_at", "is", null)
      .order("display_order", { ascending: true }),
    admin
      .from("website_navigation_items")
      .select("*")
      .eq("school_id", school.id)
      .eq("is_visible", true)
      .order("display_order", { ascending: true }),
  ]);

  const pagesMap: Record<string, WebsitePage> = {};
  if (!pagesRes.error) {
    for (const p of (pagesRes.data ?? []) as WebsitePage[]) {
      pagesMap[p.slug] = p;
    }
  }

  const enrolledCountByClass = new Map<string, number>();
  for (const row of enrolledRes.data ?? []) {
    const cid = row.class_id as string;
    enrolledCountByClass.set(cid, (enrolledCountByClass.get(cid) ?? 0) + 1);
  }

  const classes = ((classesRes.data ?? []) as Array<{
    id: string;
    name: string;
    age_range: string | null;
    room: string | null;
    capacity: number;
    status: string;
    modality?: { name?: string } | Array<{ name?: string }> | null;
    teacher?: { full_name?: string } | Array<{ full_name?: string }> | null;
    schedules?: Array<{ day_of_week: number; start_time: string; end_time: string }>;
  }>).map((cls) => {
    const mod = Array.isArray(cls.modality) ? cls.modality[0] : cls.modality;
    const tch = Array.isArray(cls.teacher) ? cls.teacher[0] : cls.teacher;
    return {
      id: cls.id,
      name: cls.name,
      modality_name: mod?.name ?? "Dança",
      age_range: cls.age_range,
      room: cls.room,
      capacity: cls.capacity,
      enrolled_count: enrolledCountByClass.get(cls.id) ?? 0,
      status: cls.status,
      teacher_name: tch?.full_name ?? null,
      schedules: cls.schedules ?? [],
    };
  });

  const mediaList = (!mediaRes.error ? (mediaRes.data ?? []) : []) as WebsiteMedia[];
  const galleries = ((!galleriesRes.error ? (galleriesRes.data ?? []) : []) as WebsiteGallery[]).map(
    (g) => ({
      ...g,
      media: mediaList.filter((m) => m.gallery_id === g.id),
    })
  );

  const nowMs = Date.now();
  const visiblePosts = (
    !postsRes.error ? ((postsRes.data ?? []) as WebsitePost[]) : []
  ).filter((p) => {
    if (p.status === "published") return true;
    if (p.status === "scheduled" && p.scheduled_for) {
      const schedMs = new Date(p.scheduled_for).getTime();
      return !Number.isNaN(schedMs) && schedMs <= nowMs;
    }
    return false;
  });

  // Carrega tags dos posts visíveis (degradação graciosa se tabelas ainda não existirem)
  if (visiblePosts.length > 0) {
    const postIds = visiblePosts.map((p) => p.id);
    const [ptRes, tagsRes] = await Promise.all([
      admin
        .from("website_blog_post_tags")
        .select("post_id, tag_id")
        .eq("school_id", school.id)
        .in("post_id", postIds),
      admin
        .from("website_blog_tags")
        .select("id, name, slug")
        .eq("school_id", school.id),
    ]);
    if (!ptRes.error && !tagsRes.error) {
      const tagMap = new Map(
        ((tagsRes.data ?? []) as Array<{ id: string; name: string; slug: string }>).map((t) => [
          t.id,
          t,
        ])
      );
      const byPost = new Map<string, Array<{ id: string; name: string; slug: string }>>();
      for (const row of ptRes.data ?? []) {
        const tag = tagMap.get(row.tag_id as string);
        if (!tag) continue;
        const list = byPost.get(row.post_id as string) ?? [];
        list.push(tag);
        byPost.set(row.post_id as string, list);
      }
      for (const p of visiblePosts) {
        p.tags = byPost.get(p.id) ?? [];
      }
    }
  }

  return {
    school: {
      id: school.id,
      name: school.name,
      system_name: school.system_name,
      phone: school.phone,
      email: school.email,
      primary_color: (settingsRes.data?.primary_color as string | null) ?? null,
      logo_url: (settingsRes.data?.logo_url as string | null) ?? "/images/school-logo.jpg",
    },
    pages: pagesMap,
    modalities: (modalitiesRes.data ?? []) as PublicWebsiteBundle["modalities"],
    classes,
    teachers: (teachersRes.data ?? []) as PublicWebsiteBundle["teachers"],
    events: (eventsRes.data ?? []) as PublicWebsiteBundle["events"],
    posts: visiblePosts,
    galleries,
    homeSections: (!homeSectionsRes.error ? (homeSectionsRes.data ?? []) : []) as WebsiteHomeSection[],
    navigationItems: (!navRes.error ? (navRes.data ?? []) : []) as WebsiteNavigationItem[],
  };
}

export async function getPublicPostBySlug(slug: string): Promise<{
  school: PublicWebsiteBundle["school"];
  post: WebsitePost;
  relatedPosts: WebsitePost[];
} | null> {
  const admin = createAdminSupabaseClient();
  const school = await resolvePublicSchool();
  if (!school) return null;

  const { data: rawPost } = await admin
    .from("website_posts")
    .select("*")
    .eq("school_id", school.id)
    .eq("slug", slug)
    .in("status", ["published", "scheduled"])
    .maybeSingle();

  if (!rawPost) return null;

  const post = rawPost as WebsitePost;
  if (post.status === "scheduled") {
    const schedMs = post.scheduled_for ? new Date(post.scheduled_for).getTime() : NaN;
    if (Number.isNaN(schedMs) || schedMs > Date.now()) {
      return null;
    }
  }

  const [ptRes, tagsRes, relatedRes] = await Promise.all([
    admin
      .from("website_blog_post_tags")
      .select("tag_id")
      .eq("school_id", school.id)
      .eq("post_id", post.id),
    admin.from("website_blog_tags").select("id, name, slug").eq("school_id", school.id),
    admin
      .from("website_posts")
      .select("*")
      .eq("school_id", school.id)
      .eq("status", "published")
      .neq("id", post.id)
      .order("published_at", { ascending: false })
      .limit(3),
  ]);

  if (!ptRes.error && !tagsRes.error) {
    const tagMap = new Map(
      ((tagsRes.data ?? []) as Array<{ id: string; name: string; slug: string }>).map((t) => [
        t.id,
        t,
      ])
    );
    post.tags = (ptRes.data ?? [])
      .map((r) => tagMap.get(r.tag_id as string))
      .filter((t): t is { id: string; name: string; slug: string } => Boolean(t));
  }

  return {
    school: { ...school, primary_color: null },
    post,
    relatedPosts: (!relatedRes.error ? (relatedRes.data ?? []) : []) as WebsitePost[],
  };
}

export async function getPublicPageBySlug(slug: string): Promise<{
  school: PublicWebsiteBundle["school"];
  page: WebsitePage;
} | null> {
  const admin = createAdminSupabaseClient();
  const school = await resolvePublicSchool();
  if (!school) return null;

  const { data: page } = await admin
    .from("website_pages")
    .select("*")
    .eq("school_id", school.id)
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle();

  if (!page) return null;

  return {
    school: { ...school, primary_color: null },
    page: page as WebsitePage,
  };
}

export async function getWebsiteDashboardMetrics(
  schoolId: string
): Promise<WebsiteDashboardMetrics> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("leads")
    .select("source, status")
    .eq("school_id", schoolId);

  if (error || !data) {
    return {
      totalLeads: 0,
      trialClassLeads: 0,
      preEnrollmentLeads: 0,
      convertedLeads: 0,
      conversionRatePercent: 0,
    };
  }

  const totalLeads = data.length;
  const trialClassLeads = data.filter(
    (l) => l.source === "trial_class" || l.status === "trial_scheduled" || l.status === "trial_completed"
  ).length;
  const preEnrollmentLeads = data.filter((l) => l.source === "pre_enrollment").length;
  const convertedLeads = data.filter((l) => l.status === "converted").length;
  const conversionRatePercent =
    totalLeads > 0 ? Math.round((convertedLeads / totalLeads) * 1000) / 10 : 0;

  return {
    totalLeads,
    trialClassLeads,
    preEnrollmentLeads,
    convertedLeads,
    conversionRatePercent,
  };
}

export async function getWebsiteAdminOverview(schoolId: string): Promise<WebsiteAdminOverview> {
  const supabase = await createServerSupabaseClient();

  const [pagesRes, postsRes, galleriesRes, mediaRes, leadsRes, historyRes, modalitiesRes] =
    await Promise.all([
      supabase
        .from("website_pages")
        .select("*")
        .eq("school_id", schoolId)
        .order("slug", { ascending: true }),
      supabase
        .from("website_posts")
        .select("*")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("website_galleries")
        .select("*")
        .eq("school_id", schoolId)
        .order("display_order", { ascending: true }),
      supabase
        .from("website_media")
        .select("*")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("leads")
        .select("*, modality:modalities(name)")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("lead_history")
        .select("id, lead_id, previous_status, new_status, note, created_at")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false })
        .limit(300),
      supabase
        .from("modalities")
        .select("id, name")
        .eq("school_id", schoolId)
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

  if (isMissingTable(pagesRes.error) || isMissingTable(leadsRes.error)) {
    return {
      migrationReady: false,
      pages: [],
      posts: [],
      galleries: [],
      media: [],
      leads: [],
      historyByLead: {},
      modalities: [],
      metrics: {
        totalLeads: 0,
        trialClassLeads: 0,
        preEnrollmentLeads: 0,
        convertedLeads: 0,
        conversionRatePercent: 0,
      },
    };
  }

  const leads = ((leadsRes.data ?? []) as Array<
    WebsiteLead & { modality?: { name?: string } | Array<{ name?: string }> | null }
  >).map((l) => {
    const mod = Array.isArray(l.modality) ? l.modality[0] : l.modality;
    return { ...l, modality_name: mod?.name ?? l.modality_interest_text ?? null };
  });

  const historyByLead: Record<string, LeadHistoryEntry[]> = {};
  for (const h of (historyRes.data ?? []) as LeadHistoryEntry[]) {
    if (!historyByLead[h.lead_id]) historyByLead[h.lead_id] = [];
    historyByLead[h.lead_id].push(h);
  }

  const totalLeads = leads.length;
  const trialClassLeads = leads.filter(
    (l) => l.source === "trial_class" || l.status === "trial_scheduled" || l.status === "trial_completed"
  ).length;
  const preEnrollmentLeads = leads.filter((l) => l.source === "pre_enrollment").length;
  const convertedLeads = leads.filter((l) => l.status === "converted").length;

  return {
    migrationReady: true,
    pages: (pagesRes.data ?? []) as WebsitePage[],
    posts: (postsRes.data ?? []) as WebsitePost[],
    galleries: (galleriesRes.data ?? []) as WebsiteGallery[],
    media: (mediaRes.data ?? []) as WebsiteMedia[],
    leads,
    historyByLead,
    modalities: (modalitiesRes.data ?? []) as Array<{ id: string; name: string }>,
    metrics: {
      totalLeads,
      trialClassLeads,
      preEnrollmentLeads,
      convertedLeads,
      conversionRatePercent:
        totalLeads > 0 ? Math.round((convertedLeads / totalLeads) * 1000) / 10 : 0,
    },
  };
}
