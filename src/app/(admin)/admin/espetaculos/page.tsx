import Link from "next/link";
import { CalendarDays, Grid2x2, Plus, Ticket } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getEventsWithStats } from "@/lib/queries/venue-and-events";
import { formatDateBR, formatTimeBR } from "@/lib/formatters";
import { PageHeader } from "@/components/layout/page-header";
import { EventStatusBadge } from "@/components/events/event-status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function EventsPage() {
  const ctx = await requirePermission("events:view");
  const events = await getEventsWithStats(ctx.school.id);
  const canManage = hasPermission(ctx.user.role, "events:manage");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Espetáculos"
        description="Gerencie os espetáculos da escola, datas, status de venda e estoque individual de ingressos."
        actions={
          canManage ? (
            <Button asChild>
              <Link href="/admin/espetaculos/novo">
                <Plus className="h-4 w-4" />
                Novo Espetáculo
              </Link>
            </Button>
          ) : null
        }
      />

      {events.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-14 text-center space-y-3">
            <CalendarDays className="h-10 w-10 text-muted-foreground/60" />
            <div className="space-y-1">
              <p className="font-medium">Nenhum espetáculo cadastrado ainda</p>
              <p className="text-sm text-muted-foreground max-w-md">
                Configure a planta do teatro e cadastre o primeiro espetáculo para iniciar as
                vendas na bilheteria.
              </p>
            </div>
            {canManage && (
              <div className="flex flex-wrap gap-2 pt-2">
                <Button variant="outline" asChild>
                  <Link href="/admin/mapa-assentos/configurar">Configurar Planta do Teatro</Link>
                </Button>
                <Button asChild>
                  <Link href="/admin/espetaculos/novo">Cadastrar Espetáculo</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Espetáculo</TableHead>
                  <TableHead>Data / Horário</TableHead>
                  <TableHead>Teatro</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Vendidos / Total</TableHead>
                  <TableHead className="text-right">Disponíveis</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((ev) => (
                  <TableRow key={ev.id}>
                    <TableCell>
                      <div className="font-medium text-foreground">{ev.name}</div>
                      <div className="text-xs text-muted-foreground">{ev.school_display_name}</div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div>{formatDateBR(ev.event_date)}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatTimeBR(ev.event_time)}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm">{ev.venue_name_snapshot}</div>
                    </TableCell>
                    <TableCell>
                      <EventStatusBadge status={ev.status} />
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {ev.stats.sold} / {ev.stats.total}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-700 font-medium">
                      {ev.stats.available}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button variant="ghost" size="sm" asChild>
                          <Link href={`/admin/mapa-assentos?eventId=${ev.id}`}>
                            <Grid2x2 className="h-3.5 w-3.5" />
                            Mapa
                          </Link>
                        </Button>
                        {hasPermission(ctx.user.role, "box_office:sell") && (
                          <Button variant="ghost" size="sm" asChild>
                            <Link href={`/admin/bilheteria?eventId=${ev.id}`}>
                              <Ticket className="h-3.5 w-3.5" />
                              Vender
                            </Link>
                          </Button>
                        )}
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/admin/espetaculos/${ev.id}`}>
                            {canManage ? "Gerenciar" : "Detalhes"}
                          </Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
