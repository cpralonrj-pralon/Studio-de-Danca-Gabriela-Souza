import { normalizeBrazilWhatsAppNumber } from "@/lib/notifications/whatsapp-provider";

export interface WhatsAppQuickTemplate {
  id: string;
  label: string;
  buildMessage: (ctx: {
    contactName: string;
    schoolName: string;
    modalityName?: string | null;
  }) => string;
}

export const WHATSAPP_LEAD_TEMPLATES: WhatsAppQuickTemplate[] = [
  {
    id: "welcome",
    label: "Boas-vindas / Retorno",
    buildMessage: ({ contactName, schoolName, modalityName }) =>
      `Olá, ${contactName}! Tudo bem? Aqui é da equipe ${schoolName}. Recebemos o seu contato pelo nosso site${
        modalityName ? ` sobre ${modalityName}` : ""
      } e estamos à disposição para tirar dúvidas e ajudar você a começar a dançar com a gente!`,
  },
  {
    id: "trial_class",
    label: "Agendar Aula Experimental",
    buildMessage: ({ contactName, schoolName, modalityName }) =>
      `Olá, ${contactName}! Aqui é da ${schoolName}. Vamos agendar a sua aula experimental${
        modalityName ? ` de ${modalityName}` : ""
      }? Qual dia da semana e período (manhã, tarde ou noite) ficam melhores para você?`,
  },
  {
    id: "pre_enrollment",
    label: "Concluir Pré-matrícula",
    buildMessage: ({ contactName, schoolName, modalityName }) =>
      `Olá, ${contactName}! Tudo bem? Aqui é da secretaria da ${schoolName}. Vimos seu pré-cadastro${
        modalityName ? ` para ${modalityName}` : ""
      } e já reservamos as informações de horários e valores para finalizarmos sua matrícula. Podemos conversar por aqui?`,
  },
  {
    id: "followup",
    label: "Acompanhamento",
    buildMessage: ({ contactName, schoolName }) =>
      `Olá, ${contactName}! Passando para saber se conseguiu analisar os horários da ${schoolName}. Se quiser, posso te ajudar a escolher a turma ideal para a sua rotina.`,
  },
];

/**
 * Gera link oficial wa.me com número normalizado E.164 (sem '+') e texto codificado.
 */
export function buildOfficialWhatsAppLink(
  rawPhone: string | null | undefined,
  message: string
): string | null {
  const normalized = normalizeBrazilWhatsAppNumber(rawPhone);
  if (!normalized) return null;
  const trimmed = message.trim();
  const base = `https://wa.me/${normalized}`;
  return trimmed ? `${base}?text=${encodeURIComponent(trimmed)}` : base;
}

/**
 * Formata número normalizado (ex: "5521993576090") para leitura amigável "+55 (21) 99357-6090".
 */
export function formatBrazilWhatsAppDisplay(rawPhone: string | null | undefined): string | null {
  const normalized = normalizeBrazilWhatsAppNumber(rawPhone);
  if (!normalized) return null;
  if (normalized.startsWith("55") && normalized.length === 13) {
    return `+55 (${normalized.slice(2, 4)}) ${normalized.slice(4, 9)}-${normalized.slice(9)}`;
  }
  if (normalized.startsWith("55") && normalized.length === 12) {
    return `+55 (${normalized.slice(2, 4)}) ${normalized.slice(4, 8)}-${normalized.slice(8)}`;
  }
  return `+${normalized}`;
}
