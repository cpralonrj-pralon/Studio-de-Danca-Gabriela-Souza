import { describe, expect, it } from "vitest";
import { buildEmpatheticChargeMessage } from "@/lib/notifications/empathetic-billing-message";

describe("Mensagens Humanizadas de Cobrança (E-mail e WhatsApp)", () => {
  it("gera mensagem empática e personalizada para cobrança em atraso", () => {
    const res = buildEmpatheticChargeMessage({
      chargeNumber: "COB-2026-00001",
      description: "Mensalidade 2026-12 — Ballet Baby",
      studentName: "Amanda Inacio",
      guardianName: "Claudio Pralon Rodrigues",
      dueDate: "2026-12-10",
      openAmountCents: 18372,
      status: "overdue",
      schoolName: "Studio Gabriela Souza",
    });

    expect(res.subject).toContain("Studio Gabriela Souza");
    expect(res.bodyText).toContain("Olá, Claudio!");
    expect(res.bodyText).toContain("Amanda");
    expect(res.bodyText).toContain("10/12/2026");
    expect(res.bodyText).toContain("183,72");
    expect(res.bodyText).toContain("desconsidere esta mensagem");
  });

  it("adapta o tom acolhedor para cobrança a vencer e pagamento parcial", () => {
    const upcoming = buildEmpatheticChargeMessage({
      chargeNumber: "COB-2026-00002",
      description: "Mensalidade 2027-01",
      studentName: "Amanda Inacio",
      guardianName: "Claudio Pralon",
      dueDate: "2027-01-10",
      openAmountCents: 18000,
      status: "upcoming",
      schoolName: "Studio Gabriela Souza",
    });
    expect(upcoming.bodyText).toContain("antecedência");

    const partial = buildEmpatheticChargeMessage({
      chargeNumber: "COB-2026-00003",
      description: "Figurino Espetáculo",
      studentName: "Amanda Inacio",
      guardianName: "Claudio Pralon",
      dueDate: "2026-12-20",
      openAmountCents: 9000,
      status: "partially_paid",
      schoolName: "Studio Gabriela Souza",
    });
    expect(partial.bodyText).toContain("pagamento parcial");
  });
});
