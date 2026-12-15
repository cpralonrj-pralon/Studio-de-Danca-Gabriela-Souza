import Link from "next/link";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getEventSeatMap } from "@/lib/queries/venue-and-events";
import type { EventRecord } from "@/types/domain";
import { PageHeader } from "@/components/layout/page-header";
import {
  BoxOfficeWorkspace,
  type BoxOfficeSchoolFamilyOption,
} from "@/components/box-office/box-office-workspace";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default async function BoxOfficePage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string }>;
}) {
  const { eventId } = await searchParams;
  const ctx = await requirePermission("box_office:sell");
  const supabase = await createServerSupabaseClient();

  const [eventsRes, studentsRes] = await Promise.all([
    supabase
      .from("events")
      .select("*")
      .eq("school_id", ctx.school.id)
      .neq("status", "cancelled")
      .order("event_date", { ascending: false }),
    hasPermission(ctx.user.role, "students:view")
      ? supabase
          .from("students")
          .select(
            `
            id, full_name, phone, email,
            links:student_guardians(
              is_financial_guardian,
              guardian:guardians(id, full_name, phone, whatsapp, email)
            )
          `
          )
          .eq("school_id", ctx.school.id)
          .in("status", ["active", "pre_registered"])
          .order("full_name", { ascending: true })
          .limit(300)
      : Promise.resolve({ data: [] }),
  ]);

  const eventList = (eventsRes.data ?? []) as EventRecord[];
  const schoolFamilies: BoxOfficeSchoolFamilyOption[] = ((studentsRes.data ?? []) as Array<{
    id: string;
    full_name: string;
    phone: string | null;
    email: string | null;
    links?: Array<{
      is_financial_guardian: boolean;
      guardian?:
        | { id: string; full_name: string; phone: string | null; whatsapp: string | null; email: string | null }
        | Array<{ id: string; full_name: string; phone: string | null; whatsapp: string | null; email: string | null }>
        | null;
    }>;
  }>).map((st) => {
    const finLink =
      st.links?.find((l) => l.is_financial_guardian) ?? st.links?.[0] ?? null;
    const gObj = finLink?.guardian
      ? Array.isArray(finLink.guardian)
        ? finLink.guardian[0]
        : finLink.guardian
      : null;

    return {
      student_id: st.id,
      student_name: st.full_name,
      guardian_id: gObj?.id ?? null,
      guardian_name: gObj?.full_name ?? null,
      buyer_name: gObj?.full_name ?? st.full_name,
      buyer_phone: gObj?.whatsapp ?? gObj?.phone ?? st.phone ?? "",
      buyer_email: gObj?.email ?? st.email ?? "",
    };
  });

  const activeEvent =
    eventList.find((e) => e.id === eventId) ??
    eventList.find((e) => e.status === "open") ??
    eventList[0] ??
    null;

  const mapData = activeEvent
    ? await getEventSeatMap(activeEvent.id)
    : { event: null, floors: [] };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bilheteria Presencial"
        description="Selecione o espetáculo e os assentos disponíveis no mapa para registrar vendas presenciais, ingressos físicos históricos ou cortesias."
      />

      {eventList.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <p className="font-medium">Nenhum espetáculo cadastrado para venda</p>
            <p className="text-sm text-muted-foreground">
              Peça ao administrador para configurar o teatro e cadastrar um espetáculo.
            </p>
            <Button variant="outline" asChild>
              <Link href="/admin/espetaculos">Ver Espetáculos</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <BoxOfficeWorkspace
          key={activeEvent?.id ?? "empty"}
          events={eventList}
          selectedEvent={activeEvent}
          floors={mapData.floors}
          schoolFamilies={schoolFamilies}
        />
      )}
    </div>
  );
}
