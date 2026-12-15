import Link from "next/link";
import { ShoppingCart, Ticket } from "lucide-react";
import { PortalTicketsClient } from "@/components/portal/portal-tickets-client";
import { requirePermission } from "@/lib/auth/session";
import { getPortalDataBundle } from "@/lib/queries/portal";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PortalMeusIngressosPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0b2454]">
            Meus Ingressos
          </h1>
          <p className="text-sm text-muted-foreground">
            Consulte seus ingressos digitais individuais com QR Code assinado, identifique os
            portadores, baixe em PDF, compartilhe ou envie por e-mail.
          </p>
        </div>
        <Button size="sm" asChild>
          <Link href="/portal/comprar-ingressos">
            <ShoppingCart className="h-4 w-4" /> Comprar Ingressos
          </Link>
        </Button>
      </div>

      {bundle.ticketOrders.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Ticket className="mx-auto mb-2 h-7 w-7 opacity-50" />
            Nenhum ingresso vinculado à sua conta até o momento.
          </CardContent>
        </Card>
      ) : (
        <PortalTicketsClient
          orders={bundle.ticketOrders}
          defaultEmail={bundle.guardian?.email ?? ctx.user.email}
        />
      )}
    </div>
  );
}
