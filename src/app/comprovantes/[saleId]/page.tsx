import { notFound, redirect } from "next/navigation";
import { hasPermission } from "@/lib/auth/permissions";
import { requireAuthenticatedContext } from "@/lib/auth/session";
import { getSaleReceiptData } from "@/lib/queries/sales";
import { ReceiptDocument } from "@/components/receipts/receipt-document";

export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ saleId: string }>;
}) {
  const { saleId } = await params;
  const ctx = await requireAuthenticatedContext();
  const allowed =
    hasPermission(ctx.user.role, "sales:view") || hasPermission(ctx.user.role, "portal:view");
  if (!allowed) {
    redirect("/admin/dashboard?error=acesso_negado");
  }

  // getSaleReceiptData usa cliente autenticado com RLS: responsáveis só acessam pedidos vinculados
  const receipt = await getSaleReceiptData(saleId, ctx.school.id);

  if (!receipt) {
    notFound();
  }

  return <ReceiptDocument receipt={receipt} />;
}
