import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  buildSignedTicketQrPayload,
  parseAndVerifyTicketGateInput,
} from "@/lib/ticketing/ticket-qr-crypto";

const SAMPLE_UUID = "550e8400-e29b-41d4-a716-446655440000";

describe("Fase 6 — Ingressos Digitais, QR Code Assinado HMAC (Sem PII) e Portaria", () => {
  it("gera payload BT1.<uuid>.<hmac16> determinístico, sem expor dados pessoais (zero PII)", () => {
    const payload = buildSignedTicketQrPayload(SAMPLE_UUID.toUpperCase());
    expect(payload).toMatch(
      /^BT1\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9a-f]{16}$/
    );
    // Garante que apenas o UUID e o MAC constam no payload (nenhum JSON, nome, CPF ou e-mail)
    expect(payload.includes("@")).toBe(false);
    expect(payload.includes("{")).toBe(false);
    expect(payload.length).toBeLessThan(64);
  });

  it("valida assinatura criptográfica HMAC legítima e rejeita qualquer adulteração com invalid_signature", () => {
    const signed = buildSignedTicketQrPayload(SAMPLE_UUID);
    const verified = parseAndVerifyTicketGateInput(signed);
    expect(verified).toEqual({
      ok: true,
      ticketCode: SAMPLE_UUID,
      signatureVerified: true,
    });

    // Adultera o último dígito hexadecimal da assinatura
    const lastChar = signed.slice(-1);
    const tamperedChar = lastChar === "a" ? "b" : "a";
    const tampered = `${signed.slice(0, -1)}${tamperedChar}`;
    const rejected = parseAndVerifyTicketGateInput(tampered);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.reason).toBe("invalid_signature");
    }

    // Troca o UUID mantendo a assinatura de outro ingresso
    const otherUuid = "11111111-2222-4333-8444-555555555555";
    const swapped = `BT1.${otherUuid}.${signed.split(".")[2]}`;
    const swappedRes = parseAndVerifyTicketGateInput(swapped);
    expect(swappedRes.ok).toBe(false);
    if (!swappedRes.ok) {
      expect(swappedRes.reason).toBe("invalid_signature");
    }
  });

  it("aceita payload JSON legado da Bilheteria V1 e UUID digitado manualmente na portaria", () => {
    const legacyJson = JSON.stringify({
      ticket: SAMPLE_UUID,
      order: "BT-2026-0001",
    });
    const parsedLegacy = parseAndVerifyTicketGateInput(legacyJson);
    expect(parsedLegacy).toEqual({
      ok: true,
      ticketCode: SAMPLE_UUID,
      signatureVerified: false,
    });

    const parsedManualUuid = parseAndVerifyTicketGateInput(`  ${SAMPLE_UUID.toUpperCase()}  `);
    expect(parsedManualUuid).toEqual({
      ok: true,
      ticketCode: SAMPLE_UUID,
      signatureVerified: false,
    });

    const parsedManualBt1 = parseAndVerifyTicketGateInput(`BT1.${SAMPLE_UUID}`);
    expect(parsedManualBt1).toEqual({
      ok: true,
      ticketCode: SAMPLE_UUID,
      signatureVerified: false,
    });
  });

  it("rejeita entradas vazias ou malformadas com invalid_format", () => {
    for (const bad of ["", "   ", "BT1.nao-e-uuid.abcdef0123456789", "BT1.a.b.c", "{json-quebrado", "12345"]) {
      const res = parseAndVerifyTicketGateInput(bad);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe("invalid_format");
      }
    }
  });
});
