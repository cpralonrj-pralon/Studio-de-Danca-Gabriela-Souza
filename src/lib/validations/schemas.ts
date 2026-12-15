import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email("Informe um e-mail válido"),
  password: z.string().min(6, "A senha deve ter pelo menos 6 caracteres"),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email("Informe um e-mail válido"),
});

export const resetPasswordSchema = z
  .object({
    password: z.string().min(6, "A nova senha deve ter pelo menos 6 caracteres"),
    confirmPassword: z.string().min(6, "Confirme a nova senha"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "As senhas não conferem",
    path: ["confirmPassword"],
  });

export const eventSchema = z.object({
  name: z.string().trim().min(2, "Nome do espetáculo é obrigatório").max(160),
  school_display_name: z.string().trim().min(2, "Nome da escola é obrigatório").max(160),
  description: z.string().trim().max(2000).optional().nullable(),
  event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (AAAA-MM-DD)"),
  event_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Horário inválido (HH:MM)"),
  venue_id: z.string().uuid("Selecione um teatro válido"),
  venue_name_snapshot: z.string().trim().min(2, "Nome do teatro é obrigatório").max(160),
  venue_address_snapshot: z.string().trim().max(300).optional().nullable(),
  capacity: z.coerce.number().int().min(0, "Capacidade inválida"),
  status: z.enum(["draft", "preparing", "open", "closed", "completed", "cancelled"]),
  sales_open_at: z.string().optional().nullable(),
  sales_close_at: z.string().optional().nullable(),
});

export const venueSchema = z.object({
  name: z.string().trim().min(2, "Nome do teatro é obrigatório").max(160),
  address: z.string().trim().max(300).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  state: z.string().trim().max(40).optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  capacity: z.coerce.number().int().min(0),
});

export const floorSchema = z.object({
  venue_id: z.string().uuid(),
  name: z.string().trim().min(2, "Nome do piso é obrigatório").max(120),
  floor_number: z.coerce.number().int().min(1),
  description: z.string().trim().max(500).optional().nullable(),
  capacity: z.coerce.number().int().min(0),
  display_order: z.coerce.number().int().min(0),
  row_label_position: z.enum(["center", "sides"]).default("center"),
  top_barrier_label: z.string().trim().max(120).optional().nullable(),
  bottom_access_label: z.string().trim().max(120).optional().nullable(),
  side_exit_label: z.string().trim().max(120).optional().nullable(),
  partial_view_notice: z.string().trim().max(240).optional().nullable(),
});

export const sectorSchema = z.object({
  venue_floor_id: z.string().uuid(),
  name: z.string().trim().min(2, "Nome do setor é obrigatório").max(120),
  code: z.string().trim().min(1, "Código é obrigatório").max(20),
  placement: z.enum(["main", "left_wing", "right_wing"]).default("main"),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Cor inválida (hex #RRGGBB)"),
  default_price_cents: z.coerce.number().int().min(0),
  display_order: z.coerce.number().int().min(0).default(0),
  description: z.string().trim().max(400).optional().nullable(),
});

export const rowSchema = z.object({
  venue_floor_id: z.string().uuid(),
  sector_id: z.string().uuid().optional().nullable(),
  label: z.string().trim().min(1, "Identificação da fileira é obrigatória").max(16),
  display_order: z.coerce.number().int().min(0),
  visual_offset_x: z.coerce.number().int().min(-20).max(20).default(0),
  visual_offset_y: z.coerce.number().int().min(0).max(120).default(0),
  alignment: z.enum(["left", "center", "right"]).default("center"),
  has_central_aisle: z.boolean().default(true),
  row_notice: z.string().trim().max(200).optional().nullable(),
  aisle_positions: z
    .array(
      z.object({
        after_index: z.coerce.number().int().min(0),
        width_units: z.coerce.number().int().min(1).max(10).default(1),
        label: z.string().trim().max(80).optional(),
        kind: z.enum(["aisle", "obstacle", "entrance"]).default("aisle"),
      })
    )
    .default([]),
});

export const generateSeatsSchema = z.object({
  seating_row_id: z.string().uuid(),
  sector_id: z.string().uuid(),
  side: z.enum(["left", "right", "center"]).default("center"),
  quantity: z.coerce.number().int().min(1, "Mínimo 1 assento").max(80, "Máximo 80 por bloco"),
  start_number: z.coerce.number().int().min(1).default(1),
  step: z.coerce.number().int().refine((v) => v !== 0, "Passo não pode ser zero").default(1),
  seat_type: z
    .enum(["standard", "pcd", "companion", "obese", "restricted_view"])
    .default("standard"),
  is_blocked_default: z.boolean().default(false),
  replace_existing_side: z.boolean().default(false),
});

export const updateSeatSchema = z.object({
  seat_id: z.string().uuid(),
  seat_number: z.string().trim().min(1).max(12),
  sector_id: z.string().uuid(),
  side: z.enum(["left", "right", "center"]),
  seat_type: z.enum(["standard", "pcd", "companion", "obese", "restricted_view"]),
  is_blocked_default: z.boolean(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const createSaleSchema = z
  .object({
    event_id: z.string().uuid("Espetáculo inválido"),
    event_seat_ids: z
      .array(z.string().uuid())
      .min(1, "Selecione pelo menos um assento"),
    sale_type: z.enum(["box_office", "historical", "complimentary"]).default("box_office"),
    buyer_name: z.string().trim().max(160).optional().nullable(),
    buyer_phone: z.string().trim().max(40).optional().nullable(),
    buyer_email: z
      .string()
      .trim()
      .email("E-mail do comprador inválido")
      .optional()
      .or(z.literal(""))
      .nullable(),
    payment_method: z.enum([
      "cash",
      "pix",
      "debit_card",
      "credit_card",
      "complimentary",
      "other",
    ]),
    discount_cents: z.coerce.number().int().min(0).default(0),
    sold_at: z.string().optional().nullable(),
    complimentary_reason: z.string().trim().max(300).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    student_id: z.string().uuid().optional().nullable(),
    guardian_id: z.string().uuid().optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.sale_type === "box_office") {
      if (!data.buyer_name || data.buyer_name.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Informe o nome do comprador",
          path: ["buyer_name"],
        });
      }
      if (!data.buyer_phone || data.buyer_phone.trim().length < 8) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Informe o telefone do comprador",
          path: ["buyer_phone"],
        });
      }
    }
    if (data.sale_type === "complimentary" && data.payment_method !== "complimentary") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Cortesias devem usar a forma de pagamento Cortesia",
        path: ["payment_method"],
      });
    }
  });

