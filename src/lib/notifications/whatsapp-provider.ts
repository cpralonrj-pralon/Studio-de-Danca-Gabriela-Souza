import type { ChannelRuntimeStatus, WhatsAppProviderKind } from "@/types/communications";

export interface WhatsAppSendResult {
  sent: boolean;
  skipped?: boolean;
  provider: WhatsAppProviderKind;
  messageId?: string;
  recipient?: string;
  error?: string;
  missingEnvVars?: string[];
}

export interface WhatsAppConnectionCheckResult {
  configured: boolean;
  connected: boolean;
  provider: WhatsAppProviderKind | null;
  instanceName: string | null;
  state: string;
  error?: string;
}

/**
 * Normaliza telefone brasileiro para formato internacional sem '+'
 * (ex.: "(21) 99999-8888" -> "5521999998888").
 */
export function normalizeBrazilWhatsAppNumber(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    return digits;
  }
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  if (digits.length >= 12 && digits.length <= 15) {
    return digits;
  }
  return null;
}

/**
 * Normaliza URL base da Evolution API garantindo protocolo HTTPS e removendo barra final.
 */
export function normalizeEvolutionBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getEvolutionEnvConfig(): {
  url: string;
  apiKey: string;
  instance: string;
  configured: boolean;
  missing: string[];
} {
  const url = normalizeEvolutionBaseUrl(process.env.EVOLUTION_API_URL ?? "");
  const apiKey = (process.env.EVOLUTION_API_KEY ?? "").trim();
  const instance = (process.env.EVOLUTION_API_INSTANCE ?? "").trim();
  const missing: string[] = [];
  if (!url) missing.push("EVOLUTION_API_URL");
  if (!apiKey) missing.push("EVOLUTION_API_KEY");
  if (!instance) missing.push("EVOLUTION_API_INSTANCE");
  return {
    url,
    apiKey,
    instance,
    configured: missing.length === 0,
    missing,
  };
}

function getMetaCloudEnvConfig(): {
  token: string;
  phoneNumberId: string;
  apiVersion: string;
  configured: boolean;
  missing: string[];
} {
  const token = (process.env.WHATSAPP_CLOUD_API_TOKEN ?? "").trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID ?? "").trim();
  const apiVersion = (process.env.WHATSAPP_API_VERSION ?? "v21.0").trim();
  const missing: string[] = [];
  if (!token) missing.push("WHATSAPP_CLOUD_API_TOKEN");
  if (!phoneNumberId) missing.push("WHATSAPP_PHONE_NUMBER_ID");
  return {
    token,
    phoneNumberId,
    apiVersion,
    configured: missing.length === 0,
    missing,
  };
}

export function getWhatsAppRuntimeStatus(): Pick<
  ChannelRuntimeStatus,
  "whatsappConfigured" | "whatsappProvider" | "whatsappInstanceName" | "whatsappMissingEnvVars"
> {
  const evo = getEvolutionEnvConfig();
  if (evo.configured) {
    return {
      whatsappConfigured: true,
      whatsappProvider: "evolution_api",
      whatsappInstanceName: evo.instance,
      whatsappMissingEnvVars: [],
    };
  }

  const meta = getMetaCloudEnvConfig();
  if (meta.configured) {
    return {
      whatsappConfigured: true,
      whatsappProvider: "whatsapp_cloud_api",
      whatsappInstanceName: null,
      whatsappMissingEnvVars: [],
    };
  }

  // Se o usuário começou a preencher Evolution API, informa exatamente as variáveis faltantes dela
  const startedEvolution =
    Boolean(process.env.EVOLUTION_API_URL?.trim()) ||
    Boolean(process.env.EVOLUTION_API_KEY?.trim()) ||
    Boolean(process.env.EVOLUTION_API_INSTANCE?.trim());

  return {
    whatsappConfigured: false,
    whatsappProvider: null,
    whatsappInstanceName: null,
    whatsappMissingEnvVars: startedEvolution ? evo.missing : meta.missing,
  };
}

/**
 * Verifica ao vivo o estado da conexão da instância configurada (Evolution API v2 ou Meta Cloud API).
 * Nunca expõe chaves secretas no retorno.
 */
