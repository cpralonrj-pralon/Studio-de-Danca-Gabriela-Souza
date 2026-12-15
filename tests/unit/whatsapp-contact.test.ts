import { describe, expect, it } from "vitest";
import {
  buildOfficialWhatsAppLink,
  formatBrazilWhatsAppDisplay,
  WHATSAPP_LEAD_TEMPLATES,
} from "@/lib/notifications/whatsapp-contact";
import {
  buildBrazilWhatsAppJidCandidates,
  extractEvolutionMessageText,
  normalizeEvolutionMessageRecord,
} from "@/lib/notifications/whatsapp-provider";

describe("Módulo de Contato WhatsApp (Leads e Ficha do Aluno)", () => {
  it("normaliza telefone brasileiro e gera link oficial wa.me com mensagem codificada", () => {
    const link = buildOfficialWhatsAppLink("21993576090", "Olá Leila! Tudo bem?");
    expect(link).toBe("https://wa.me/5521993576090?text=Ol%C3%A1%20Leila!%20Tudo%20bem%3F");

    expect(formatBrazilWhatsAppDisplay("21993576090")).toBe("+55 (21) 99357-6090");
    expect(formatBrazilWhatsAppDisplay("(11) 3333-4444")).toBe("+55 (11) 3333-4444");
    expect(buildOfficialWhatsAppLink("123", "teste")).toBeNull();
  });

  it("gera mensagens personalizadas nos 4 modelos rápidos de atendimento", () => {
    expect(WHATSAPP_LEAD_TEMPLATES).toHaveLength(4);
    for (const tpl of WHATSAPP_LEAD_TEMPLATES) {
      const msg = tpl.buildMessage({
        contactName: "Leila",
        schoolName: "Studio Gabriela Souza",
        modalityName: "Ballet Clássico",
      });
      expect(msg).toContain("Leila");
      expect(msg).toContain("Studio Gabriela Souza");
    }
  });

  it("gera JIDs candidatos brasileiros com e sem o 9º dígito para sincronizar histórico", () => {
    const jids = buildBrazilWhatsAppJidCandidates("(21) 96426-1888");
    expect(jids).toContain("5521964261888@s.whatsapp.net");
    expect(jids).toContain("552164261888@s.whatsapp.net");
  });

  it("extrai mensagens recebidas e enviadas da Evolution API e ignora ruído de protocolo", () => {
    const inbound = normalizeEvolutionMessageRecord({
      key: { id: "MSG-IN-1", fromMe: false, remoteJid: "5521964261888@s.whatsapp.net" },
      pushName: "Amanda",
      messageType: "extendedTextMessage",
      message: { extendedTextMessage: { text: "Oi! Quero agendar aula experimental sábado." } },
      messageTimestamp: 1797212600,
    });
    expect(inbound).not.toBeNull();
    expect(inbound?.direction).toBe("inbound");
    expect(inbound?.senderName).toBe("Amanda");
    expect(inbound?.text).toBe("Oi! Quero agendar aula experimental sábado.");

    const outbound = normalizeEvolutionMessageRecord({
      key: { id: "MSG-OUT-1", fromMe: true, remoteJid: "5521964261888@s.whatsapp.net" },
      messageType: "conversation",
      message: { conversation: "Combinado! Esperamos você às 10h." },
      messageTimestamp: 1797212650,
      MessageUpdate: [{ status: "SERVER_ACK" }, { status: "DELIVERY_ACK" }],
    });
    expect(outbound?.direction).toBe("outbound");
    expect(outbound?.ackStatus).toBe("delivered");

    expect(
      extractEvolutionMessageText({
        messageType: "audioMessage",
        message: { audioMessage: { ptt: true } },
      })
    ).toBe("[Áudio de voz]");

    expect(
      extractEvolutionMessageText({
        messageType: "protocolMessage",
        message: { protocolMessage: { type: 0 } },
      })
    ).toBeNull();
  });
});
