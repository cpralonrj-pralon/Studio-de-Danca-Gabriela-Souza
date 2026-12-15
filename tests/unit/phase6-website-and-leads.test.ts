import { describe, expect, it } from "vitest";
import { canAccessRoute, hasPermission } from "@/lib/auth/permissions";
import {
  addWebsiteMediaSchema,
  publicLeadSubmissionSchema,
  saveWebsitePageSchema,
  saveWebsitePostSchema,
  slugifyText,
  updateLeadStatusSchema,
} from "@/lib/validations/website-schemas";

describe("Fase 6 — Website Institucional, CMS e Captação de Leads", () => {
  it("exige nome do responsável na aula experimental quando aluno é menor de 18 anos", () => {
    const minorWithoutGuardian = publicLeadSubmissionSchema.safeParse({
      source: "trial_class",
      student_name: "Sofia Mendes",
      student_age: 8,
      guardian_name: "",
      whatsapp: "(21) 98888-7777",
      email: "mae@example.com",
    });
    expect(minorWithoutGuardian.success).toBe(false);

    const minorWithGuardian = publicLeadSubmissionSchema.safeParse({
      source: "trial_class",
      student_name: "Sofia Mendes",
      student_age: 8,
      guardian_name: "Carla Mendes",
      whatsapp: "(21) 98888-7777",
      email: "mae@example.com",
      preferred_schedule: "Terça e Quinta às 17h",
    });
    expect(minorWithGuardian.success).toBe(true);

    const adultWithoutGuardian = publicLeadSubmissionSchema.safeParse({
      source: "pre_enrollment",
      student_name: "Beatriz Costa",
      student_age: 26,
      whatsapp: "(21) 97777-6666",
    });
    expect(adultWithoutGuardian.success).toBe(true);
  });

  it("gera slugs seguros removendo acentos e caracteres especiais", () => {
    expect(slugifyText("Espetáculo de Gala — Quebra-Nozes 2026!")).toBe(
      "espetaculo-de-gala-quebra-nozes-2026"
    );
    expect(slugifyText("  Matrículas Abertas: Ballet Infantil  ")).toBe(
      "matriculas-abertas-ballet-infantil"
    );
  });

  it("valida schemas de CMS (páginas, notícias, mídia e status de leads)", () => {
    expect(
      saveWebsitePageSchema.safeParse({
        slug: "home",
        title: "Escola de Dança",
        subtitle: "Aulas para todas as idades",
        seo_title: "Escola de Dança RJ",
        seo_description: "Ballet, Jazz e Contemporâneo",
        is_published: true,
      }).success
    ).toBe(true);

    expect(
      saveWebsitePostSchema.safeParse({
        title: "Inscrições abertas para o Festival",
        content: "As inscrições para o festival de inverno estão oficialmente abertas na secretaria.",
        category: "Eventos",
        status: "published",
      }).success
    ).toBe(true);

    expect(
      addWebsiteMediaSchema.safeParse({
        title: "Foto Espetáculo",
        public_url: "https://cdn.example.com/foto.jpg",
        media_type: "image",
      }).success
    ).toBe(true);

    expect(
      updateLeadStatusSchema.safeParse({
        lead_id: "00000000-0000-4000-8000-000000000010",
        status: "trial_scheduled",
        note: "Confirmada quinta às 17h",
      }).success
    ).toBe(true);
  });

  it("aplica permissões corretas para CMS (/admin/website) e conversão de leads", () => {
    expect(canAccessRoute("admin", "/admin/website")).toBe(true);
    expect(canAccessRoute("communication", "/admin/website")).toBe(true);
    expect(canAccessRoute("secretary", "/admin/website")).toBe(true);

    expect(canAccessRoute("operator", "/admin/website")).toBe(false);
    expect(canAccessRoute("finance", "/admin/website")).toBe(false);
    expect(canAccessRoute("teacher", "/admin/website")).toBe(false);
    expect(canAccessRoute("guardian", "/admin/website")).toBe(false);

    expect(hasPermission("communication", "website:manage")).toBe(true);
    expect(hasPermission("secretary", "website:manage")).toBe(false);
    expect(hasPermission("secretary", "students:manage")).toBe(true);
  });
});