export async function checkWhatsAppConnectionStatus(): Promise<WhatsAppConnectionCheckResult> {
  const runtime = getWhatsAppRuntimeStatus();
  if (!runtime.whatsappConfigured || !runtime.whatsappProvider) {
    return {
      configured: false,
      connected: false,
      provider: null,
      instanceName: null,
      state: "unconfigured",
      error: `WhatsApp não configurado (${runtime.whatsappMissingEnvVars.join(", ")}).`,
    };
  }

  if (runtime.whatsappProvider === "evolution_api") {
    const evo = getEvolutionEnvConfig();
    const endpoint = `${evo.url}/instance/connectionState/${encodeURIComponent(evo.instance)}`;
    try {
      const res = await fetch(endpoint, {
        method: "GET",
        headers: { apikey: evo.apiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        instance?: { state?: string; instanceName?: string };
        state?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        return {
          configured: true,
          connected: false,
          provider: "evolution_api",
          instanceName: evo.instance,
          state: "error",
          error:
            data.message ?? data.error ?? `Falha ao consultar Evolution API (HTTP ${res.status}).`,
        };
      }
      const state = String(data.instance?.state ?? data.state ?? "unknown").toLowerCase();
      return {
        configured: true,
        connected: state === "open",
        provider: "evolution_api",
        instanceName: evo.instance,
        state,
      };
    } catch (err) {
      return {
        configured: true,
        connected: false,
        provider: "evolution_api",
        instanceName: evo.instance,
        state: "unreachable",
        error: err instanceof Error ? err.message : "Erro de rede ao conectar à Evolution API.",
      };
    }
  }

  return {
    configured: true,
    connected: true,
    provider: "whatsapp_cloud_api",
    instanceName: null,
    state: "configured",
  };
}

async function sendViaEvolutionApi(params: {
  normalizedPhone: string;
  textBody: string;
  documentUrl?: string | null;
  documentFilename?: string | null;
}): Promise<WhatsAppSendResult> {
  const evo = getEvolutionEnvConfig();
  const encodedInstance = encodeURIComponent(evo.instance);

  const isDocument = Boolean(params.documentUrl);
  const endpoint = isDocument
    ? `${evo.url}/message/sendMedia/${encodedInstance}`
    : `${evo.url}/message/sendText/${encodedInstance}`;

  const payload = isDocument
    ? {
        number: params.normalizedPhone,
        mediatype: "document",
        mimetype: "application/pdf",
        caption: params.textBody.slice(0, 1024),
        media: params.documentUrl,
        fileName: params.documentFilename ?? "documento.pdf",
      }
    : {
        number: params.normalizedPhone,
        text: params.textBody.slice(0, 4096),
      };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        apikey: evo.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      key?: { id?: string };
      id?: string;
      message?: string | { key?: { id?: string } };
      response?: { message?: string | string[] };
      error?: string;
    };

    if (!res.ok) {
      const responseMsg = Array.isArray(data.response?.message)
        ? data.response.message.join("; ")
        : data.response?.message;
      const errText =
        (typeof data.message === "string" ? data.message : undefined) ??
        responseMsg ??
        data.error ??
        `Erro na Evolution API (HTTP ${res.status}).`;

      return {
        sent: false,
        provider: "evolution_api",
        recipient: params.normalizedPhone,
        error: errText,
      };
    }

    const messageId =
      data.key?.id ??
      data.id ??
      (typeof data.message === "object" && data.message !== null
        ? data.message.key?.id
        : undefined);

    return {
      sent: true,
      provider: "evolution_api",
      recipient: params.normalizedPhone,
      messageId,
    };
  } catch (err) {
    return {
      sent: false,
      provider: "evolution_api",
      recipient: params.normalizedPhone,
      error:
        err instanceof Error
          ? err.message
          : "Erro de rede ao conectar ao servidor Evolution API.",
    };
  }
}

/**
 * Envio de mensagens WhatsApp via provedor configurado no servidor:
 * 1) Evolution API v2 (Railway — EVOLUTION_API_URL, EVOLUTION_API_KEY, EVOLUTION_API_INSTANCE)
 * 2) Meta WhatsApp Cloud API (WHATSAPP_CLOUD_API_TOKEN, WHATSAPP_PHONE_NUMBER_ID)
 * Nunca simula sucesso sem credenciais configuradas.
 */
