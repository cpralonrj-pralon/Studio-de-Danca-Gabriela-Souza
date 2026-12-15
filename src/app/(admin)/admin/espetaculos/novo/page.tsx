import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Venue } from "@/types/domain";
import { PageHeader } from "@/components/layout/page-header";
import { EventForm } from "@/components/events/event-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default async function NewEventPage() {
  const ctx = await requirePermission("events:manage");
  const supabase = await createServerSupabaseClient();
  const { data: venues } = await supabase
    .from("venues")
    .select("*")
    .eq("school_id", ctx.school.id)
    .order("created_at", { ascending: true });

  const venueList = (venues ?? []) as Venue[];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cadastrar Espetáculo"
        description="Preencha os dados do evento e vincule a planta de um teatro configurado."
        actions={
          <Button variant="outline" asChild>
            <Link href="/admin/espetaculos">
              <ArrowLeft className="h-4 w-4" />
              Voltar
            </Link>
          </Button>
        }
      />

      {venueList.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <p className="font-medium">Nenhum teatro configurado ainda</p>
            <p className="text-sm text-muted-foreground">
              Antes de cadastrar um espetáculo, crie o teatro (ex.: Teatro Bangu Shopping) e seus
              pisos em Configuração do Teatro.
            </p>
            <Button asChild>
              <Link href="/admin/mapa-assentos/configurar">Ir para Configuração do Teatro</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <EventForm schoolName={ctx.school.name} venues={venueList} />
      )}
    </div>
  );
}
