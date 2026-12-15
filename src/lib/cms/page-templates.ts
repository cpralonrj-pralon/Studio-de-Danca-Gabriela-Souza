import { z } from "zod";
import { sanitizeCmsConfigLinks } from "@/lib/cms/home-blocks";

export type InstitutionalTemplateKey =
  | "quem_somos"
  | "estrutura"
  | "faq"
  | "eventos"
  | "contato"
  | "institutional_basic";

export const BUILTIN_PROTECTED_PAGE_SLUGS = new Set([
  "home",
  "sobre",
  "modalidades",
  "professores",
  "espetaculos",
  "contato",
]);

export interface InstitutionalPageTemplate {
  key: InstitutionalTemplateKey;
  label: string;
  description: string;
  suggestedTitle: string;
  suggestedSlug: string;
  suggestedSubtitle: string;
  initialContent: Record<string, unknown>;
}

export const INSTITUTIONAL_PAGE_TEMPLATES: InstitutionalPageTemplate[] = [
  {
    key: "quem_somos",
    label: "Quem Somos / Nossa História",
    description: "Apresentação institucional com história, missão, visão e valores da escola.",
    suggestedTitle: "Nossa História",
    suggestedSlug: "nossa-historia",
    suggestedSubtitle: "Conheça a trajetória, propósito e valores da nossa escola de dança.",
    initialContent: {
      body_markdown:
        "## Nossa Trajetória\n\nNossa escola nasceu com o propósito de oferecer formação em dança com técnica consistente, sensibilidade artística e acolhimento para alunos de todas as idades.\n\n> Acreditamos que a dança transforma postura, disciplina, musicalidade e autoconfiança.",
      mission:
        "Desenvolver expressão artística, técnica e bem-estar por meio da dança em um ambiente acolhedor.",
      vision: "Ser referência em ensino da dança e produção de espetáculos memoráveis.",
      values: ["Acolhimento", "Excelência técnica", "Respeito ao ritmo individual", "Arte e disciplina"],
      cta_label: "Agendar aula experimental",
      cta_href: "/site/aula-experimental",
    },
  },
  {
    key: "estrutura",
    label: "Estrutura da Escola",
    description: "Apresente salas, piso adequado, vestiários, recepção e diferenciais do espaço.",
    suggestedTitle: "Estrutura da Escola",
    suggestedSlug: "estrutura-da-escola",
    suggestedSubtitle: "Salas preparadas com segurança, conforto e acústica ideal para dançar.",
    initialContent: {
      body_markdown:
        "## Um espaço pensado para o movimento\n\nNossa estrutura foi planejada para oferecer conforto, segurança articular e uma experiência agradável para alunos e famílias desde a chegada.",
      highlights: [
        {
          title: "Salas Amplas com Piso Adequado",
          description: "Espelhos panorâmicos, barras profissionais e piso preparado para absorção de impacto.",
          image_url: "",
        },
        {
          title: "Recepção e Espaço Família",
          description: "Ambiente climatizado e confortável para responsáveis aguardarem com tranquilidade.",
          image_url: "",
        },
      ],
      cta_label: "Venha conhecer pessoalmente",
      cta_href: "/site/contato",
    },
  },
  {
    key: "faq",
    label: "Perguntas Frequentes (FAQ)",
    description: "Lista organizada de dúvidas comuns sobre matrícula, vestimenta, idade e aulas.",
    suggestedTitle: "Perguntas Frequentes",
    suggestedSlug: "perguntas-frequentes",
    suggestedSubtitle: "Respostas rápidas para as principais dúvidas de alunos e responsáveis.",
    initialContent: {
      body_markdown:
        "Reunimos abaixo as perguntas mais comuns de quem está começando na escola. Caso ainda tenha alguma dúvida, fale com nossa equipe!",
      faq_items: [
        {
          question: "Preciso ter experiência anterior para começar?",
          answer:
            "Não! Temos turmas para iniciantes do zero em diversas modalidades e faixas etárias.",
        },
        {
          question: "Como funciona a aula experimental?",
          answer:
            "Você agenda o dia e horário pelo nosso site ou WhatsApp, conhece o professor e vivencia uma aula real antes de se matricular.",
        },
        {
          question: "Qual roupa devo usar na primeira aula?",
          answer:
            "Roupas confortáveis que permitam mobilidade (como legging, camiseta e meia ou sapatilha). Depois da matrícula informamos o uniforme da turma.",
        },
      ],
      cta_label: "Agendar aula experimental",
      cta_href: "/site/aula-experimental",
    },
  },
  {
    key: "eventos",
    label: "Eventos & Festivais",
    description: "Página especial para divulgar festivais, workshops, audições e apresentações.",
    suggestedTitle: "Eventos & Workshops",
    suggestedSlug: "eventos",
    suggestedSubtitle: "Fique por dentro de workshops, festivais e programações especiais da escola.",
    initialContent: {
      body_markdown:
        "## Programação Especial\n\nAlém das aulas regulares, promovemos workshops com professores convidados, mostras didáticas e grandes espetáculos anuais em teatro.",
      cta_label: "Ver espetáculos e bilheteria",
      cta_href: "/site/espetaculos",
    },
  },
  {
    key: "contato",
    label: "Contato & Atendimento",
    description: "Informações institucionais de atendimento, endereço e canais de contato.",
    suggestedTitle: "Atendimento & Contato",
    suggestedSlug: "atendimento",
    suggestedSubtitle: "Fale com nossa secretaria para dúvidas sobre horários, valores e matrículas.",
    initialContent: {
      body_markdown:
        "## Estamos prontos para atender você\n\nNossa equipe de secretaria está disponível para orientar sobre turmas, faixas etárias e agendamento de aulas experimentais.",
      cta_label: "Abrir formulário de contato",
      cta_href: "/site/contato",
    },
  },
  {
    key: "institutional_basic",
    label: "Página Institucional Livre",
    description: "Modelo flexível com banner, texto formatado rico e botão de chamada para ação.",
    suggestedTitle: "Nova Página Institucional",
    suggestedSlug: "nova-pagina",
    suggestedSubtitle: "Subtítulo apresentando o tema desta página.",
    initialContent: {
      body_markdown:
        "## Título da Seção\n\nEscreva aqui o conteúdo completo desta página usando o editor visual.",
      cta_label: "Fale conosco",
      cta_href: "/site/contato",
    },
  },
];

