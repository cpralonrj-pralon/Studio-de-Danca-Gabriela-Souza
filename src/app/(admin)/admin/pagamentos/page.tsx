import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getBillingPaymentsList } from "@/lib/queries/financial";
import { PageHeader } from "@/components/layout/page-header";
import { BillingPaymentsManager } from "@/components/financial/billing-payments-manager";
import { Button } from "@/components/ui/button";

export default async function BillingPaymentsPage() {
  const ctx = await requirePermission("billing:view");
  const canManage = hasPermission(ctx.user.role, "billing:manage");
  const res = await getBillingPaymentsList(ctx.school.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pagamentos Escolares"
        description="Histórico rastreável de recebimentos (PIX, cartão, dinheiro, transferência), alocações e estornos."
        actions={
          canManage ? (
            <Button asChild size="sm">
              <Link href="/admin/cobrancas">
                <Plus className="h-4 w-4" />
                Registrar Baixa em Cobranças
              </Link>
            </Button>
          ) : null
        }
      />

      {res.schemaMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0008_financial_billing.sql</code> no
          Supabase SQL Editor para ativar este módulo.
        </div>
      )}

      <BillingPaymentsManager payments={res.items} canManage={canManage} />
    </div>
  );
}
