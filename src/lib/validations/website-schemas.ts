import { z } from "zod";

export const leadSourceSchema = z.enum([
  "trial_class",
  "pre_enrollment",
  "contact_form",
  "whatsapp",
  "instagram",
  "manual",
]);

export const leadStatusSchema = z.enum([
  "new",
  "in_progress",
  "trial_scheduled",
  "trial_completed",
  "converted",
  "not_converted",
]);

export const postStatusSchema = z.enum(["draft", "published", "archived"]);

export const publicLeadSubmissionSchema = z
  .object({
    source: z.enum(["trial_class", "pre_enrollment", "contact_form"]),
    student_name: z.string().trim().min(2, "Informe o nome completo.").max(140),
    student_age: z.coerce.number().int().min(1).max(100).nullable().optional(),
    guardian_name: z.string().trim().max(140).nullable().optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    whatsapp: z.string().trim().min(8, "Informe um WhatsApp ou telefone válido.").max(30),
    email: z
      .string()
      .trim()
      .email("Informe um e-mail válido.")
      .max(160)
      .or(z.literal(""))
      .nullable()
      .optional(),
    modality_id: z.string().uuid().nullable().optional(),
    modality_interest_text: z.string().trim().max(120).nullable().optional(),
    preferred_schedule: z.string().trim().max(160).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.student_age !== null &&
      data.student_age !== undefined &&
      data.student_age < 18 &&
      (!data.guardian_name || data.guardian_name.trim().length < 2)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["guardian_name"],
        message: "Para menores de 18 anos, informe o nome do responsável.",
      });
    }
  });

export const saveWebsitePageSchema = z.object({
  slug: z.string().trim().min(2).max(60),
  title: z.string().trim().min(2, "Informe o título da página.").max(180),
  subtitle: z.string().trim().max(300).nullable().optional(),
  hero_banner_url: z.string().trim().max(500).nullable().optional(),
  content_json: z.record(z.string(), z.unknown()).default({}),
  seo_title: z.string().trim().max(160).nullable().optional(),
  seo_description: z.string().trim().max(300).nullable().optional(),
  is_published: z.boolean().default(true),
});

export const saveWebsitePostSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(3, "Informe o título da notícia.").max(180),
  slug: z.string().trim().min(2).max(160).optional(),
  excerpt: z.string().trim().max(400).nullable().optional(),
  content: z.string().trim().min(15, "Escreva o conteúdo completo da notícia.").max(15000),
  cover_image_url: z.string().trim().max(500).nullable().optional(),
  category: z.string().trim().min(2).max(60).default("Novidades"),
  status: postStatusSchema.default("published"),
  seo_title: z.string().trim().max(160).nullable().optional(),
  seo_description: z.string().trim().max(300).nullable().optional(),
});

export const createWebsiteGallerySchema = z.object({
  title: z.string().trim().min(2, "Informe o nome da galeria.").max(140),
  description: z.string().trim().max(400).nullable().optional(),
  cover_image_url: z.string().trim().max(500).nullable().optional(),
  is_published: z.boolean().default(true),
});

export const addWebsiteMediaSchema = z.object({
  gallery_id: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2, "Informe o título da imagem.").max(140),
  alt_text: z.string().trim().max(240).nullable().optional(),
  media_type: z.enum(["image", "banner", "video"]).default("image"),
  public_url: z.string().trim().url("Informe uma URL válida (https://...).").max(600),
});

export const updateLeadStatusSchema = z.object({
  lead_id: z.string().uuid("Lead inválido."),
  status: leadStatusSchema,
  trial_scheduled_at: z.string().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export function slugifyText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}
