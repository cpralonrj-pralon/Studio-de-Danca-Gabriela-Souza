import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { formatCents, formatDateTimeBR, SALE_STATUS_LABELS } from "@/lib/formatters";
import type { SaleStatus } from "@/types/domain";
import { PageHeader } from "@/components/layout/page-header";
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

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requirePermission("customers:view");
  const supabase = await createServerSupabaseClient();

  const [{ data: customer }, { data: sales }] = await Promise.all([
    supabase
      .from("customers")
      .select("*")
      .eq("id", id)
      .eq("school_id", ctx.school.id)
      .single(),
    supabase
      .from("sales")
      .select("id, order_number, status, total_cents, sold_at, events!inner(name)")
      .eq("customer_id", id)
      .eq("school_id", ctx.school.id)
      .order("sold_at", { ascending: false }),
  ]);

  if (!customer) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={customer.full_name}
        description={[customer.phone, customer.email].filter(Boolean).join(" · ") || "Sem contato"}
        actions={
          <Button variant="outline" asChild>
            <Link href="/admin/clientes">
              <ArrowLeft className="h-4 w-4" />
              Voltar
            </Link>
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Histórico de Pedidos</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {(sales ?? []).length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Nenhum pedido vinculado a este cliente.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pedido</TableHead>
                  <TableHead>Espetáculo</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Comprovante</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                {(sales ?? []).map((s: any) => {
                  const ev = Array.isArray(s.events) ? s.events[0] : s.events;
                  return (
                    <TableRow key={s.id}>
                      <TableCell className="font-semibold">
                        <Link href={`/admin/vendas/${s.id}`} className="hover:underline">
                          {s.order_number}
                        </Link>
                      </TableCell>
                      <TableCell>{ev?.name ?? "—"}</TableCell>
                      <TableCell className="text-xs">{formatDateTimeBR(s.sold_at)}</TableCell>
                      <TableCell>
                        <Badge variant={s.status === "confirmed" ? "success" : "destructive"}>
                          {SALE_STATUS_LABELS[s.status as SaleStatus]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCents(s.total_cents)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="icon" asChild>
                          <Link href={`/comprovantes/${s.id}`} target="_blank">
                            <Printer className="h-4 w-4" />
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