export const cancelSaleSchema = z.object({
  sale_id: z.string().uuid(),
  reason: z.string().trim().min(3, "Informe o motivo do cancelamento").max(500),
});

export const customerSchema = z.object({
  full_name: z.string().trim().min(2, "Nome completo é obrigatório").max(160),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z
    .string()
    .trim()
    .email("E-mail inválido")
    .optional()
    .or(z.literal(""))
    .nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const schoolSettingsSchema = z.object({
  name: z.string().trim().min(2, "Nome da escola é obrigatório").max(160),
  system_name: z.string().trim().min(2, "Nome do sistema é obrigatório").max(80),
  document: z.string().trim().max(40).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email("E-mail inválido").optional().or(z.literal("")).nullable(),
  receipt_footer: z.string().trim().max(500).optional().nullable(),
  primary_color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Cor primária inválida (hex #RRGGBB)")
    .optional(),
  accent_color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Cor de destaque inválida (hex #RRGGBB)")
    .optional(),
  lgpd_dpo_email: z
    .string()
    .trim()
    .email("E-mail do encarregado LGPD inválido")
    .optional()
    .or(z.literal(""))
    .nullable(),
});

export const createUserSchema = z.object({
  full_name: z.string().trim().min(2, "Nome é obrigatório").max(160),
  email: z.string().trim().email("E-mail inválido"),
  password: z.string().min(6, "Senha inicial deve ter ao menos 6 caracteres"),
  role: z.enum([
    "admin",
    "secretary",
    "operator",
    "finance",
    "teacher",
    "communication",
    "guardian",
  ]),
});
