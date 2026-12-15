import { z } from "zod";

export const updateNotificationTemplateSchema = z.object({
  id: z.string().uuid("Template inválido."),
  name: z.string().trim().min(3, "Informe o nome do template.").max(120),
  day_offset: z.coerce.number().int().min(-60).max(180).nullable().optional(),
  is_active: z.boolean(),
  subject: z.string().trim().max(180).nullable().optional(),
  body_template: z.string().trim().min(10, "A mensagem deve ter ao menos 10 caracteres.").max(2000),
  whatsapp_template_name: z.string().trim().max(100).nullable().optional(),
});

export const sendSchoolAnnouncementSchema = z.object({
  title: z.string().trim().min(3, "Informe o título do comunicado.").max(160),
  body: z.string().trim().min(10, "Escreva o conteúdo do comunicado.").max(3000),
  guardian_id: z.string().uuid().nullable().optional(),
  send_email: z.boolean().default(false),
  send_whatsapp: z.boolean().default(false),
});

export const updateGuardianPortalProfileSchema = z.object({
  phone: z.string().trim().max(30).nullable().optional(),
  whatsapp: z.string().trim().max(30).nullable().optional(),
  email: z
    .string()
    .trim()
    .email("Informe um e-mail válido.")
    .max(160)
    .or(z.literal(""))
    .nullable()
    .optional(),
  address: z.string().trim().max(300).nullable().optional(),
  allow_email_billing: z.boolean(),
  allow_whatsapp_billing: z.boolean(),
  allow_email_announcements: z.boolean(),
  allow_whatsapp_announcements: z.boolean(),
});

export const portalCreateOnlinePaymentSchema = z.object({
  charge_id: z.string().uuid("Cobrança inválida."),
  method: z.enum(["pix", "credit_card", "debit_card"]),
  installments: z.coerce.number().int().min(1).max(12).default(1),
});
