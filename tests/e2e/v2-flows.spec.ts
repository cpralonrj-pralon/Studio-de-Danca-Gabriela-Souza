import { expect, test } from "@playwright/test";

test.describe("BalletTicket V2.0 — Smoke E2E (Website Público, Auth Guard e Webhooks)", () => {
  test("Website público carrega páginas institucionais sem exigir login", async ({ page }) => {
    await page.goto("/site");
    await expect(page.locator("header")).toBeVisible();

    await page.goto("/site/modalidades");
    await expect(page.getByRole("heading", { level: 1, name: /Modalidades/i })).toBeVisible();

    await page.goto("/site/aula-experimental");
    await expect(
      page.getByRole("heading", { level: 1, name: /Agendar Aula Experimental/i })
    ).toBeVisible();

    await page.goto("/site/pre-matricula");
    await expect(
      page.getByRole("heading", { level: 1, name: /Pré-matrícula Online/i })
    ).toBeVisible();
  });

  test("Rotas protegidas (/admin e /portal) redirecionam visitante não autenticado para /login", async ({
    page,
  }) => {
    await page.goto("/admin/dashboard");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/portal");
    await expect(page).toHaveURL(/\/login/);
  });

  test("Webhook de pagamento sem assinatura criptográfica válida retorna HTTP 401", async ({
    request,
  }) => {
    const res = await request.post("/api/webhooks/payments/asaas", {
      data: { id: "evt_e2e_unsigned", event: "PAYMENT_RECEIVED" },
    });
    expect(res.status()).toBe(401);
  });
});
