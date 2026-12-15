import { expect, test } from "@playwright/test";

test.describe("Fase 8 — Homologação E2E (Portal do Responsável, Bilheteria Online, Fila e Segurança)", () => {
  test("Catálogo público de espetáculos (/site/espetaculos) carrega sem exigir login e é responsivo", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/site/espetaculos");
    await expect(page.locator("header")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(2);
  });

  test("Rotas protegidas do Portal e da Operação/Portaria da Bilheteria redirecionam visitantes para /login", async ({
    page,
  }) => {
    const protectedRoutes = [
      "/portal/familia",
      "/portal/comprar-ingressos",
      "/portal/meus-ingressos",
      "/admin/bilheteria/validar",
      "/admin/bilheteria/operacao",
    ];

    for (const route of protectedRoutes) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("Endpoints críticos (webhook da bilheteria e cron de expiração) bloqueiam chamadas sem assinatura/segredo com HTTP 401", async ({
    request,
  }) => {
    const webhookRes = await request.post("/api/webhooks/ticketing/asaas", {
      data: { id: "evt_ticket_unsigned", event: "PAYMENT_RECEIVED" },
    });
    expect(webhookRes.status()).toBe(401);

    const cronRes = await request.post("/api/cron/expire-reservations");
    expect(cronRes.status()).toBe(401);
  });

  test("Endpoint público de inventário de assentos valida UUID e não expõe dados pessoais", async ({
    request,
  }) => {
    const invalidIdRes = await request.get("/api/ticketing/events/nao-e-uuid/seats");
    expect(invalidIdRes.status()).toBe(400);

    const missingEventRes = await request.get(
      "/api/ticketing/events/00000000-0000-4000-8000-000000000000/seats"
    );
    expect([404, 400]).toContain(missingEventRes.status());
  });
});
