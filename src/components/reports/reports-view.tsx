"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Filter, Printer, X } from "lucide-react";
import {
  formatCents,
  formatDateTimeBR,
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  SALE_TYPE_LABELS,
} from "@/lib/formatters";
import type { SaleListItem } from "@/lib/queries/sales-types";
import type { EventRecord, PaymentMethod } from "@/types/domain";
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

export function ReportsView({
  sales,
  events,
  floorOptions,
  initialFilters,
}: {
  sales: SaleListItem[];
  events: EventRecord[];
  floorOptions: string[];
  initialFilters: {
    eventId: string;
    floorName: string;
    paymentMethod: string;
    status: string;
    dateFrom: string;
    dateTo: string;
  };
}) {
  const router = useRouter();
  const [eventId, setEventId] = useState(initialFilters.eventId);
  const [floorName, setFloorName] = useState(initialFilters.floorName);
  const [paymentMethod, setPaymentMethod] = useState(initialFilters.paymentMethod);
  const [status, setStatus] = useState(initialFilters.status);
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom);
  const [dateTo, setDateTo] = useState(initialFilters.dateTo);

  function buildParams() {
    const params = new URLSearchParams();
    if (eventId) params.set("eventId", eventId);
    if (floorName) params.set("floorName", floorName);
    if (paymentMethod) params.set("paymentMethod", paymentMethod);
    if (status) params.set("status", status);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    return params.toString();
  }

  function applyFilters(e: React.FormEvent) {
    e.preventDefault();
    const qs = buildParams();
    router.push(`/admin/relatorios${qs ? `?${qs}` : ""}`);
  }

  function clearFilters() {
    setEventId("");
    setFloorName("");
    setPaymentMethod("");
    setStatus("");
    setDateFrom("");
    setDateTo("");
    router.push("/admin/relatorios");
  }

  const confirmedSales = sales.filter((s) => s.status === "confirmed");
  const totalConfirmedCents = confirmedSales.reduce((acc, s) => acc + s.total_cents, 0);
  const totalSeatsConfirmed = confirmedSales.reduce((acc, s) => acc + s.seat_labels.length, 0);

  const exportUrl = `/api/reports/export${buildParams() ? `?${buildParams()}` : ""}`;

  return (
    <div className="space-y-5">
      <Card className="no-print">
        <CardContent className="p-4">
          <form onSubmit={applyFilters} className="grid gap-3 md:grid-cols-6 items-end">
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

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Status</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">Todos</option>
                <option value="confirmed">Confirmadas</option>
                <option value="cancelled">Canceladas</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Data inicial</label>
              <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Data final</label>
              <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </div>

            <div className="md:col-span-6 flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex gap-2">
                <Button type="submit" size="sm">
                  <Filter className="h-3.5 w-3.5" />
                  Aplicar filtros
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                  <X className="h-3.5 w-3.5" />
                  Limpar
                </Button>
              </div>

              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  Imprimir / PDF
                </Button>
                <Button size="sm" variant="secondary" asChild>
                  <a href={exportUrl}>
                    <Download className="h-3.5 w-3.5" />
                    Exportar CSV (Excel)
                  </a>
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Totais do filtro atual */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Pedidos no relatório</p>
            <p className="text-2xl font-bold tabular-nums mt-1">{sales.length}</p>
            <p className="text-xs text-muted-foreground">
              {confirmedSales.length} confirmados · {sales.length - confirmedSales.length}{" "}
              cancelados
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Ingressos confirmados</p>
            <p className="text-2xl font-bold tabular-nums mt-1">{totalSeatsConfirmed}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Valor total confirmado</p>
            <p className="text-2xl font-bold tabular-nums text-primary mt-1">
              {formatCents(totalConfirmedCents)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabela detalhada */}
      <Card className="print-container">
        <CardContent className="p-0">
          {sales.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Nenhum registro encontrado para os filtros aplicados.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pedido</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Espetáculo</TableHead>
                  <TableHead>Pisos</TableHead>
                  <TableHead>Assentos</TableHead>
                  <TableHead>Comprador</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Pagamento</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-semibold whitespace-nowrap">
                      {s.order_number}
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {formatDateTimeBR(s.sold_at)}
                    </TableCell>
                    <TableCell>{s.event_name}</TableCell>
                    <TableCell className="text-xs">{s.floor_names.join(", ") || "—"}</TableCell>
                    <TableCell className="text-xs">{s.seat_labels.join(", ")}</TableCell>
                    <TableCell>{s.buyer_name || "Não informado"}</TableCell>
                    <TableCell className="text-xs">{SALE_TYPE_LABELS[s.sale_type]}</TableCell>
                    <TableCell className="text-xs">
                      {PAYMENT_METHOD_LABELS[s.payment_method]}
                    </TableCell>
                    <TableCell>
                      <Badge variant={s.status === "confirmed" ? "success" : "destructive"}>
                        {SALE_STATUS_LABELS[s.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">
                      {formatCents(s.total_cents)}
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
