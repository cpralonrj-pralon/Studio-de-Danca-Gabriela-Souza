export type WebsitePostStatus =
  | "draft"
  | "pending_approval"
  | "scheduled"
  | "published"
  | "archived";

export type LeadSource =
  | "trial_class"
  | "pre_enrollment"
  | "contact_form"
  | "whatsapp"
  | "instagram"
  | "manual";

export type LeadStatus =
  | "new"
  | "in_progress"
  | "trial_scheduled"
  | "trial_completed"
  | "converted"
  | "not_converted";

export interface WebsitePage {
  id: string;
  school_id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  hero_banner_url: string | null;
  content_json: Record<string, unknown>;
  draft_content_json?: Record<string, unknown> | null;
  template_key?: string | null;
  status?: "draft" | "pending_approval" | "published" | "archived";
  seo_title: string | null;
  seo_description: string | null;
  seo_og_image_url: string | null;
  allow_indexing?: boolean;
  is_published: boolean;
  published_at?: string | null;
  updated_at: string;
}

export interface WebsitePost {
  id: string;
  school_id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  excerpt: string | null;
  content: string;
  draft_content?: string | null;
  cover_image_url: string | null;
  featured_image_alt?: string | null;
  category: string;
  category_id?: string | null;
  author_name?: string | null;
  status: WebsitePostStatus;
  published_at: string | null;
  scheduled_for?: string | null;
  seo_title: string | null;
  seo_description: string | null;
  allow_indexing?: boolean;
  created_at: string;
  updated_at: string;
  tags?: Array<{ id: string; name: string; slug: string }>;
}

export interface WebsiteGallery {
  id: string;
  school_id: string;
  title: string;
  description: string | null;
  cover_image_url: string | null;
  display_order: number;
  is_published: boolean;
  created_at: string;
}

export interface WebsiteMedia {
  id: string;
  school_id: string;
  gallery_id: string | null;
  title: string;
  alt_text: string | null;
  media_type: "image" | "banner" | "video";
  storage_path: string | null;
  public_url: string;
  display_order: number;
  created_at: string;
}

export interface WebsiteLead {
  id: string;
  school_id: string;
  source: LeadSource;
  status: LeadStatus;
  student_name: string;
  student_age: number | null;
  guardian_name: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  modality_id: string | null;
  modality_interest_text: string | null;
  preferred_schedule: string | null;
  notes: string | null;
  trial_scheduled_at: string | null;
  converted_student_id: string | null;
  converted_guardian_id: string | null;
  converted_at: string | null;
  created_at: string;
  updated_at: string;
  modality_name?: string | null;
}

export interface LeadHistoryEntry {
  id: string;
  lead_id: string;
  previous_status: LeadStatus | null;
  new_status: LeadStatus;
  note: string | null;
  created_at: string;
}

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: "Novo",
  in_progress: "Em atendimento",
  trial_scheduled: "Aula experimental agendada",
  trial_completed: "Aula realizada",
  converted: "Convertido",
  not_converted: "Não convertido",
};

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  trial_class: "Aula Experimental",
  pre_enrollment: "Pré-matrícula",
  contact_form: "Contato do Site",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  manual: "Cadastro Manual",
};

export const POST_STATUS_LABELS: Record<WebsitePostStatus, string> = {
  draft: "Rascunho",
  pending_approval: "Aguardando aprovação",
  scheduled: "Agendado",
  published: "Publicado",
  archived: "Arquivado",
};
