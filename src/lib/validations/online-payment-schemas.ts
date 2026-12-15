import { z } from "zod";

export const onlineProviderSchema = z.enum(["asaas", "pagarme", "mercado_pago", "stripe"]);
export const onlineEnvironmentSchema = z.enum(["sandbox", "production"]);
export const onlineMethodSchema = z.enum(["pix", "credit_card", "debit_card"]);

export const saveProviderConfigSchema = z.object({
  provider: onlineProviderSchema,
  environment: onlineEnvironmentSchema,
  is_active: z.boolean(),
  pix_enabled: z.boolean(),
  credit_card_enabled: z.boolean(),
  debit_card_enabled: z.boolean(),
  pix_expiration_minutes: z.coerce.number().int().min(15).max(43200),
  max_installments: z.coerce.number().int().min(1).max(12),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const createOnlineChargeSchema = z.object({
  charge_id: z.string().uuid("Cobrança inválida."),
  method: onlineMethodSchema,
  installments: z.coerce.number().int().min(1).max(12).default(1),
  provider: onlineProviderSchema.optional(),
});

export const refundOnlineTransactionSchema = z.object({
  transaction_id: z.string().uuid("Transação inválida."),
  reason: z.string().trim().min(3, "Informe o motivo do estorno (mínimo 3 caracteres).").max(400),
  amount_cents: z.coerce.number().int().positive().optional(),
});
