"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cancelSaleAction } from "@/actions/sales.actions";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function CancelSaleDialog({
  saleId,
  orderNumber,
  triggerSize = "sm",
}: {
  saleId: string;
  orderNumber: string;
  triggerSize?: "sm" | "default";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleConfirm() {
    setBusy(true);
    const res = await cancelSaleAction({ sale_id: saleId, reason });
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao cancelar venda.");
      return;
    }
    toast.success(
      `Venda ${orderNumber} cancelada. ${res.data?.released_seats ?? 0} assento(s) liberado(s) no mapa.`
    );
    setOpen(false);
    setReason("");
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive" size={triggerSize}>
          <Ban className="h-3.5 w-3.5" />
          Cancelar venda
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancelar pedido {orderNumber}</DialogTitle>
          <DialogDescription>
            Esta ação registra o cancelamento permanentemente no histórico (a venda nunca é
            excluída), marca o pagamento como estornado/cancelado e libera os assentos no mapa para
            novas vendas.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="cancel-reason">Motivo do cancelamento *</Label>
          <Textarea
            id="cancel-reason"
            placeholder="Ex.: Desistência do comprador / Troca de assento solicitada na secretaria"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Voltar
          </Button>
          <Button
            variant="destructive"
            disabled={busy || reason.trim().length < 3}
            onClick={handleConfirm}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirmar cancelamento e liberar assentos
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
