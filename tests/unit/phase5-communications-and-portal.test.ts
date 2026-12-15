import { afterEach, describe, expect, it, vi } from "vitest";
import { canAccessRoute } from "@/lib/auth/permissions";
import {
  buildBillingRuleDedupKey,
  diffCalendarDays,
  evaluateBillingRuleForCharge,
  isChannelAllowedByPreferences,
  renderNotificationTemplate,
} from "@/lib/notifications/template-renderer";
import {
  checkWhatsAppConnectionStatus,
  getWhatsAppRuntimeStatus,
  normalizeBrazilWhatsAppNumber,
  normalizeEvolutionBaseUrl,
  sendOfficialWhatsAppMessage,
} from "@/lib/notifications/whatsapp-provider";
import {
  sendSchoolAnnouncementSchema,
  updateGuardianPortalProfileSchema,
} from "@/lib/validations/communications-schemas";
import type { CommunicationPreference, NotificationTemplate } from "@/types/communications";

const WA_BACKUP = {
  WHATSAPP_CLOUD_API_TOKEN: process.env.WHATSAPP_CLOUD_API_TOKEN,
  WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID,
  EVOLUTION_API_URL: process.env.EVOLUTION_API_URL,
  EVOLUTION_API_KEY: process.env.EVOLUTION_API_KEY,
  EVOLUTION_API_INSTANCE: process.env.EVOLUTION_API_INSTANCE,
};

afterEach(() => {
  vi.restoreAllMocks();
  for (const [key, val] of Object.entries(WA_BACKUP)) {
    if (val === undefined) delete process.env[key];
    else process.env[key] = val;
  }
});

