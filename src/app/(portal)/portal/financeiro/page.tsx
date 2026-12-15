import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { formatCents } from "@/lib/formatters";
import { getPortalDataBundle } from "@/lib/queries/portal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PortalFinanceiroPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  // Agrupamento por tipo (Mensalidades, Matrículas, Eventos, Figurinos)
  const byType = new Map<string, { name: string; totalCents: number; paidCents: number; openCents: number }>();
  for (const c of bundle.charges) {
    if (c.status === "cancelled") continue;
    const prev = byType.get(c.charge_type_name) ?? {
      name: c.charge_type_name,
      totalCents: 0,
      paidCents: 0,
      openCents: 0,
    };
    prev.totalCents += c.final_amount_cents;
    prev.paidCents += c.paid_amount_cents;
    prev.openCents += Math.max(c.final_amount_cents - c.paid_amount_cents, 0);
    byType.set(c.charge_type_name, prev);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight">Resumo Financeiro</h1>
          <p className="text-sm text-muted-foreground">
            Acompanhe mensalidades, taxas de matrícula, eventos, figurinos e inadimplência.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/portal/recibos">Ver Recibos PDF</Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/portal/cobrancas">Ir para Cobranças</Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Pago</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-emerald-700">
              {formatCents(bundle.summary.paidAmountCents)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Saldo em Aberto</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatCents(bundle.summary.openAmountCents)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Em Atraso (Inadimplência)</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-destructive">
              {formatCents(bundle.summary.overdueAmountCents)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Demonstrativo por Tipo de Cobrança</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {byType.size === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum lançamento financeiro registrado.</p>
          ) : (
            Array.from(byType.values()).map((row) => (
              <div
                key={row.name}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-xs"
              >
                <span className="font-semibold text-sm">{row.name}</span>
                <div className="flex gap-4 tabular-nums">
                  <span>Emitido: {formatCents(row.totalCents)}</span>
                  <span className="text-emerald-700">Pago: {formatCents(row.paidCents)}</span>
                  <span className="font-semibold">Aberto: {formatCents(row.openCents)}</span>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
