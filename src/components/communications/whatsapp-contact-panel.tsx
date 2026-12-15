"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageCircle,
  Radio,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import {
  getWhatsAppConversationAction,
  sendLeadOrStudentWhatsAppAction,
} from "@/actions/whatsapp-contact.actions";
import { formatDateTimeBR } from "@/lib/formatters";
import {
  formatBrazilWhatsAppDisplay,
  WHATSAPP_LEAD_TEMPLATES,
} from "@/lib/notifications/whatsapp-contact";
import type { WhatsAppConversationMessage } from "@/lib/notifications/whatsapp-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export interface WhatsAppHistoryItem {
  id: string;
  body: string;
  status: string;
  sent_at: string | null;
  created_at: string;
}

export function WhatsAppContactPanel({
  contactName,
  defaultPhone,
  schoolName,
  modalityName,
  studentId,
  guardianId,
  leadId,
  whatsappApiConfigured = false,
  recentMessages = [],
  compact = false,
}: {
  contactName: string;
  defaultPhone: string | null | undefined;
  schoolName: string;
  modalityName?: string | null;
  studentId?: string | null;
  guardianId?: string | null;
  leadId?: string | null;
  whatsappApiConfigured?: boolean;
  recentMessages?: WhatsAppHistoryItem[];
  compact?: boolean;
}) {
  const router = useRouter();
  const firstName = useMemo(() => contactName.trim().split(/\s+/)[0] || contactName, [contactName]);

  const [phone, setPhone] = useState(defaultPhone ?? "");
  const [message, setMessage] = useState(() =>
    WHATSAPP_LEAD_TEMPLATES[0].buildMessage({
      contactName: firstName,
      schoolName,
      modalityName,
    })
  );

  // Converte histórico inicial passado pelo SSR como fallback imediato antes da sincronização ao vivo
  const initialMessages = useMemo<WhatsAppConversationMessage[]>(
    () =>
      [...recentMessages]
        .reverse()
        .map((m) => ({
          id: m.id,
          providerMessageId: null,
          direction: "outbound" as const,
          text: m.body,
          timestamp: m.sent_at || m.created_at,
          senderName: "Equipe da Escola",
          messageType: "conversation",
          source: "database" as const,
        })),
    [recentMessages]
  );

  const [messages, setMessages] = useState<WhatsAppConversationMessage[]>(initialMessages);
  const [loadingChat, setLoadingChat] = useState(false);
  const [syncedLive, setSyncedLive] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const chatContainerRef = useRef<HTMLDivElement | null>(null);
  const previousInboundCountRef = useRef<number | null>(null);

  const formattedDisplay = formatBrazilWhatsAppDisplay(phone);

  const scrollChatToBottom = useCallback(() => {
    const el = chatContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  const syncConversation = useCallback(
    async (silent = false) => {
      if (!formatBrazilWhatsAppDisplay(phone)) return;
      if (!silent) setLoadingChat(true);
      try {
        const res = await getWhatsAppConversationAction({
          phone,
          contactName,
          leadId: leadId ?? null,
          studentId: studentId ?? null,
          guardianId: guardianId ?? null,
        });
        if (!res.ok) {
          if (!silent) setSyncWarning(res.error);
          return;
        }

        const nextMessages = res.data.messages;
        const inboundCount = nextMessages.filter((m) => m.direction === "inbound").length;

        if (
          previousInboundCountRef.current !== null &&
          inboundCount > previousInboundCountRef.current
        ) {
          toast.info(`Nova resposta de ${firstName} no WhatsApp!`);
        }
        previousInboundCountRef.current = inboundCount;

        setMessages((prev) => {
          const prevLast = prev[prev.length - 1]?.id;
          const nextLast = nextMessages[nextMessages.length - 1]?.id;
          if (prev.length !== nextMessages.length || prevLast !== nextLast) {
            setTimeout(scrollChatToBottom, 40);
          }
          return nextMessages;
        });
        setSyncedLive(res.data.syncedFromEvolution);
        setLastSyncedAt(res.data.lastSyncedAt);
        setSyncWarning(res.data.warning ?? null);
      } finally {
        if (!silent) setLoadingChat(false);
      }
    },
    [contactName, firstName, guardianId, leadId, phone, scrollChatToBottom, studentId]
  );

  // Carrega a conversa completa ao abrir o atendimento e mantém sincronização a cada 5 segundos
  useEffect(() => {
    if (!formattedDisplay) return;
    previousInboundCountRef.current = null;
    const initTimer = setTimeout(() => {
      void syncConversation(false);
    }, 60);

    const pollInterval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void syncConversation(true);
    }, 5_000);

    return () => {
      clearTimeout(initTimer);
      clearInterval(pollInterval);
    };
  }, [formattedDisplay, syncConversation]);

  function applyTemplate(templateId: string) {
    const tpl = WHATSAPP_LEAD_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setMessage(
      tpl.buildMessage({
        contactName: firstName,
        schoolName,
        modalityName,
      })
    );
  }

  function handleSend(mode: "api" | "whatsapp_link") {
    if (!phone.trim()) {
      toast.error("Informe o número de WhatsApp com DDD antes de enviar.");
      return;
    }
    if (!message.trim()) {
      toast.error("Escreva uma mensagem antes de enviar.");
      return;
    }

    const outgoingText = message.trim();

    startTransition(async () => {
      const res = await sendLeadOrStudentWhatsAppAction({
        phone,
        message: outgoingText,
        mode,
        recipientName: contactName,
        studentId: studentId ?? null,
        guardianId: guardianId ?? null,
        leadId: leadId ?? null,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      const optimisticMsg: WhatsAppConversationMessage = {
        id: res.data.messageId ? `evo-${res.data.messageId}` : `local-${Date.now()}`,
        providerMessageId: res.data.messageId ?? null,
        direction: "outbound",
        text: outgoingText,
        timestamp: res.data.sentAt,
        senderName: "Equipe da Escola",
        messageType: "conversation",
        ackStatus: mode === "api" ? "sent" : undefined,
        source: mode === "api" ? "evolution" : "database",
      };

      setMessages((prev) => [...prev, optimisticMsg]);
      setMessage("");
      setTimeout(scrollChatToBottom, 40);

      if (mode === "whatsapp_link") {
        window.open(res.data.whatsappUrl, "_blank", "noopener,noreferrer");
        toast.success("Conversa aberta no WhatsApp e contato registrado no histórico!");
      } else {
        toast.success("Mensagem enviada direto pelo WhatsApp!");
        setTimeout(() => void syncConversation(true), 1200);
      }

      router.refresh();
    });
  }

  const inboundTotal = useMemo(
    () => messages.filter((m) => m.direction === "inbound").length,
    [messages]
  );

  return (
    <Card className="border-blue-200/80 bg-gradient-to-b from-blue-50/40 to-white">
      <CardHeader className={compact ? "pb-3" : undefined}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs">
              <MessageCircle className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base text-[#0b2454]">
                Conversa por WhatsApp
              </CardTitle>
              <CardDescription className="text-xs">
                Envie mensagens e acompanhe as respostas de {contactName} em tempo real.
              </CardDescription>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={whatsappApiConfigured ? "success" : "outline"} className="gap-1 text-[10px]">
              {whatsappApiConfigured && <Radio className="h-2.5 w-2.5 animate-pulse" />}
              {syncedLive
                ? "Chat ao vivo (5s)"
                : whatsappApiConfigured
                  ? "WhatsApp API ativa"
                  : "Atendimento Direto"}
            </Badge>
            {inboundTotal > 0 && (
              <Badge variant="default" className="text-[10px]">
                {inboundTotal} {inboundTotal === 1 ? "resposta" : "respostas"}
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Telefone com validação visual + botão de atualizar conversa */}
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor={`wa-phone-${studentId ?? leadId ?? "contact"}`} className="text-xs">
              Número do WhatsApp (com DDD)
            </Label>
            <Input
              id={`wa-phone-${studentId ?? leadId ?? "contact"}`}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(21) 99999-9999"
              className="bg-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 pb-0.5">
            {formattedDisplay ? (
              <Badge variant="success" className="gap-1 text-xs">
                <CheckCircle2 className="h-3 w-3" />
                {formattedDisplay}
              </Badge>
            ) : (
              <Badge variant="warning" className="text-xs">
                Informe DDD + número
              </Badge>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loadingChat || !formattedDisplay}
              onClick={() => void syncConversation(false)}
              className="h-8 bg-white px-2.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingChat ? "animate-spin" : ""}`} />
              Atualizar
            </Button>
          </div>
        </div>

        {/* Histórico bidirecional estilo chat (respostas do lead à esquerda + equipe à direita) */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#0b2454]">
              Histórico da conversa ({messages.length})
            </span>
            {lastSyncedAt && (
              <span className="text-[11px] text-muted-foreground">
                Sincronizado às {new Date(lastSyncedAt).toLocaleTimeString("pt-BR")}
              </span>
            )}
          </div>

          {syncWarning && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
              Aviso de sincronização: {syncWarning}
            </p>
          )}

          <div
            ref={chatContainerRef}
            className="max-h-72 min-h-[160px] space-y-2.5 overflow-y-auto rounded-xl border border-blue-100 bg-slate-50/90 p-3"
          >
            {loadingChat && messages.length === 0 ? (
              <div className="flex h-36 items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-[#1d4ed8]" />
                Carregando histórico de mensagens do WhatsApp...
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-36 flex-col items-center justify-center gap-1 text-center text-xs text-muted-foreground">
                <MessageCircle className="h-5 w-5 text-blue-300" />
                <p>Nenhuma mensagem trocada ainda com este número.</p>
                <p className="text-[11px]">
                  Envie a primeira mensagem abaixo — assim que {firstName} responder, a resposta
                  aparecerá aqui automaticamente.
                </p>
              </div>
            ) : (
              messages.map((item) => {
                const isOutbound = item.direction === "outbound";
                return (
                  <div
                    key={item.id}
                    className={`flex flex-col ${isOutbound ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs shadow-2xs ${
                        isOutbound
                          ? "rounded-br-xs bg-[#0b2454] text-white"
                          : "rounded-bl-xs border border-blue-200 bg-white text-slate-800"
                      }`}
                    >
                      <p
                        className={`mb-0.5 text-[10px] font-semibold ${
                          isOutbound ? "text-blue-200" : "text-[#1d4ed8]"
                        }`}
                      >
                        {isOutbound ? "Equipe da Escola" : item.senderName || contactName}
                      </p>
                      <p className="whitespace-pre-line break-words leading-relaxed">{item.text}</p>
                      <div
                        className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                          isOutbound ? "text-blue-200/90" : "text-muted-foreground"
                        }`}
                      >
                        <span>{formatDateTimeBR(item.timestamp)}</span>
                        {isOutbound && item.ackStatus === "read" && (
                          <CheckCheck className="h-3 w-3 text-sky-300" aria-label="Lida" />
                        )}
                        {isOutbound && item.ackStatus === "delivered" && (
                          <CheckCheck className="h-3 w-3 text-blue-200" aria-label="Entregue" />
                        )}
                        {isOutbound && item.ackStatus === "sent" && (
                          <Check className="h-3 w-3 text-blue-200" aria-label="Enviada" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Modelos rápidos de mensagem */}
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1 text-xs text-muted-foreground">
            <Sparkles className="h-3 w-3 text-blue-600" />
            Modelos prontos de atendimento
          </Label>
          <div className="flex flex-wrap gap-1.5">
            {WHATSAPP_LEAD_TEMPLATES.map((tpl) => (
              <Button
                key={tpl.id}
                type="button"
                size="sm"
                variant="outline"
                className="h-7 bg-white text-xs"
                onClick={() => applyTemplate(tpl.id)}
              >
                {tpl.label}
              </Button>
            ))}
          </div>
        </div>

        {/* Caixa de nova mensagem */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor={`wa-msg-${studentId ?? leadId ?? "contact"}`} className="text-xs">
              Nova mensagem (Ctrl+Enter para enviar)
            </Label>
            <span className="text-[11px] text-muted-foreground">{message.length} caracteres</span>
          </div>
          <Textarea
            id={`wa-msg-${studentId ?? leadId ?? "contact"}`}
            rows={compact ? 2 : 3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && whatsappApiConfigured) {
                e.preventDefault();
                handleSend("api");
              }
            }}
            placeholder={`Digite sua resposta para ${firstName}...`}
            className="bg-white text-sm"
          />
        </div>

        {/* Botões de disparo */}
        <div className="flex flex-wrap items-center gap-2">
          {whatsappApiConfigured && (
            <Button
              type="button"
              disabled={isPending || !formattedDisplay}
              onClick={() => handleSend("api")}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Enviar direto pelo WhatsApp
            </Button>
          )}

          <Button
            type="button"
            variant={whatsappApiConfigured ? "outline" : "default"}
            disabled={isPending || !formattedDisplay}
            onClick={() => handleSend("whatsapp_link")}
            className={
              whatsappApiConfigured
                ? undefined
                : "bg-emerald-600 text-white hover:bg-emerald-700"
            }
          >
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ExternalLink className="h-4 w-4" />
            )}
            Abrir no WhatsApp Web
          </Button>
        </div>

        {!whatsappApiConfigured && (
          <p className="text-[11px] text-muted-foreground">
            Ao clicar em <strong>Abrir no WhatsApp Web</strong>, a conversa abre já com a mensagem
            preenchida e o atendimento fica salvo automaticamente no histórico. Para disparo 100%
            automático e recebimento de respostas aqui no painel, configure{" "}
            <code>EVOLUTION_API_URL</code>, <code>EVOLUTION_API_KEY</code> e{" "}
            <code>EVOLUTION_API_INSTANCE</code>.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