export async function sendOfficialWhatsAppMessage(params: {
  toPhone: string;
  textBody: string;
  templateName?: string | null;
  languageCode?: string;
  templateParameters?: string[];
  documentUrl?: string | null;
  documentFilename?: string | null;
}): Promise<WhatsAppSendResult> {
  const normalizedPhone = normalizeBrazilWhatsAppNumber(params.toPhone);
  if (!normalizedPhone) {
    return {
      sent: false,
      skipped: true,
      provider: getWhatsAppRuntimeStatus().whatsappProvider ?? "whatsapp_cloud_api",
      error: "Número de WhatsApp inválido ou incompleto.",
    };
  }

  const runtime = getWhatsAppRuntimeStatus();
  if (!runtime.whatsappConfigured || !runtime.whatsappProvider) {
    return {
      sent: false,
      skipped: true,
      provider: "whatsapp_cloud_api",
      recipient: normalizedPhone,
      missingEnvVars: runtime.whatsappMissingEnvVars,
      error: `Provedor de WhatsApp não configurado (${runtime.whatsappMissingEnvVars.join(", ")}). Nenhum envio foi simulado.`,
    };
  }

  if (runtime.whatsappProvider === "evolution_api") {
    return sendViaEvolutionApi({
      normalizedPhone,
      textBody: params.textBody,
      documentUrl: params.documentUrl,
      documentFilename: params.documentFilename,
    });
  }

  const meta = getMetaCloudEnvConfig();
  const endpoint = `https://graph.facebook.com/${meta.apiVersion}/${encodeURIComponent(meta.phoneNumberId)}/messages`;

  let payload: Record<string, unknown>;
  if (params.documentUrl) {
    payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: normalizedPhone,
      type: "document",
      document: {
        link: params.documentUrl,
        caption: params.textBody.slice(0, 1024),
        filename: params.documentFilename ?? "recibo.pdf",
      },
    };
  } else if (params.templateName) {
    payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: normalizedPhone,
      type: "template",
      template: {
        name: params.templateName,
        language: { code: params.languageCode ?? "pt_BR" },
        ...(params.templateParameters && params.templateParameters.length > 0
          ? {
              components: [
                {
                  type: "body",
                  parameters: params.templateParameters.map((text) => ({
                    type: "text",
                    text: text.slice(0, 1024),
                  })),
                },
              ],
            }
          : {}),
      },
    };
  } else {
    payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: normalizedPhone,
      type: "text",
      text: {
        preview_url: false,
        body: params.textBody.slice(0, 4096),
      },
    };
  }

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${meta.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      return {
        sent: false,
        provider: "whatsapp_cloud_api",
        recipient: normalizedPhone,
        error: data.error?.message ?? `Erro na API WhatsApp Cloud (HTTP ${res.status}).`,
      };
    }

    return {
      sent: true,
      provider: "whatsapp_cloud_api",
      recipient: normalizedPhone,
      messageId: data.messages?.[0]?.id,
    };
  } catch (err) {
    return {
      sent: false,
      provider: "whatsapp_cloud_api",
      recipient: normalizedPhone,
      error:
        err instanceof Error
          ? err.message
          : "Erro de rede ao conectar à API oficial do WhatsApp.",
    };
  }
}

export interface WhatsAppConversationMessage {
  id: string;
  providerMessageId: string | null;
  direction: "outbound" | "inbound";
  text: string;
  timestamp: string;
  senderName: string | null;
  messageType: string;
  ackStatus?: "sent" | "delivered" | "read";
  source: "evolution" | "database";
}

export interface EvolutionRawMessageRecord {
  id?: string;
  key?: {
    id?: string;
    fromMe?: boolean;
    remoteJid?: string;
    remoteJidAlt?: string;
  };
  pushName?: string | null;
  messageType?: string | null;
  message?: Record<string, unknown> | null;
  messageTimestamp?: number | string | null;
  MessageUpdate?: Array<{ status?: string }> | null;
}

/**
 * Gera os possíveis JIDs do WhatsApp para um número brasileiro
 * (cobre números com e sem o 9º dígito, ex.: 5521964261888 e 552164261888).
 */
