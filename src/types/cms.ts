export type CmsPageStatus = "draft" | "pending_approval" | "published" | "archived";

export type CmsPostStatus =
  | "draft"
  | "pending_approval"
  | "scheduled"
  | "published"
  | "archived";

export type CmsHomeSectionType =
  | "hero"
  | "comparison"
  | "modalities"
  | "about_split"
  | "courses"
  | "teachers"
  | "testimonials"
  | "events"
  | "gallery"
  | "schedule"
  | "contact"
  | "cta_final";

export interface WebsiteHomeSection {
  id: string;
  school_id: string;
  section_type: CmsHomeSectionType;
  internal_label: string;
  is_visible: boolean;
  display_order: number;
  status: CmsPageStatus;
  draft_config: Record<string, unknown>;
  published_config: Record<string, unknown>;
  updated_by: string | null;
  published_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WebsiteBlogCategory {
  id: string;
  school_id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string | null;
  created_at: string;
}

export interface WebsiteBlogTag {
  id: string;
  school_id: string;
  name: string;
  slug: string;
  created_at: string;
}

export interface WebsiteNavigationItem {
  id: string;
  school_id: string;
  location: "header" | "footer";
  parent_id: string | null;
  label: string;
  href: string;
  is_external: boolean;
  open_in_new_tab: boolean;
  is_visible: boolean;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export interface WebsiteContentVersion {
  id: string;
  school_id: string;
  entity_type: "home_section" | "page" | "post" | "navigation" | "seo" | "course_showcase";
  entity_id: string | null;
  entity_title: string;
  version_number: number;
  change_type: string;
  previous_status: string | null;
  new_status: string | null;
  previous_data: Record<string, unknown> | null;
  new_data: Record<string, unknown>;
  summary: string | null;
  actor_id: string | null;
  actor_name?: string | null;
  created_at: string;
}

export interface WebsitePublicationLog {
  id: string;
  school_id: string;
  entity_type: string;
  entity_id: string | null;
  entity_title: string;
  action: string;
  previous_status: string | null;
  new_status: string | null;
  notes: string | null;
  actor_id: string | null;
  actor_name?: string | null;
  created_at: string;
}

export interface WebsiteCmsSettings {
  school_id: string;
  require_approval_to_publish: boolean;
  default_seo_title: string | null;
  default_seo_description: string | null;
  default_og_image_url: string | null;
  robots_allow_indexing: boolean;
  updated_by: string | null;
  updated_at: string;
}

export const CMS_HOME_SECTION_LABELS: Record<CmsHomeSectionType, string> = {
  hero: "Destaque Principal (Hero)",
  comparison: "Diferenciação da Escola",
  modalities: "Modalidades em Destaque",
  about_split: "Sobre a Escola",
  courses: "Cursos",
  teachers: "Professores",
  testimonials: "Depoimentos",
  events: "Eventos e Espetáculos",
  gallery: "Comunidade e Galeria",
  schedule: "Grade de Horários",
  contact: "Contato e Localização",
  cta_final: "Chamada Final para Matrícula",
};

export const CMS_POST_STATUS_LABELS: Record<CmsPostStatus, string> = {
  draft: "Rascunho",
  pending_approval: "Aguardando aprovação",
  scheduled: "Agendado",
  published: "Publicado",
  archived: "Arquivado",
};

export const CMS_PAGE_STATUS_LABELS: Record<CmsPageStatus, string> = {
  draft: "Rascunho",
  pending_approval: "Aguardando aprovação",
  published: "Publicado",
  archived: "Arquivado",
};
