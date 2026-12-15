import { z } from "zod";
import type { CmsHomeSectionType } from "@/types/cms";

export const cmsHomeSectionTypeSchema = z.enum([
  "hero",
  "comparison",
  "modalities",
  "about_split",
  "courses",
  "teachers",
  "testimonials",
  "events",
  "gallery",
  "schedule",
  "contact",
  "cta_final",
]);

/**
 * Valida links de botões do CMS permitindo caminhos internos (/site/..., #ancora)
 * ou URLs http(s)://, bloqueando sempre javascript:, data: e protocolos perigosos.
 */
export function isSafeCmsHref(raw: string | null | undefined): boolean {
  if (!raw || !raw.trim()) return true;
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  if (trimmed.startsWith("#")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const saveHomeSectionDraftSchema = z.object({
  id: z.string().uuid("Seção inválida."),
  internal_label: z.string().trim().min(2, "Informe um nome para a seção.").max(120),
  is_visible: z.boolean(),
  draft_config: z.record(z.string(), z.unknown()),
});

export const addHomeSectionSchema = z.object({
  section_type: cmsHomeSectionTypeSchema,
  internal_label: z.string().trim().min(2).max(120).optional(),
});

export const reorderHomeSectionsSchema = z.object({
  ordered_ids: z.array(z.string().uuid()).min(1, "Informe a ordem das seções."),
});

/**
 * Normaliza links potencialmente inseguros antes de salvar ou renderizar.
 */
export function sanitizeCmsConfigLinks(config: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(config)) {
    if (typeof val === "string" && (key.endsWith("_href") || key === "href" || key === "link")) {
      out[key] = isSafeCmsHref(val) ? val.trim() : "/site";
    } else if (Array.isArray(val)) {
      out[key] = val.map((item) =>
        item && typeof item === "object" && !Array.isArray(item)
          ? sanitizeCmsConfigLinks(item as Record<string, unknown>)
          : item
      );
    } else if (val && typeof val === "object") {
      out[key] = sanitizeCmsConfigLinks(val as Record<string, unknown>);
    } else {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Retorna a configuração inicial segura para qualquer novo bloco predefinido adicionado pelo colaborador.
 */
export function getDefaultHomeSectionConfig(sectionType: CmsHomeSectionType): {
  internal_label: string;
  config: Record<string, unknown>;
} {
  switch (sectionType) {
    case "hero":
      return {
        internal_label: "Destaque Principal (Hero)",
        config: {
          badge: "Matrículas Abertas",
          title_line_1: "Arte, técnica e leveza",
          title_line_2: "para dançar em cada fase da vida.",
          subtitle:
            "Formação em dança para crianças, jovens e adultos com acolhimento, metodologia estruturada e espetáculos inesquecíveis em teatro.",
          background_image: "/images/hero-dance-blue.jpg",
          primary_cta_label: "Agendar aula experimental",
          primary_cta_href: "/site/aula-experimental",
          secondary_cta_label: "Grade de horários",
          secondary_cta_href: "#encontre-sua-turma",
          seal_line_1: "Sem pressão.",
          seal_line_2: "Do zero ao palco.",
          alignment: "center",
        },
      };
    case "comparison":
      return {
        internal_label: "Diferenciação da Escola",
        config: {
          badge: "Nossa Proposta",
          title: "Por que não somos só mais uma escola de dança",
          subtitle:
            "Unimos sensibilidade artística, organização profissional e cuidado verdadeiro com cada aluno e família.",
          rows: [
            {
              pain: "Turmas misturadas sem critério de idade ou nível técnico",
              ours: "Turmas organizadas por faixa etária e evolução pedagógica real",
            },
            {
              pain: "Comunicação desorganizada sobre ensaios e mensalidades",
              ours: "Portal exclusivo dos responsáveis com horários, recibos e avisos",
            },
          ],
        },
      };
    case "modalities":
      return {
        internal_label: "Modalidades em Destaque",
        config: {
          kicker: "Modalidades",
          title: "Qual é o seu momento na dança?",
          cta_label: "Explorar todas as modalidades",
          cta_href: "/site/modalidades",
        },
      };
    case "courses":
      return {
        internal_label: "Vitrine de Cursos",
        config: {
          kicker: "Cursos",
          title: "Cursos planejados para a sua evolução",
          subtitle: "Escolha o curso ideal e agende sua aula experimental.",
          items: [
            {
              title: "Ballet Clássico",
              description: "Postura, musicalidade, disciplina e leveza do iniciante ao avançado.",
              image_url: "",
              href: "/site/aula-experimental",
            },
            {
              title: "Jazz & Contemporâneo",
              description: "Energia, expressão corporal e repertório cênico atual.",
              image_url: "",
              href: "/site/aula-experimental",
            },
          ],
        },
      };
    case "about_split":
      return {
        internal_label: "Sobre a Escola",
        config: {
          kicker: "Sobre a Escola",
          title: "Técnica sólida em um ambiente acolhedor",
          body: "Nossa escola une tradição no ensino da dança, cuidado pedagógico individualizado e organização para toda a família.",
          cta_label: "Agendar minha aula experimental",
          cta_href: "/site/aula-experimental",
          image_url: "/images/metodologia-estruturada.jpg",
          image_alt: "Metodologia Estruturada — Aula de ballet na barra",
        },
      };
    case "teachers":
      return {
        internal_label: "Nossos Professores",
        config: {
          badge: "Corpo Docente",
          title: "Nossos Professores",
          subtitle:
            "Educadores experientes que unem rigor técnico, escuta ativa e entusiasmo em sala de aula.",
          custom_teachers: [],
        },
      };
    case "testimonials":
      return {
        internal_label: "Depoimentos",
        config: {
          badge: "Depoimentos",
          title: "Histórias de quem dança com a gente",
          subtitle: "Relatos autorizados de alunos e famílias da nossa escola.",
          items: [
            {
              author: "Família de Aluna",
              role: "Ballet Infantil",
              quote:
                "A evolução na postura, confiança e alegria a cada aula nos encanta. Equipe muito acolhedora!",
              is_active: true,
            },
          ],
        },
      };
    case "events":
      return {
        internal_label: "Eventos e Espetáculos",
        config: {
          kicker: "Palco & Bilheteria",
          title: "Espetáculos anuais em teatro",
          body: "Produções completas em teatro com figurinos, iluminação cênica e bilheteria digital organizada.",
          cta_label: "Ver agenda e ingressos",
          cta_href: "/site/espetaculos",
          image_url: "/images/vivencia-artistica.jpg",
          image_alt: "Vivência Artística — Espetáculo de dança no palco",
        },
      };
    case "gallery":
      return {
        internal_label: "Comunidade e Galeria",
        config: {
          title: "Aqui você não entra só para fazer aula.",
          highlight: "Você constrói disciplina, amizades e memórias inesquecíveis.",
          cta_label: "Ver galeria completa",
          cta_href: "/site/galeria",
        },
      };
    case "schedule":
      return {
        internal_label: "Grade de Horários",
        config: {
          kicker: "Horários",
          title: "Encontre sua turma",
          subtitle:
            "Filtre pela modalidade desejada e confira os dias, horários, professores e vagas em tempo real.",
        },
      };
    case "contact":
      return {
        internal_label: "Contato e Localização",
        config: {
          kicker: "Localização",
          title: "Venha nos visitar",
          address: "",
          opening_hours: "Segunda a Sábado em horário comercial",
          phone: "",
          whatsapp: "",
          email: "",
          instagram_url: "",
        },
      };
    case "cta_final":
      return {
        internal_label: "Chamada Final para Matrícula",
        config: {
          title_line_1: "Você não precisa saber dançar",
          title_line_2: "para começar.",
          subtitle:
            "Agende uma aula experimental, conheça nossos professores e descubra qual turma combina com a sua rotina.",
          primary_cta_label: "Agendar aula experimental",
          primary_cta_href: "/site/aula-experimental",
          secondary_cta_label: "Fazer Pré-matrícula",
          secondary_cta_href: "/site/pre-matricula",
        },
      };
  }
}
