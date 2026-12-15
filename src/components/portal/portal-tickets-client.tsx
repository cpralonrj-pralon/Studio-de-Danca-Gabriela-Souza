"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  MapPin,
  QrCode,
  Save,
  Share2,
  User,
} from "lucide-react";
import { toast } from "sonner";
import {
  getDigitalTicketSignedQrAction,
  sendDigitalTicketByEmailAction,
  updateTicketHolderNameAction,
  type SignedDigitalTicketView,
} from "@/actions/digital-tickets.actions";
import {
  formatCents,
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  SALE_STATUS_LABELS,
} from "@/lib/formatters";
import { downloadDigitalTicketPdf } from "@/lib/pdf/digital-ticket-pdf";
import { formatTicketSeatDisplay } from "@/lib/venue-presets/lonas-culturais";
import type { PortalTicketOrderItem } from "@/lib/queries/portal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export function PortalTicketsClient({
  orders,
  defaultEmail,
}: {
  orders: PortalTicketOrderItem[];
  defaultEmail: string;
}) {
  const router = useRouter();
  const [activeTicket, setActiveTicket] = useState<SignedDigitalTicketView | null>(null);
  const [loadingItemId, setLoadingItemId] = useState<string | null>(null);
  const [holderDrafts, setHolderDrafts] = useState<Record<string, string>>({});
  const [savingHolderId, setSavingHolderId] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState<string>(defaultEmail);
  const [sendingEmail, setSendingEmail] = useState<boolean>(false);

  async function openTicketQr(saleItemId: string, downloadImmediately = false) {
    setLoadingItemId(saleItemId);
    try {
      const res = await getDigitalTicketSignedQrAction(saleItemId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (downloadImmediately) {
        downloadDigitalTicketPdf(res.data);
        toast.success("PDF do ingresso baixado!");
      } else {
        setActiveTicket(res.data);
      }
    } finally {
      setLoadingItemId(null);
    }
  }

  async function handleSaveHolder(saleItemId: string) {
    const name = (holderDrafts[saleItemId] ?? "").trim();
    if (name.length < 2) {
      toast.error("Informe o nome completo do portador.");
      return;
    }
    setSavingHolderId(saleItemId);
    try {
      const res = await updateTicketHolderNameAction({
        sale_item_id: saleItemId,
        holder_name: name,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Portador do ingresso atualizado!");
      router.refresh();
    } finally {
      setSavingHolderId(null);
    }
  }

  async function handleShare(ticket: SignedDigitalTicketView) {
    const seatLabel = formatTicketSeatDisplay(ticket.rowLabel, ticket.seatNumber);
    const shareText = `Ingresso ${ticket.eventTitle} (${ticket.orderNumber}) — ${ticket.floorName} · ${ticket.sectorName} · ${seatLabel}${ticket.holderName ? ` · Portador: ${ticket.holderName}` : ""}`;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `Ingresso — ${ticket.eventTitle}`, text: shareText });
        return;
      } catch {
        // Fallback para copiar
      }
    }
    await navigator.clipboard.writeText(shareText);
    toast.success("Resumo do ingresso copiado para compartilhar!");
  }

  async function handleSendEmail() {
    if (!activeTicket) return;
    setSendingEmail(true);
    try {
      const res = await sendDigitalTicketByEmailAction({
        sale_item_id: activeTicket.saleItemId,
        recipient_email: emailInput,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Ingresso enviado para ${res.data.sentTo}!`);
    } finally {
      setSendingEmail(false);
    }
  }

  return (
    <>
      <div className="space-y-4">
        {orders.map((ord) => {
          const isConfirmed = ord.status === "confirmed";
          return (
            <Card key={ord.id} className="border-blue-100 shadow-sm">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-lg text-[#0b2454]">{ord.event_title}</CardTitle>
                      <Badge variant={isConfirmed ? "success" : "destructive"}>
                        {SALE_STATUS_LABELS[ord.status as keyof typeof SALE_STATUS_LABELS] ??
                          ord.status}
                      </Badge>
                    </div>
                    <CardDescription className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className="font-mono font-semibold text-slate-700">
                        Pedido {ord.order_number}
                      </span>
                      {ord.event_date && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {formatDateBR(ord.event_date)}
                          {ord.event_time ? ` às ${formatTimeBR(ord.event_time)}` : ""}
                        </span>
                      )}
                      {ord.venue_name && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" />
                          {ord.venue_name}
                        </span>
                      )}
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-right text-xs">
                      <p className="text-sm font-bold text-[#0b2454] tabular-nums">
                        {formatCents(ord.total_cents)}
                      </p>
                      <p className="text-muted-foreground">
                        Comprado em {formatDateTimeBR(ord.sold_at)}
                      </p>
                    </div>
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/comprovantes/${ord.id}`} target="_blank">
                        Comprovante
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent>
                {ord.items.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Consulte os assentos no comprovante completo do pedido.
                  </p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {ord.items.map((item) => {
                      const canUseTicket = isConfirmed && item.status === "active";
                      const isBusy = loadingItemId === item.id;
                      return (
                        <div
                          key={item.id}
                          className="flex flex-col justify-between space-y-3 rounded-xl border border-blue-100 bg-blue-50/30 p-3.5 text-xs"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-bold text-sm text-[#0b2454]">
                                {formatTicketSeatDisplay(item.row_label, item.seat_number)}
                              </p>
                              {item.checked_in_at ? (
                                <Badge variant="success" className="gap-1 text-[10px]">
                                  <CheckCircle2 className="h-3 w-3" /> Validado
                                </Badge>
                              ) : (
                                <Badge variant={canUseTicket ? "outline" : "destructive"}>
                                  {canUseTicket ? "Válido" : "Cancelado"}
                                </Badge>
                              )}
                            </div>

                            <p className="text-muted-foreground">
                              {item.floor_name} · {item.sector_name} ·{" "}
                              <strong className="text-[#1d4ed8]">
                                {formatCents(item.unit_price_cents)}
                              </strong>
                            </p>

                            <p className="font-mono text-[11px] text-muted-foreground">
                              Cód: {item.ticket_code.slice(0, 8).toUpperCase()}
                            </p>

                            {/* Identificação do portador */}
                            {canUseTicket && (
                              <div className="flex items-center gap-1.5 pt-1">
                                <User className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                                <Input
                                  value={holderDrafts[item.id] ?? item.holder_name ?? ""}
                                  onChange={(e) =>
                                    setHolderDrafts((prev) => ({
                                      ...prev,
                                      [item.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Nome do portador"
                                  className="h-7 bg-white text-xs"
                                />
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="outline"
                                  className="h-7 w-7 shrink-0"
                                  disabled={savingHolderId === item.id}
                                  onClick={() => void handleSaveHolder(item.id)}
                                  title="Salvar portador"
                                >
                                  {savingHolderId === item.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Save className="h-3 w-3" />
                                  )}
                                </Button>
                              </div>
                            )}
                          </div>

                          {canUseTicket && (
                            <div className="flex flex-wrap gap-1.5 border-t border-blue-100 pt-2.5">
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 flex-1 text-[11px]"
                                disabled={isBusy}
                                onClick={() => void openTicketQr(item.id, false)}
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <QrCode className="h-3 w-3" />
                                )}
                                Ver QR Code
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                disabled={isBusy}
                                onClick={() => void openTicketQr(item.id, true)}
                              >
                                <Download className="h-3 w-3" />
                                PDF
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Modal do Ingresso Digital com QR Code Assinado */}
      <Dialog open={Boolean(activeTicket)} onOpenChange={(o) => !o && setActiveTicket(null)}>
        <DialogContent className="max-w-md">
          {activeTicket && (
            <>
              <DialogHeader>
                <DialogTitle className="font-serif text-lg text-[#0b2454]">
                  {activeTicket.eventTitle}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Pedido {activeTicket.orderNumber} · {activeTicket.floorName} ·{" "}
                  {activeTicket.sectorName} ·{" "}
                  {formatTicketSeatDisplay(activeTicket.rowLabel, activeTicket.seatNumber)}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-center">
                <div className="mx-auto w-fit rounded-2xl border-2 border-blue-100 bg-white p-3 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeTicket.qrDataUrl}
                    alt={`QR Code do assento ${activeTicket.rowLabel}${activeTicket.seatNumber}`}
                    className="h-56 w-56"
                  />
                </div>

                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-[#0b2454]">
                    Apresente este QR Code na portaria do teatro
                  </p>
                  {activeTicket.holderName && (
                    <p className="text-slate-700">Portador: {activeTicket.holderName}</p>
                  )}
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {activeTicket.ticketCode.toUpperCase()}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      downloadDigitalTicketPdf(activeTicket);
                      toast.success("PDF do ingresso baixado!");
                    }}
                  >
                    <Download className="h-3.5 w-3.5" /> Baixar PDF
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleShare(activeTicket)}
                  >
                    <Share2 className="h-3.5 w-3.5" /> Compartilhar
                  </Button>
                </div>

                <div className="space-y-2 border-t pt-3 text-left">
                  <p className="text-xs font-semibold text-slate-700">Enviar ingresso por e-mail</p>
                  <div className="flex gap-2">
                    <Input
                      type="email"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="email@exemplo.com"
                      className="h-8 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 shrink-0"
                      disabled={sendingEmail}
                      onClick={() => void handleSendEmail()}
                    >
                      {sendingEmail ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Mail className="h-3.5 w-3.5" />
                      )}
                      Enviar
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