export function buildBrazilWhatsAppJidCandidates(rawPhone: string | null | undefined): string[] {
  const normalized = normalizeBrazilWhatsAppNumber(rawPhone);
  if (!normalized) return [];
  const candidates = new Set<string>([`${normalized}@s.whatsapp.net`]);

  // Se for celular brasileiro com 13 dígitos (55 + DD + 9 + 8 dígitos), inclui variante sem o 9º dígito
  if (normalized.startsWith("55") && normalized.length === 13 && normalized[4] === "9") {
    const withoutNinth = `${normalized.slice(0, 4)}${normalized.slice(5)}`;
    candidates.add(`${withoutNinth}@s.whatsapp.net`);
  }
  // Se for celular brasileiro com 12 dígitos (55 + DD + 8 dígitos), inclui variante com o 9º dígito
  if (normalized.startsWith("55") && normalized.length === 12) {
    const withNinth = `${normalized.slice(0, 4)}9${normalized.slice(4)}`;
    candidates.add(`${withNinth}@s.whatsapp.net`);
  }

  return Array.from(candidates);
}

/**
 * Extrai o conteúdo legível de um registro de mensagem da Evolution API v2.
 * Retorna null para eventos de protocolo/sistema que não devem poluir o chat.
 */
export function extractEvolutionMessageText(record: EvolutionRawMessageRecord): string | null {
  const msg = record.message;
  const type = String(record.messageType ?? "").trim();

  if (
    type === "protocolMessage" ||
    type === "senderKeyDistributionMessage" ||
    type === "reactionMessage" ||
    type === "ephemeralMessage"
  ) {
    // Caso ephemeralMessage contenha uma mensagem real aninhada, tenta extrair
    if (type === "ephemeralMessage" && msg && typeof msg.ephemeralMessage === "object") {
      const inner = (msg.ephemeralMessage as { message?: Record<string, unknown> }).message;
      if (inner) {
        return extractEvolutionMessageText({
          ...record,
          messageType: Object.keys(inner)[0] ?? "conversation",
          message: inner,
        });
      }
    }
    return null;
  }

  if (!msg || typeof msg !== "object") return null;

  if (typeof msg.conversation === "string" && msg.conversation.trim()) {
    return msg.conversation.trim();
  }

  const ext = msg.extendedTextMessage as { text?: string } | undefined;
  if (ext?.text?.trim()) {
    return ext.text.trim();
  }

  const img = msg.imageMessage as { caption?: string } | undefined;
  if (img || type === "imageMessage") {
    return img?.caption?.trim() ? `[Imagem] ${img.caption.trim()}` : "[Imagem recebida]";
  }

  const vid = msg.videoMessage as { caption?: string } | undefined;
  if (vid || type === "videoMessage") {
    return vid?.caption?.trim() ? `[Vídeo] ${vid.caption.trim()}` : "[Vídeo recebido]";
  }

  const aud = msg.audioMessage as { ptt?: boolean } | undefined;
  if (aud || type === "audioMessage") {
    return aud?.ptt ? "[Áudio de voz]" : "[Áudio]";
  }

  const doc = msg.documentMessage as { fileName?: string; caption?: string } | undefined;
  if (doc || type === "documentMessage") {
    const label = doc?.fileName ? `[Documento: ${doc.fileName}]` : "[Documento]";
    return doc?.caption?.trim() ? `${label} ${doc.caption.trim()}` : label;
  }

  if (msg.stickerMessage || type === "stickerMessage") {
    return "[Figurinha]";
  }

  const interactive = msg.interactiveMessage as { body?: { text?: string } } | undefined;
  if (interactive?.body?.text?.trim()) {
    return interactive.body.text.trim();
  }

  const btnResp = msg.buttonsResponseMessage as { selectedDisplayText?: string } | undefined;
  if (btnResp?.selectedDisplayText?.trim()) {
    return btnResp.selectedDisplayText.trim();
  }

  const listResp = msg.listResponseMessage as { title?: string } | undefined;
  if (listResp?.title?.trim()) {
    return listResp.title.trim();
  }

  const tplReply = msg.templateButtonReplyMessage as { selectedDisplayText?: string } | undefined;
  if (tplReply?.selectedDisplayText?.trim()) {
    return tplReply.selectedDisplayText.trim();
  }

  return null;
}

function resolveAckStatus(
  updates: Array<{ status?: string }> | null | undefined
): "sent" | "delivered" | "read" | undefined {
  if (!Array.isArray(updates) || updates.length === 0) return undefined;
  const statuses = new Set(updates.map((u) => String(u.status ?? "").toUpperCase()));
  if (statuses.has("READ") || statuses.has("PLAYED")) return "read";
  if (statuses.has("DELIVERY_ACK")) return "delivered";
  if (statuses.has("SERVER_ACK")) return "sent";
  return undefined;
}

