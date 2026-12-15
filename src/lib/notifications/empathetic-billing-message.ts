import { formatCents, formatDateBR } from "@/lib/formatters";
import type { ChargeStatus } from "@/types/financial";

export interface EmpatheticChargeInput {
  chargeNumber: string;
  description: string;
  studentName: string;
  guardianName: string;
  dueDate: string;
  openAmountCents: number;
  status: ChargeStatus;
  schoolName: string;
}

export function buildEmpatheticChargeMessage(input: EmpatheticChargeInput): {
  subject: string;
  bodyText: string;
} {
  const guardianFirstName = input.guardianName.trim().split(/\s+/)[0] || "Responsável";
  const studentFirstName = input.studentName.trim().split(/\s+/)[0] || input.studentName;
  const dueDateBr = formatDateBR(input.dueDate);
  const amountText = formatCents(input.openAmountCents);

  if (input.status === "overdue") {
    return {
      subject: `Um lembrete carinhoso sobre ${input.description} — ${input.schoolName}`,
      bodyText: [
        `Olá, ${guardianFirstName}! Tudo bem com você e com a família? 😊`,
        "",
        `Aqui é da equipe ${input.schoolName}. Passando rapidinho com todo carinho apenas para lembrar que a cobrança "${input.description}" (${input.chargeNumber}), referente a ${studentFirstName}, com vencimento em ${dueDateBr}, ainda consta em aberto no valor de ${amountText}.`,
        "",
        `Sabemos que na correria do dia a dia essas datas passam despercebidas mesmo! Se você já realizou o pagamento, por favor desconsidere esta mensagem e, se puder, nos envie o comprovante para darmos baixa rapidinho por aqui.`,
        "",
        `Caso tenha acontecido algum imprevisto ou precise combinar uma melhor forma para acertar, é só responder esta mensagem — estamos sempre abertos a conversar e ajudar da melhor maneira possível.`,
        "",
        `Um abraço carinhoso,`,
        `Equipe ${input.schoolName} 💙`,
      ].join("\n"),
    };
  }

  if (input.status === "partially_paid") {
    return {
      subject: `Saldo restante de ${input.description} — ${input.schoolName}`,
      bodyText: [
        `Olá, ${guardianFirstName}! Tudo bem por aí? 😊`,
        "",
        `Aqui é da equipe ${input.schoolName}. Muito obrigado pelo pagamento parcial já realizado referente a "${input.description}" (${input.chargeNumber}) de ${studentFirstName}!`,
        "",
        `Estamos passando apenas com carinho para lembrar que resta um saldo em aberto de ${amountText} (vencimento em ${dueDateBr}). Se precisar de qualquer apoio, segunda via ou quiser combinar a melhor data para a quitação, é só nos avisar por aqui.`,
        "",
        `Um abraço,`,
        `Equipe ${input.schoolName} 💙`,
      ].join("\n"),
    };
  }

  return {
    subject: `Lembrete amigo: ${input.description} (venc. ${dueDateBr}) — ${input.schoolName}`,
    bodyText: [
      `Olá, ${guardianFirstName}! Tudo bem com você e com ${studentFirstName}? 😊`,
      "",
      `Aqui é da equipe ${input.schoolName}. Estamos enviando com carinho e antecedência, para facilitar sua organização, os detalhes da cobrança "${input.description}" (${input.chargeNumber}), no valor de ${amountText}, com vencimento em ${dueDateBr}.`,
      "",
      `Você pode acompanhar tudo com tranquilidade pelo Portal dos Responsáveis ou falar com a gente por aqui caso tenha qualquer dúvida ou precise de ajuda.`,
      "",
      `Agradecemos muito pela confiança e por caminhar com a gente!`,
      `Um abraço,`,
      `Equipe ${input.schoolName} 💙`,
    ].join("\n"),
  };
}
