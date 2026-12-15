"use client";

import { useState } from "react";
import { Loader2, Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { resendReceiptEmailAction } from "@/actions/sales.actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function SendReceiptEmailDialog({
  saleId,
  orderNumber,
  defaultEmail,
  buttonLabel = "Enviar por e-mail",
  buttonVariant = "outline",
  buttonSize = "sm",
}: {
  saleId: string;
  orderNumber: string;
  defaultEmail?: string | null;
  buttonLabel?: string;
  buttonVariant?: "default" | "outline" | "secondary" | "ghost";
  buttonSize?: "sm" | "default";
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(defaultEmail ?? "");
  const [sending, setSending] = useState(false);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) {
      toast.error("Informe o e-mail de destino.");
      return;
    }

    setSending(true);
    const res = await resendReceiptEmailAction({
      sale_id: saleId,
      recipient_email: email.trim(),
    });
    setSending(false);

    if (!res.success) {
      toast.error(res.error ?? "Não foi possível enviar o comprovante por e-mail.");
      return;
    }

    toast.success(`Comprovante do pedido ${orderNumber} enviado para ${email.trim()}!`);
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={buttonVariant} size={buttonSize}>
          <Mail className="h-4 w-4" />
          {buttonLabel}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Enviar Comprovante por E-mail</DialogTitle>
          <DialogDescription>
            Envia o comprovante HTML do pedido <strong>{orderNumber}</strong> com QR Code e PDF em
            anexo.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSend} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={`email-${saleId}`}>E-mail do comprador *</Label>
            <Input
              id={`email-${saleId}`}
              type="email"
              required
              placeholder="cliente@exemplo.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={sending}>
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Enviar agora
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
