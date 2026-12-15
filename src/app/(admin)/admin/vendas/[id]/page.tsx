import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSaleReceiptData } from "@/lib/queries/sales";
import {
  formatCents,
  formatDateBR,
  formatDateTimeBR,
  formatTimeBR,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  SALE_STATUS_LABELS,
  SALE_TYPE_LABELS,
} from "@/lib/formatters";
import { PageHeader } from "@/components/layout/page-header";
import { CancelSaleDialog } from "@/components/sales/cancel-sale-dialog";
import { SendReceiptEmailDialog } from "@/components/receipts/send-receipt-email-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function SaleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requirePermission("sales:view");
  const sale = await getSaleReceiptData(id, ctx.school.id);

  if (!sale) {
    notFound();
  }

  const supabase = await createServerSupabaseClient();
  const { data: familyLink } = await supabase
    .from("sales")
    .select("student_id, guardian_id, student:students(id, full_name), guardian:guardians(id, full_name)")
    .eq("id", sale.sale_id)
    .maybeSingle();

  const linkedStudent = familyLink?.student
    ? Array.isArray(familyLink.student)
      ? familyLink.student[0]
      : familyLink.student
    : null;
  const linkedGuardian = familyLink?.guardian
    ? Array.isArray(familyLink.guardian)
      ? familyLink.guardian[0]
      : familyLink.guardian
    : null;

  const canCancel = hasPermission(ctx.user.role, "sales:cancel");

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Pedido ${sale.order_number}`}
        description={`${SALE_TYPE_LABELS[sale.sale_type]} registrado em ${formatDateTimeBR(sale.sold_at)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/admin/vendas">
                <ArrowLeft className="h-4 w-4" />
                Voltar
              </Link>
            </Button>
            <SendReceiptEmailDialog
              saleId={sale.sale_id}
              orderNumber={sale.order_number}
              defaultEmail={sale.buyer_email}
              buttonLabel="Enviar por e-mail"
              buttonVariant="outline"
              buttonSize="default"
            />
            <Button variant="outline" asChild>
              <Link href={`/comprovantes/${sale.sale_id}`} target="_blank">
                <Printer className="h-4 w-4" />
                Comprovante / PDF
              </Link>
            </Button>
            {canCancel && sale.status === "confirmed" && (
              <CancelSaleDialog
                saleId={sale.sale_id}
                orderNumber={sale.order_number}
                triggerSize="default"
              />
            )}
          </div>
        }
      />

      {sale.status === "cancelled" && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <strong>Venda cancelada</strong> em {formatDateTimeBR(sale.cancelled_at)}.
          {sale.cancellation_reason && ` Motivo: ${sale.cancellation_reason}`}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Espetáculo</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-semibold text-base">{sale.event_name}</p>
            <p>{sale.venue_name}</p>
            <p className="text-muted-foreground">
              {formatDateBR(sale.event_date)} às {formatTimeBR(sale.event_time)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Comprador</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-semibold text-base">{sale.buyer_name || "Não informado"}</p>
            <p className="text-muted-foreground">{sale.buyer_phone || "Sem telefone"}</p>
            <p className="text-muted-foreground">{sale.buyer_email || "Sem e-mail"}</p>
            {linkedStudent && (
              <p className="pt-1 text-xs">
                Aluno vinculado:{" "}
                <Link
                  href={`/admin/alunos/${linkedStudent.id}`}
                  className="font-medium text-primary hover:underline"
                >
                  {linkedStudent.full_name}
                </Link>
              </p>
            )}
            {linkedGuardian && (
              <p className="text-xs text-muted-foreground">
                Responsável: {linkedGuardian.full_name}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Pagamento & Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Status</span>
              <Badge variant={sale.status === "confirmed" ? "success" : "destructive"}>
                {SALE_STATUS_LABELS[sale.status]}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Forma</span>
              <span className="font-medium">
                {PAYMENT_METHOD_LABELS[sale.payment_method]} (
                {PAYMENT_STATUS_LABELS[sale.payment_status]})
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Operador</span>
              <span>{sale.operator_name}</span>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="font-medium">Total</span>
              <span className="text-lg font-bold text-primary">
                {formatCents(sale.total_cents)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Assentos do Pedido ({sale.items.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Piso</TableHead>
                <TableHead>Setor</TableHead>
                <TableHead>Fileira</TableHead>
                <TableHead>Assento</TableHead>
                <TableHead>Código do Ingresso</TableHead>
                <TableHead className="text-right">Valor Unitário</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sale.items.map((item) => (
                <TableRow key={item.sale_item_id}>
                  <TableCell>{item.floor_name}</TableCell>
                  <TableCell>{item.sector_name}</TableCell>
                  <TableCell className="font-semibold">{item.row_label}</TableCell>
                  <TableCell className="font-semibold">{item.seat_number}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {item.ticket_code}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatCents(item.unit_price_cents)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
