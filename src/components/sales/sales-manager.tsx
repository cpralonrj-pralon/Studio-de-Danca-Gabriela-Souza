"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Filter, Printer, Search, X } from "lucide-react";
import {
  formatCents,
  formatDateTimeBR,
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  SALE_TYPE_LABELS,
} from "@/lib/formatters";
import type { SaleListItem } from "@/lib/queries/sales-types";
import type { EventRecord, PaymentMethod } from "@/types/domain";
import { CancelSaleDialog } from "./cancel-sale-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const PAYMENT_METHODS: PaymentMethod[] = [
  "pix",
  "cash",
  "debit_card",
  "credit_card",
  "complimentary",
  "other",
];

export function SalesManager({
  sales,
  events,
  floorOptions,
  canCancel,
  initialFilters,
}: {
  sales: SaleListItem[];
  events: EventRecord[];
  floorOptions: string[];
  canCancel: boolean;
  initialFilters: {
    search: string;
    eventId: string;
    floorName: string;
    paymentMethod: string;
    dateFrom: string;
    dateTo: string;
  };
}) {
  const router = useRouter();
  const [search, setSearch] = useState(initialFilters.search);
  const [eventId, setEventId] = useState(initialFilters.eventId);
  const [floorName, setFloorName] = useState(initialFilters.floorName);
  const [paymentMethod, setPaymentMethod] = useState(initialFilters.paymentMethod);
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom);
  const [dateTo, setDateTo] = useState(initialFilters.dateTo);

  function applyFilters(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (eventId) params.set("eventId", eventId);
    if (floorName) params.set("floorName", floorName);
    if (paymentMethod) params.set("paymentMethod", paymentMethod);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    router.push(`/admin/vendas${params.toString() ? `?${params.toString()}` : ""}`);
  }

  function clearFilters() {
    setSearch("");
    setEventId("");
    setFloorName("");
    setPaymentMethod("");
    setDateFrom("");
    setDateTo("");
    router.push("/admin/vendas");
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4">
          <form onSubmit={applyFilters} className="grid gap-3 md:grid-cols-6 items-end">
            <div className="md:col-span-2 space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Pesquisar</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-8"
                  placeholder="Pedido, comprador, telefone ou assento (ex: A-12)"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Espetáculo</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
              >
                <option value="">Todos</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Piso</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={floorName}
                onChange={(e) => setFloorName(e.target.value)}
              >
                <option value="">Todos</option>
                {floorOptions.map((fl) => (
                  <option key={fl} value={fl}>
                    {fl}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Pagamento</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
              >
                <option value="">Todos</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">De</label>
                <Input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Até</label>
                <Input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
            </div>

            <div className="md:col-span-6 flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                <X className="h-3.5 w-3.5" />
                Limpar
              </Button>
              <Button type="submit" size="sm">
                <Filter className="h-3.5 w-3.5" />
                Filtrar vendas
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {sales.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Nenhuma venda encontrada para os filtros selecionados.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pedido</TableHead>
                  <TableHead>Comprador</TableHead>
                  <TableHead>Espetáculo</TableHead>
                  <TableHead>Assentos</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Pagamento</TableHead>
                  <TableHead>Operador</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.map((sale) => (
                  <TableRow key={sale.id}>
                    <TableCell className="whitespace-nowrap">
                      <div className="font-semibold">{sale.order_number}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {SALE_TYPE_LABELS[sale.sale_type]}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{sale.buyer_name || "Não informado"}</div>
                      {sale.buyer_phone && (
                        <div className="text-xs text-muted-foreground">{sale.buyer_phone}</div>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate">{sale.event_name}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1 max-w-[180px]">
                        {sale.seat_labels.map((lbl, idx) => (
                          <Badge key={`${lbl}-${idx}`} variant="outline" className="text-[11px]">
                            {lbl}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatDateTimeBR(sale.sold_at)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {PAYMENT_METHOD_LABELS[sale.payment_method]}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {sale.operator_name}
                    </TableCell>
                    <TableCell>
                      <Badge variant={sale.status === "confirmed" ? "success" : "destructive"}>
                        {SALE_STATUS_LABELS[sale.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">
                      {formatCents(sale.total_cents)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" asChild title="Ver detalhes">
                          <Link href={`/admin/vendas/${sale.id}`}>
                            <Eye className="h-4 w-4" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" asChild title="Comprovante / Imprimir">
                          <Link href={`/comprovantes/${sale.id}`} target="_blank">
                            <Printer className="h-4 w-4" />
                          </Link>
                        </Button>
                        {canCancel && sale.status === "confirmed" && (
                          <CancelSaleDialog saleId={sale.id} orderNumber={sale.order_number} />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
