import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canAccessRoute,
  getDefaultHomeRoute,
  hasPermission,
  isStaffRole,
} from "@/lib/auth/permissions";
import { sanitizeRedirectPath } from "@/lib/auth/safe-redirect";
import { csvEscape } from "@/lib/security/csv";
import { saoPauloDayRangeIso, toSaoPauloDateKey } from "@/lib/formatters";
import { computeFinancialSummary, type RawSaleForFinance } from "@/lib/queries/analytics-calculations";

describe("Segurança Fase 1 — Anti-Open Redirect e Anti-CSV Injection", () => {
  it("bloqueia URLs externas, protocol-relative e caracteres de controle em sanitizeRedirectPath", () => {
    expect(sanitizeRedirectPath("/admin/vendas")).toBe("/admin/vendas");
    expect(sanitizeRedirectPath("/admin/bilheteria?eventId=123")).toBe(
      "/admin/bilheteria?eventId=123"
    );
    expect(sanitizeRedirectPath("https://evil.com")).toBe("/admin/dashboard");
    expect(sanitizeRedirectPath("//evil.com/phish")).toBe("/admin/dashboard");
    expect(sanitizeRedirectPath("/\\evil.com")).toBe("/admin/dashboard");
    expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/admin/dashboard");
    expect(sanitizeRedirectPath("/admin\r\nSet-Cookie: x=1")).toBe("/admin/dashboard");
    expect(sanitizeRedirectPath(null, "/portal")).toBe("/portal");
  });

  it("neutraliza fórmulas maliciosas em csvEscape (OWASP CSV Injection)", () => {
    expect(csvEscape("Maria Silva")).toBe('"Maria Silva"');
    expect(csvEscape('Ana "Carol"')).toBe('"Ana ""Carol"""');
    expect(csvEscape("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(csvEscape("+1+1")).toBe(`"'+1+1"`);
    expect(csvEscape("-2+3")).toBe(`"'-2+3"`);
    expect(csvEscape("@SUM(A1:A10)")).toBe(`"'@SUM(A1:A10)"`);
  });
});

describe("Fuso horário oficial America/Sao_Paulo nos indicadores financeiros", () => {
  it("mantém venda às 22:30 BRT (01:30 UTC do dia seguinte) no dia correto de Brasília", () => {
    // 2026-12-19T01:30:00Z == 2026-12-18 22:30 America/Sao_Paulo
    expect(toSaoPauloDateKey("2026-12-19T01:30:00Z")).toBe("2026-12-18");

    const range = saoPauloDayRangeIso("2026-12-18");
    expect(range.start).toBe("2026-12-18T00:00:00-03:00");
    expect(range.end).toBe("2026-12-18T23:59:59.999-03:00");

    const lateNightSale: RawSaleForFinance[] = [
      {
        id: "late-1",
        event_id: "ev-1",
        event_name: "Gala Noturna",
        sale_type: "box_office",
        status: "confirmed",
        subtotal_cents: 10000,
        total_cents: 8000, // R$ 20,00 de desconto
        sold_at: "2026-12-19T01:30:00Z",
        payment_method: "pix",
        payment_status: "paid",
        payment_amount_cents: 8000,
        items: [
          { floor_name: "1º Piso — Plateia", unit_price_cents: 10000, status: "active" },
        ],
      },
    ];

    const summary = computeFinancialSummary(lateNightSale, [], "2026-12-18");
    expect(summary.today_sales_count).toBe(1);
    expect(summary.today_received_cents).toBe(8000);
    expect(summary.by_day[0]?.day).toBe("2026-12-18");
    // Receita por piso respeita desconto proporcional
    expect(summary.by_floor[0]?.revenue_cents).toBe(8000);
  });
});

describe("RBAC V2 — 6 Perfis Oficiais + Compatibilidade Operador V1", () => {
  it("isola perfil guardian exclusivamente no Portal dos Responsáveis", () => {
    expect(isStaffRole("guardian")).toBe(false);
    expect(getDefaultHomeRoute("guardian")).toBe("/portal");
    expect(hasPermission("guardian", "portal:view")).toBe(true);
    expect(hasPermission("guardian", "dashboard:view")).toBe(false);
    expect(canAccessRoute("guardian", "/portal")).toBe(true);
    expect(canAccessRoute("guardian", "/admin/dashboard")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/bilheteria")).toBe(false);
  });

  it("concede permissões corretas para secretaria, professor, comunicação e financeiro", () => {
    expect(isStaffRole("secretary")).toBe(true);
    expect(hasPermission("secretary", "students:manage")).toBe(true);
    expect(hasPermission("secretary", "box_office:sell")).toBe(true);
    expect(hasPermission("secretary", "sales:cancel")).toBe(false);
    expect(hasPermission("secretary", "billing:manage")).toBe(false);

    expect(hasPermission("teacher", "dashboard:view")).toBe(false);
    expect(canAccessRoute("teacher", "/admin/dashboard")).toBe(false);
    expect(getDefaultHomeRoute("teacher")).toBe("/admin/frequencia");
    expect(hasPermission("teacher", "attendance:manage")).toBe(true);
    expect(hasPermission("teacher", "classes:view")).toBe(true);
    expect(hasPermission("teacher", "box_office:sell")).toBe(false);
    expect(canAccessRoute("teacher", "/admin/bilheteria/financeiro")).toBe(false);

    expect(hasPermission("communication", "website:manage")).toBe(true);
    expect(hasPermission("communication", "billing:view")).toBe(false);

    expect(hasPermission("finance", "billing:manage")).toBe(true);
    expect(hasPermission("finance", "finance:view")).toBe(true);
    expect(hasPermission("finance", "reports:view")).toBe(true);
    expect(hasPermission("finance", "settings:manage")).toBe(false);

    // Compatibilidade com perfil legado V1
    expect(hasPermission("operator", "box_office:sell")).toBe(true);
    expect(canAccessRoute("operator", "/admin/configuracoes")).toBe(false);
  });
});

describe("Verificação estrutural das migrations V2 (0005 e 0006)", () => {
  const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");

  it("revoga PUBLIC e anon nas RPCs SECURITY DEFINER e endurece audit_logs na 0005", () => {
    const sql0005 = readFileSync(
      path.join(migrationsDir, "0005_security_hardening_v1.sql"),
      "utf8"
    );
    expect(sql0005).toContain("CREATE OR REPLACE FUNCTION public.is_trusted_server_context");
    expect(sql0005).toContain("AND actor_id = auth.uid()");
    expect(sql0005).toContain("REVOKE ALL ON FUNCTION public.create_box_office_sale");
    expect(sql0005).toContain("REVOKE ALL ON FUNCTION public.cancel_sale");
    expect(sql0005).toContain("REVOKE ALL ON FUNCTION public.bootstrap_school_admin");
    expect(sql0005).toContain("CREATE OR REPLACE FUNCTION public.get_event_seat_stats");
  });

  it("expande user_role sem destrutividade e cria RBAC, school_settings e consent_records na 0006", () => {
    const sql0006 = readFileSync(
      path.join(migrationsDir, "0006_identity_rbac_v2.sql"),
      "utf8"
    );
    expect(sql0006).toContain("ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'secretary'");
    expect(sql0006).toContain("ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'teacher'");
    expect(sql0006).toContain("ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'communication'");
    expect(sql0006).toContain("ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'guardian'");
    expect(sql0006).toContain("CREATE TABLE IF NOT EXISTS public.school_settings");
    expect(sql0006).toContain("CREATE TABLE IF NOT EXISTS public.roles");
    expect(sql0006).toContain("CREATE TABLE IF NOT EXISTS public.permissions");
    expect(sql0006).toContain("CREATE TABLE IF NOT EXISTS public.user_permissions");
    expect(sql0006).toContain("CREATE TABLE IF NOT EXISTS public.consent_records");
    expect(sql0006).toContain("ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY");
  });
});