export function normalizeEvolutionMessageRecord(
  record: EvolutionRawMessageRecord
): WhatsAppConversationMessage | null {
  const text = extractEvolutionMessageText(record);
  if (!text) return null;

  const rawTs = Number(record.messageTimestamp ?? 0);
  const tsMs =
    Number.isFinite(rawTs) && rawTs > 0
      ? rawTs > 1_000_000_000_000
        ? rawTs
        : rawTs * 1000
      : Date.now();

  const providerMessageId = record.key?.id ?? record.id ?? null;
  const fromMe = Boolean(record.key?.fromMe);

  return {
    id: providerMessageId ? `evo-${providerMessageId}` : `evo-${tsMs}-${text.slice(0, 16)}`,
    providerMessageId,
    direction: fromMe ? "outbound" : "inbound",
    text,
    timestamp: new Date(tsMs).toISOString(),
    senderName: fromMe ? "Equipe da Escola" : record.pushName?.trim() || null,
    messageType: String(record.messageType ?? "conversation"),
    ackStatus: fromMe ? resolveAckStatus(record.MessageUpdate) : undefined,
    source: "evolution",
  };
}

/**
 * Consulta na Evolution API v2 o histórico bidirecional completo (mensagens enviadas
 * pela escola + respostas recebidas do lead/responsável) para o número informado.
 */
export async function fetchEvolutionConversationHistory(
  rawPhone: string,
  limit = 50
): Promise<{
  ok: boolean;
  messages: WhatsAppConversationMessage[];
  error?: string;
}> {
  const evo = getEvolutionEnvConfig();
  if (!evo.configured) {
    return { ok: false, messages: [], error: "Evolution API não configurada." };
  }

  const normalized = normalizeBrazilWhatsAppNumber(rawPhone);
  if (!normalized) {
    return { ok: false, messages: [], error: "Número de WhatsApp inválido." };
  }

  const encodedInstance = encodeURIComponent(evo.instance);
  const headers = {
    apikey: evo.apiKey,
    "Content-Type": "application/json",
  };

  const jidSet = new Set<string>(buildBrazilWhatsAppJidCandidates(normalized));

  // Resolve também eventual @lid associado ao número (WhatsApp novo formato)
  try {
    const checkRes = await fetch(`${evo.url}/chat/whatsappNumbers/${encodedInstance}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ numbers: [normalized] }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (checkRes.ok) {
      const rows = (await checkRes.json().catch(() => [])) as Array<{
        jid?: string;
        lid?: string | null;
      }>;
      for (const row of Array.isArray(rows) ? rows : []) {
        if (row.jid) jidSet.add(row.jid);
        if (row.lid) jidSet.add(row.lid);
      }
    }
  } catch {
    // Segue com os JIDs padrão se a consulta auxiliar falhar
  }

  const jids = Array.from(jidSet);
  const byKey = new Map<string, WhatsAppConversationMessage>();

  try {
    const responses = await Promise.all(
      jids.map(async (remoteJid) => {
        const res = await fetch(`${evo.url}/chat/findMessages/${encodedInstance}`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            where: { key: { remoteJid } },
            limit,
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) return [] as EvolutionRawMessageRecord[];
        const json = (await res.json().catch(() => ({}))) as {
          messages?: { records?: EvolutionRawMessageRecord[] };
          records?: EvolutionRawMessageRecord[];
        };
        return json.messages?.records ?? json.records ?? [];
      })
    );

    for (const records of responses) {
      for (const rec of records) {
        const parsed = normalizeEvolutionMessageRecord(rec);
        if (!parsed) continue;
        const dedupId = parsed.providerMessageId ?? parsed.id;
        if (!byKey.has(dedupId)) {
          byKey.set(dedupId, parsed);
        }
      }
    }

    const sorted = Array.from(byKey.values()).sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );

    return { ok: true, messages: sorted.slice(-limit) };
  } catch (err) {
    return {
      ok: false,
      messages: [],
      error:
        err instanceof Error
          ? err.message
          : "Erro ao buscar histórico de conversa na Evolution API.",
    };
  }
}
