import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { getBillingReceiptById } from "@/lib/queries/financial";
import { BillingReceiptDocument } from "@/components/financial/billing-receipt-document";

export default async function BillingReceiptDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requirePermission("billing:view");
  const receipt = await getBillingReceiptById(id, ctx.school.id);

  if (!receipt) {
    notFound();
  }

  return <BillingReceiptDocument receipt={receipt} />;
}
