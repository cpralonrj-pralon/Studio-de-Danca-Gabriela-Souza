"use client";

import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { createEventAction, updateEventAction } from "@/actions/events.actions";
import { EVENT_STATUS_LABELS } from "@/lib/formatters";
import { eventSchema } from "@/lib/validations/schemas";
import type { EventRecord, EventStatus, Venue } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { z } from "zod";

type EventFormValues = z.infer<typeof eventSchema>;

const ALL_STATUSES: EventStatus[] = [
  "draft",
  "preparing",
  "open",
  "closed",
  "completed",
  "cancelled",
];

function toDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function EventForm({
  schoolName,
  venues,
  event,
}: {
  schoolName: string;
  venues: Venue[];
  event?: EventRecord;
}) {
  const router = useRouter();
  const defaultVenue = venues.find((v) => v.id === event?.venue_id) ?? venues[0];

  const form = useForm<EventFormValues>({
    resolver: zodResolver(eventSchema),
    defaultValues: {
      name: event?.name ?? "",
      school_display_name: event?.school_display_name ?? schoolName,
      description: event?.description ?? "",
      event_date: event?.event_date ?? "",
      event_time: event?.event_time?.slice(0, 5) ?? "19:00",
      venue_id: event?.venue_id ?? defaultVenue?.id ?? "",
      venue_name_snapshot: event?.venue_name_snapshot ?? defaultVenue?.name ?? "",
      venue_address_snapshot:
        event?.venue_address_snapshot ??
        [defaultVenue?.address, defaultVenue?.city, defaultVenue?.state]
          .filter(Boolean)
          .join(" — "),
      capacity: event?.capacity ?? defaultVenue?.capacity ?? 0,
      status: event?.status ?? "preparing",
      sales_open_at: toDateTimeLocal(event?.sales_open_at),
      sales_close_at: toDateTimeLocal(event?.sales_close_at),
    },
  });

  const selectedVenueId = useWatch({ control: form.control, name: "venue_id" });

  function handleVenueChange(venueId: string) {
    form.setValue("venue_id", venueId);
    const v = venues.find((item) => item.id === venueId);
    if (v) {
      form.setValue("venue_name_snapshot", v.name);
      form.setValue(
        "venue_address_snapshot",
        [v.address, v.city, v.state].filter(Boolean).join(" — ")
      );
      if (!event) {
        form.setValue("capacity", v.capacity);
      }
    }
  }

  async function onSubmit(values: EventFormValues) {
    const payload = {
      ...values,
      sales_open_at: values.sales_open_at ? new Date(values.sales_open_at).toISOString() : null,
      sales_close_at: values.sales_close_at ? new Date(values.sales_close_at).toISOString() : null,
    };

    if (event) {
      const res = await updateEventAction(event.id, payload);
      if (!res.success) {
        toast.error(res.error ?? "Erro ao atualizar espetáculo.");
        return;
      }
      toast.success("Espetáculo atualizado com sucesso.");
      router.refresh();
    } else {
      const res = await createEventAction(payload);
      if (!res.success || !res.data) {
        toast.error(res.error ?? "Erro ao cadastrar espetáculo.");
        return;
      }
      toast.success(
        `Espetáculo cadastrado! ${res.data.syncedSeats} assento(s) vinculados a partir da planta do teatro.`
      );
      router.push(`/admin/espetaculos/${res.data.id}`);
      router.refresh();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{event ? "Dados do Espetáculo" : "Novo Espetáculo"}</CardTitle>
        <CardDescription>
          Cada espetáculo mantém seu próprio estoque de assentos, preços por setor e vendas.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="name">Nome do espetáculo *</Label>
              <Input
                id="name"
                placeholder="Ex.: O Quebra-Nozes — Espetáculo Anual 2026"
                {...form.register("name")}
              />
              {form.formState.errors.name && (
                <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="school_display_name">Nome da escola *</Label>
              <Input id="school_display_name" {...form.register("school_display_name")} />
              {form.formState.errors.school_display_name && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.school_display_name.message}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="description">Descrição</Label>
            <Textarea
              id="description"
              placeholder="Informações sobre sessões, tema ou orientações ao público..."
              {...form.register("description")}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="event_date">Data *</Label>
              <Input id="event_date" type="date" {...form.register("event_date")} />
              {form.formState.errors.event_date && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.event_date.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="event_time">Horário *</Label>
              <Input id="event_time" type="time" {...form.register("event_time")} />
              {form.formState.errors.event_time && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.event_time.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="status">Status do evento *</Label>
              <select
                id="status"
                className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                {...form.register("status")}
              >
                {ALL_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {EVENT_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="venue_id">Teatro (Planta) *</Label>
              <select
                id="venue_id"
                className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={selectedVenueId}
                disabled={Boolean(event)}
                onChange={(e) => handleVenueChange(e.target.value)}
              >
                <option value="">Selecione um teatro</option>
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.capacity} assentos configurados)
                  </option>
                ))}
              </select>
              {form.formState.errors.venue_id && (
                <p className="text-xs text-destructive">{form.formState.errors.venue_id.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="venue_name_snapshot">Nome do teatro no comprovante *</Label>
              <Input id="venue_name_snapshot" {...form.register("venue_name_snapshot")} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="capacity">Capacidade prevista</Label>
              <Input id="capacity" type="number" min={0} {...form.register("capacity")} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="venue_address_snapshot">Endereço do teatro</Label>
            <Input
              id="venue_address_snapshot"
              placeholder="Ex.: Rua Fonseca, 240 — Bangu Shopping, Rio de Janeiro - RJ"
              {...form.register("venue_address_snapshot")}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sales_open_at">Abertura das vendas</Label>
              <Input
                id="sales_open_at"
                type="datetime-local"
                {...form.register("sales_open_at")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sales_close_at">Encerramento das vendas</Label>
              <Input
                id="sales_close_at"
                type="datetime-local"
                {...form.register("sales_close_at")}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => router.push("/admin/espetaculos")}>
              Cancelar
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {event ? "Salvar alterações" : "Cadastrar espetáculo"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
