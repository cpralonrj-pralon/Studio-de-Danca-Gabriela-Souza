import { CoursesShowcaseManager } from "@/components/cms/courses-showcase-manager";
import { PageHeader } from "@/components/layout/page-header";
import type { CmsMediaPickerItem } from "@/components/website/cms-image-field";
import type { CourseShowcaseItem } from "@/lib/cms/page-templates";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WebsiteCoursesCmsPage() {
  const ctx = await requireCmsPermission("website.view");
  const supabase = await createServerSupabaseClient();

  const [modalitiesRes, pageRes, mediaRes] = await Promise.all([
    supabase
      .from("modalities")
      .select("id, name, description, is_active")
      .eq("school_id", ctx.school.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("website_pages")
      .select("title, subtitle, hero_banner_url, content_json")
      .eq("school_id", ctx.school.id)
      .eq("slug", "modalidades")
      .maybeSingle(),
    supabase
      .from("website_media")
      .select("id, title, public_url, category, alt_text")
      .eq("school_id", ctx.school.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const modalities = (modalitiesRes.data ?? []) as Array<{
    id: string;
    name: string;
    description: string | null;
    is_active: boolean;
  }>;

  const pageJson = (pageRes.data?.content_json ?? {}) as { course_cards?: CourseShowcaseItem[] };
  const savedCards = Array.isArray(pageJson.course_cards) ? pageJson.course_cards : [];
  const savedByModality = new Map(savedCards.map((c) => [c.modality_id, c]));

  // Mescla cards salvos com novas modalidades cadastradas na escola
  const mergedCards: CourseShowcaseItem[] = [
    ...savedCards,
    ...modalities
      .filter((m) => !savedByModality.has(m.id))
      .map((m) => ({
        modality_id: m.id,
        custom_title: m.name,
        description:
          m.description || "Aulas estruturadas com foco em postura, musicalidade e evolução.",
        age_range: "Consulte turmas disponíveis",
        image_url: "",
        cta_label: "Quero experimentar",
        cta_href: "/site/aula-experimental",
        is_visible: true,
      })),
  ];

  const mediaLibrary = (!mediaRes.error ? (mediaRes.data ?? []) : []) as CmsMediaPickerItem[];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cursos e Modalidades no Website"
        description="Edite fotos, descrições, faixas etárias, ordem e chamadas para aula experimental exibidas em /site/modalidades."
      />

      <CoursesShowcaseManager
        initialTitle={pageRes.data?.title || "Cursos e Modalidades de Dança"}
        initialSubtitle={
          pageRes.data?.subtitle ||
          "Programas estruturados para crianças, jovens e adultos em todas as fases."
        }
        initialBanner={pageRes.data?.hero_banner_url || ""}
        initialCards={mergedCards}
        mediaLibrary={mediaLibrary}
        canEdit={ctx.can("website.edit_pages")}
      />
    </div>
  );
}