function makeTemplate(overrides: Partial<NotificationTemplate>): NotificationTemplate {
  return {
    id: "tpl-1",
    school_id: "school-1",
    code: "BILLING_D_MINUS_5_EMAIL",
    name: "Lembrete D-5",
    trigger_kind: "due_reminder_before",
    channel: "email",
    day_offset: -5,
    is_active: true,
    subject: "Lembrete {{charge_number}}",
    body_template: "Olá {{guardian_name}}, {{student_name}} deve {{amount}} em {{due_date}}.",
    whatsapp_template_name: null,
    whatsapp_language_code: "pt_BR",
    updated_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("Fase 5 — Comunicação Automatizada (Régua, WhatsApp Oficial) e Portal", () => {
  it("interpola placeholders de template de forma segura", () => {
    const rendered = renderNotificationTemplate(
      "Olá {{guardian_name}}, a cobrança {{charge_number}} de {{student_name}} ({{amount}}) vence em {{due_date}}.",
      {
        guardian_name: "Ana Paula",
        charge_number: "COB-2026-00012",
        student_name: "Clara Silva",
        amount: "R$ 280,00",
        due_date: "10/04/2026",
      }
    );
    expect(rendered).toBe(
      "Olá Ana Paula, a cobrança COB-2026-00012 de Clara Silva (R$ 280,00) vence em 10/04/2026."
    );
  });

  it("dispara a régua padrão exatamente em D-5, D0, D+3, D+7 e D+15", () => {
    const templates: NotificationTemplate[] = [
      makeTemplate({ id: "t-5", code: "D_MINUS_5", trigger_kind: "due_reminder_before", day_offset: -5 }),
      makeTemplate({ id: "t0", code: "D_ZERO", trigger_kind: "due_today", day_offset: 0 }),
      makeTemplate({ id: "t3", code: "D_PLUS_3", trigger_kind: "overdue_notice", day_offset: 3 }),
      makeTemplate({ id: "t7", code: "D_PLUS_7", trigger_kind: "overdue_notice", day_offset: 7 }),
      makeTemplate({ id: "t15", code: "D_PLUS_15", trigger_kind: "overdue_notice", day_offset: 15 }),
    ];

    const openCharge = {
      id: "chg-1",
      status: "pending",
      due_date: "2026-04-10",
      final_amount_cents: 25000,
      paid_amount_cents: 0,
    };

    expect(diffCalendarDays("2026-04-05", "2026-04-10")).toBe(-5);
    expect(evaluateBillingRuleForCharge(openCharge, templates, "2026-04-05").map((t) => t.code)).toEqual(["D_MINUS_5"]);
    expect(evaluateBillingRuleForCharge(openCharge, templates, "2026-04-10").map((t) => t.code)).toEqual(["D_ZERO"]);
    expect(evaluateBillingRuleForCharge(openCharge, templates, "2026-04-13").map((t) => t.code)).toEqual(["D_PLUS_3"]);
    expect(evaluateBillingRuleForCharge(openCharge, templates, "2026-04-17").map((t) => t.code)).toEqual(["D_PLUS_7"]);
    expect(evaluateBillingRuleForCharge(openCharge, templates, "2026-04-25").map((t) => t.code)).toEqual(["D_PLUS_15"]);
    expect(evaluateBillingRuleForCharge(openCharge, templates, "2026-04-11")).toEqual([]);
  });

  it("interrompe cobranças automáticas imediatamente quando a cobrança é paga ou cancelada", () => {
    const templates = [
      makeTemplate({ code: "D_PLUS_3", trigger_kind: "overdue_notice", day_offset: 3 }),
    ];

    const paidCharge = {
      id: "chg-paid",
      status: "paid",
      due_date: "2026-04-10",
      final_amount_cents: 25000,
      paid_amount_cents: 25000,
    };
    const cancelledCharge = {
      id: "chg-cancel",
      status: "cancelled",
      due_date: "2026-04-10",
      final_amount_cents: 25000,
      paid_amount_cents: 0,
    };

    expect(evaluateBillingRuleForCharge(paidCharge, templates, "2026-04-13")).toEqual([]);
    expect(evaluateBillingRuleForCharge(cancelledCharge, templates, "2026-04-13")).toEqual([]);
    expect(buildBillingRuleDedupKey("D_PLUS_3", "chg-paid")).toBe("rule:D_PLUS_3:charge:chg-paid");
  });

  it("respeita preferências de comunicação LGPD do responsável", () => {
    const prefs: CommunicationPreference = {
      id: "pref-1",
      school_id: "school-1",
      guardian_id: "g-1",
      allow_email_billing: true,
      allow_whatsapp_billing: false,
      allow_email_announcements: false,
      allow_whatsapp_announcements: true,
      quiet_hours_start: "21:00",
      quiet_hours_end: "08:00",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };

    expect(isChannelAllowedByPreferences(prefs, "email", true)).toBe(true);
    expect(isChannelAllowedByPreferences(prefs, "whatsapp", true)).toBe(false);
    expect(isChannelAllowedByPreferences(prefs, "email", false)).toBe(false);
    expect(isChannelAllowedByPreferences(prefs, "whatsapp", false)).toBe(true);
    expect(isChannelAllowedByPreferences(prefs, "portal", true)).toBe(true);
  });

  it("normaliza telefone brasileiro para WhatsApp Cloud API e nunca simula envio sem credenciais", async () => {
    expect(normalizeBrazilWhatsAppNumber("(21) 98765-4321")).toBe("5521987654321");
    expect(normalizeBrazilWhatsAppNumber("+55 11 99999-8888")).toBe("5511999998888");
    expect(normalizeBrazilWhatsAppNumber("123")).toBeNull();

    delete process.env.WHATSAPP_CLOUD_API_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.EVOLUTION_API_URL;
    delete process.env.EVOLUTION_API_KEY;
    delete process.env.EVOLUTION_API_INSTANCE;

    const res = await sendOfficialWhatsAppMessage({
      toPhone: "(21) 98765-4321",
      textBody: "Teste oficial",
    });
    expect(res.sent).toBe(false);
    expect(res.skipped).toBe(true);
    expect(res.missingEnvVars).toContain("WHATSAPP_CLOUD_API_TOKEN");
    expect(res.missingEnvVars).toContain("WHATSAPP_PHONE_NUMBER_ID");
  });

  it("envia texto e verifica conexão via Evolution API v2 codificando o nome da instância", async () => {
    expect(normalizeEvolutionBaseUrl("evolution-api.up.railway.app/")).toBe(
      "https://evolution-api.up.railway.app"
    );

    process.env.EVOLUTION_API_URL = "evolution-api-test.up.railway.app";
    process.env.EVOLUTION_API_KEY = "test-evo-key";
    process.env.EVOLUTION_API_INSTANCE = "Estudio de Danca Gabriela Souza";

    const status = getWhatsAppRuntimeStatus();
    expect(status.whatsappConfigured).toBe(true);
    expect(status.whatsappProvider).toBe("evolution_api");
    expect(status.whatsappInstanceName).toBe("Estudio de Danca Gabriela Souza");

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ key: { id: "BAE5-MSG-001" } }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ instance: { state: "open" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    const sendRes = await sendOfficialWhatsAppMessage({
      toPhone: "(21) 99357-6090",
      textBody: "Olá, tudo bem?",
    });

    expect(sendRes.sent).toBe(true);
    expect(sendRes.provider).toBe("evolution_api");
    expect(sendRes.messageId).toBe("BAE5-MSG-001");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://evolution-api-test.up.railway.app/message/sendText/Estudio%20de%20Danca%20Gabriela%20Souza",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ apikey: "test-evo-key" }),
      })
    );

    const connRes = await checkWhatsAppConnectionStatus();
    expect(connRes.connected).toBe(true);
    expect(connRes.state).toBe("open");
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://evolution-api-test.up.railway.app/instance/connectionState/Estudio%20de%20Danca%20Gabriela%20Souza",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ apikey: "test-evo-key" }),
      })
    );
  });

  it("isola rotas do Portal (/portal/*) vs painel administrativo (/admin/comunicacao)", () => {
    const portalRoutes = [
      "/portal",
      "/portal/alunos",
      "/portal/financeiro",
      "/portal/cobrancas",
      "/portal/recibos",
      "/portal/documentos",
      "/portal/comunicados",
    ];

    for (const route of portalRoutes) {
      expect(canAccessRoute("guardian", route)).toBe(true);
    }
    expect(canAccessRoute("guardian", "/admin/comunicacao")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/alunos")).toBe(false);

    expect(canAccessRoute("admin", "/admin/comunicacao")).toBe(true);
    expect(canAccessRoute("finance", "/admin/comunicacao")).toBe(true);
    expect(canAccessRoute("communication", "/admin/comunicacao")).toBe(true);
    expect(canAccessRoute("secretary", "/admin/comunicacao")).toBe(true);
    expect(canAccessRoute("teacher", "/admin/comunicacao")).toBe(false);

    expect(
      updateGuardianPortalProfileSchema.safeParse({
        phone: "(21) 99999-0000",
        whatsapp: "(21) 99999-0000",
        email: "resp@example.com",
        address: "Rua das Flores, 120",
        allow_email_billing: true,
        allow_whatsapp_billing: true,
        allow_email_announcements: true,
        allow_whatsapp_announcements: false,
      }).success
    ).toBe(true);

    expect(
      sendSchoolAnnouncementSchema.safeParse({
        title: "Ensaio Geral",
        body: "O ensaio geral acontece sábado às 14h no teatro.",
        send_email: true,
        send_whatsapp: false,
      }).success
    ).toBe(true);
  });
});