export function resolvePublicPageHref(slug: string): string {
  switch (slug) {
    case "home":
      return "/site";
    case "sobre":
      return "/site/sobre";
    case "modalidades":
      return "/site/modalidades";
    case "professores":
      return "/site/professores";
    case "espetaculos":
      return "/site/espetaculos";
    case "contato":
      return "/site/contato";
    default:
      return `/site/p/${slug}`;
  }
}

export function getInstitutionalTemplate(key: string | null | undefined): InstitutionalPageTemplate {
  return (
    INSTITUTIONAL_PAGE_TEMPLATES.find((t) => t.key === key) ??
    INSTITUTIONAL_PAGE_TEMPLATES[INSTITUTIONAL_PAGE_TEMPLATES.length - 1]
  );
}

export const saveInstitutionalPageSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  slug: z.string().trim().min(2, "Informe a URL amigável (slug).").max(100),
  title: z.string().trim().min(2, "Informe o título da página.").max(160),
  subtitle: z.string().trim().max(260).optional().nullable(),
  hero_banner_url: z.string().trim().max(600).optional().nullable(),
  template_key: z.string().trim().max(60).optional().default("institutional_basic"),
  content_json: z.record(z.string(), z.unknown()),
  seo_title: z.string().trim().max(120).optional().nullable(),
  seo_description: z.string().trim().max(260).optional().nullable(),
  seo_og_image_url: z.string().trim().max(600).optional().nullable(),
  allow_indexing: z.boolean().optional().default(true),
  status: z.enum(["draft", "pending_approval", "published", "archived"]),
});

export interface CourseShowcaseItem {
  modality_id: string;
  custom_title: string;
  description: string;
  age_range: string;
  image_url: string;
  cta_label: string;
  cta_href: string;
  is_visible: boolean;
}

export const saveCoursesShowcaseSchema = z.object({
  page_title: z.string().trim().min(2).max(160),
  page_subtitle: z.string().trim().max(260).optional().nullable(),
  hero_banner_url: z.string().trim().max(600).optional().nullable(),
  cards: z.array(
    z.object({
      modality_id: z.string().min(1),
      custom_title: z.string().trim().min(1).max(120),
      description: z.string().trim().max(500),
      age_range: z.string().trim().max(80),
      image_url: z.string().trim().max(600),
      cta_label: z.string().trim().max(80),
      cta_href: z.string().trim().max(200),
      is_visible: z.boolean(),
    })
  ),
});

export function sanitizePageContentJson(raw: Record<string, unknown>): Record<string, unknown> {
  return sanitizeCmsConfigLinks(raw);
}
