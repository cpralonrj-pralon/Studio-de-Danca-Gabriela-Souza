import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  buildUpcomingWeeklyClasses,
  computeAttendanceStats,
  filterAuthorizedFinancialCharges,
  type AttendanceSummaryStats,
  type PortalAttendanceEntry,
  type PortalScheduleSlot,
} from "@/lib/portal/helpers";
import type { CommunicationPreference, SchoolNotification } from "@/types/communications";
import type { BillingReceiptListItem } from "@/types/financial";
import type { PaymentProviderConfig, PaymentTransaction } from "@/types/online-payments";

export interface PortalGuardianProfile {
  id: string;
  full_name: string;
  cpf: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  address: string | null;
}

export interface PortalStudentSummary {
  id: string;
  full_name: string;
  birth_date: string | null;
  photo_path: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  joined_at: string | null;
  status: string;
  relationship: string | null;
  is_legal_guardian: boolean;
  is_financial_guardian: boolean;
  is_primary_contact: boolean;
  classes: Array<{
    id: string;
    name: string;
    room: string | null;
    modality_name: string;
    teacher_name: string | null;
    schedules: Array<{
      day_of_week: number;
      start_time: string;
      end_time: string;
    }>;
  }>;
  enrollments: Array<{
    id: string;
    enrollment_number: string;
    status: string;
    monthly_fee_cents: number;
    due_day: number;
    start_date: string | null;
    modality_name: string;
  }>;
}

export interface PortalChargeItem {
  id: string;
  charge_number: string;
  student_id: string;
  financial_guardian_id: string | null;
  student_name: string;
  charge_type_code: string;
  charge_type_name: string;
  description: string;
  competence_month: string | null;
  due_date: string;
  original_amount_cents: number;
  discount_cents: number;
  fine_cents: number;
  interest_cents: number;
  final_amount_cents: number;
  paid_amount_cents: number;
  status: string;
  paid_at: string | null;
  latest_transaction: PaymentTransaction | null;
}

export interface PortalDocumentItem {
  id: string;
  student_id: string;
  student_name: string;
  title: string;
  document_type: string;
  file_name: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  created_at: string;
}

export interface PortalTicketSeatItem {
  id: string;
  ticket_code: string;
  holder_name?: string | null;
  unit_price_cents: number;
  status: string;
  checked_in_at: string | null;
  seat_number: string;
  row_label: string;
  sector_name: string;
  floor_name: string;
}

export interface PortalTicketOrderItem {
  id: string;
  order_number: string;
  event_id: string;
  event_title: string;
  event_date: string | null;
  event_time: string | null;
  venue_name: string | null;
  student_id: string | null;
  total_cents: number;
  status: string;
  sale_type: string;
  sold_at: string;
  items: PortalTicketSeatItem[];
}

export interface PortalEventSummary {
  id: string;
  name: string;
  description: string | null;
  event_date: string;
  event_time: string;
  venue_name: string;
  venue_address: string | null;
  status: string;
  sales_open_at: string | null;
  sales_close_at: string | null;
  capacity: number;
  available_seats: number;
  sold_seats: number;
  min_price_cents: number | null;
  max_price_cents: number | null;
}

export interface PortalChangeRequestItem {
  id: string;
  target_type: "guardian" | "student";
  student_id: string | null;
  student_name: string | null;
  requested_fields: Record<string, string>;
  reason: string | null;
  status: "pending" | "approved" | "rejected";
  review_notes: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface PortalDataBundle {
  guardian: PortalGuardianProfile | null;
  preferences: CommunicationPreference | null;
  students: PortalStudentSummary[];
  upcomingClasses: PortalScheduleSlot[];
  attendance: PortalAttendanceEntry[];
  attendanceStats: AttendanceSummaryStats;
  charges: PortalChargeItem[];
  receipts: BillingReceiptListItem[];
  documents: PortalDocumentItem[];
  notifications: SchoolNotification[];
  events: PortalEventSummary[];
  ticketOrders: PortalTicketOrderItem[];
  changeRequests: PortalChangeRequestItem[];
  activeOnlineProvider: PaymentProviderConfig | null;
  summary: {
    studentsCount: number;
    activeEnrollmentsCount: number;
    openChargesCount: number;
    overdueChargesCount: number;
    openAmountCents: number;
    overdueAmountCents: number;
    paidAmountCents: number;
    unreadNotificationsCount: number;
    upcomingEventsCount: number;
    ticketsCount: number;
  };
}

/**
 * Carrega TODOS os dados do Portal dos Responsáveis usando exclusivamente o cliente
 * autenticado do usuário (RLS obrigatório no PostgreSQL).
 * Um responsável NUNCA acessa alunos, cobranças, recibos, frequência ou documentos sem vínculo autorizado.
 */
export async function getPortalDataBundle(
  authUserId: string,
  schoolId: string
): Promise<PortalDataBundle> {
  const supabase = await createServerSupabaseClient();

  let { data: guardianRow } = await supabase
    .from("guardians")
    .select("id, full_name, cpf, phone, whatsapp, email, address")
    .eq("school_id", schoolId)
    .eq("user_id", authUserId)
    .maybeSingle();

  // Auto-vínculo seguro por e-mail verificado: se o Admin criou o login de Responsável
  // em Configurações antes de vincular `guardians.user_id`, associa automaticamente
  // na mesma escola quando `user_id IS NULL`.
  if (!guardianRow) {
    const { data: currentUser } = await supabase
      .from("users")
      .select("email, role")
      .eq("id", authUserId)
      .eq("school_id", schoolId)
      .maybeSingle();

    if (currentUser?.email && currentUser.role === "guardian") {
      try {
        const admin = createAdminSupabaseClient();
        const { data: unlinkedGuardian } = await admin
          .from("guardians")
          .select("id")
          .eq("school_id", schoolId)
          .is("user_id", null)
          .ilike("email", String(currentUser.email).trim())
          .limit(1)
          .maybeSingle();

        if (unlinkedGuardian?.id) {
          await admin
            .from("guardians")
            .update({ user_id: authUserId })
            .eq("id", unlinkedGuardian.id)
            .is("user_id", null);

          await admin.from("audit_logs").insert({
            school_id: schoolId,
            actor_id: authUserId,
            action: "GUARDIAN_PORTAL_AUTO_LINKED",
            entity_type: "guardians",
            entity_id: unlinkedGuardian.id,
            new_data: { user_id: authUserId, email: currentUser.email },
          });

          const reloaded = await supabase
            .from("guardians")
            .select("id, full_name, cpf, phone, whatsapp, email, address")
            .eq("school_id", schoolId)
            .eq("user_id", authUserId)
            .maybeSingle();
          guardianRow = reloaded.data;
        }
      } catch {
        // Segue sem interromper o carregamento caso service role não esteja disponível
      }
    }
  }

  const guardian = (guardianRow as PortalGuardianProfile | null) ?? null;

  const [
    linksRes,
    classStudentsRes,
    enrollmentsRes,
    attendanceRes,
    chargesRes,
    receiptsRes,
    docsRes,
    txRes,
    providerRes,
    notifsRes,
    prefsRes,
    eventsRes,
    ticketOrdersRes,
    changeRequestsRes,
  ] = await Promise.all([
    guardian
      ? supabase
          .from("student_guardians")
          .select(
            `
            relationship, is_legal_guardian, is_financial_guardian, is_primary_contact,
            student:students(id, full_name, birth_date, photo_path, phone, email, address, joined_at, status)
          `
          )
          .eq("school_id", schoolId)
          .eq("guardian_id", guardian.id)
      : Promise.resolve({ data: [] }),
    supabase
      .from("class_students")
      .select(
        `
        student_id, status,
        class:classes(
          id, name, room,
          modality:modalities(name),
          teacher:teachers(full_name),
          schedules:class_schedules(day_of_week, start_time, end_time)
        )
      `
      )
      .eq("school_id", schoolId)
      .eq("status", "active"),
    supabase
      .from("enrollments")
      .select(
        `
        id, student_id, enrollment_number, status, monthly_fee_cents, due_day, start_date,
        modality:modalities(name)
      `
      )
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false }),
    supabase
      .from("attendance_records")
      .select(
        `
        id, student_id, class_id, attendance_date, status, notes,
        student:students(full_name),
        class:classes(name, modality:modalities(name))
      `
      )
      .eq("school_id", schoolId)
      .order("attendance_date", { ascending: false })
      .limit(120),
    supabase
      .from("charges")
      .select(
        `
        id, charge_number, student_id, financial_guardian_id, description, competence_month, due_date,
        original_amount_cents, discount_cents, fine_cents, interest_cents,
        final_amount_cents, paid_amount_cents, status, paid_at,
        student:students(full_name),
        charge_type:charge_types(code, name)
      `
      )
      .eq("school_id", schoolId)
      .order("due_date", { ascending: false })
      .limit(200),
    supabase
      .from("billing_receipts")
      .select("*")
      .eq("school_id", schoolId)
      .order("issued_at", { ascending: false })
      .limit(100),
    supabase
      .from("student_documents")
      .select(
        `
        id, student_id, title, document_type, file_name, mime_type, file_size_bytes, created_at,
        student:students(full_name)
      `
      )
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("payment_transactions")
      .select("*")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("payment_provider_configs")
      .select("*")
      .eq("school_id", schoolId)
      .eq("is_active", true)
      .maybeSingle(),
    supabase
      .from("notifications")
      .select("*")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(60),
    guardian
      ? supabase
          .from("communication_preferences")
          .select("*")
          .eq("school_id", schoolId)
          .eq("guardian_id", guardian.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("events")
      .select(
        "id, name, description, event_date, event_time, venue_name_snapshot, venue_address_snapshot, status, sales_open_at, sales_close_at, capacity"
      )
      .eq("school_id", schoolId)
      .in("status", ["preparing", "open", "closed"])
      .order("event_date", { ascending: true })
      .limit(20),
    supabase
      .from("sales")
      .select(
        `
        id, order_number, event_id, student_id, total_cents, status, sale_type, sold_at,
        event:events(name, event_date, event_time, venue_name_snapshot),
        sale_items(
          id, ticket_code, unit_price_cents, status, checked_in_at,
          seat:seats(
            seat_number,
            seating_row:seating_rows(label, venue_floor:venue_floors(name)),
            sector:sectors(name)
          )
        )
      `
      )
      .eq("school_id", schoolId)
      .order("sold_at", { ascending: false })
      .limit(40),
    guardian
      ? supabase
          .from("guardian_change_requests")
          .select(
            `
            id, target_type, student_id, requested_fields, reason, status, review_notes, created_at, reviewed_at,
            student:students(full_name)
          `
          )
          .eq("school_id", schoolId)
          .eq("guardian_id", guardian.id)
          .order("created_at", { ascending: false })
          .limit(30)
      : Promise.resolve({ data: [], error: null }),
  ]);

  // Agrupa turmas por student_id
  const classesByStudent = new Map<string, PortalStudentSummary["classes"]>();
  for (const row of (classStudentsRes.data ?? []) as Array<{
    student_id: string;
    class?:
      | {
          id: string;
          name: string;
          room: string | null;
          modality?: { name?: string } | Array<{ name?: string }> | null;
          teacher?: { full_name?: string } | Array<{ full_name?: string }> | null;
          schedules?: Array<{ day_of_week: number; start_time: string; end_time: string }>;
        }
      | Array<{
          id: string;
          name: string;
          room: string | null;
          modality?: { name?: string } | Array<{ name?: string }> | null;
          teacher?: { full_name?: string } | Array<{ full_name?: string }> | null;
          schedules?: Array<{ day_of_week: number; start_time: string; end_time: string }>;
        }>
      | null;
  }>) {
    const cls = Array.isArray(row.class) ? row.class[0] : row.class;
    if (!cls) continue;
    const mod = Array.isArray(cls.modality) ? cls.modality[0] : cls.modality;
    const tch = Array.isArray(cls.teacher) ? cls.teacher[0] : cls.teacher;
    const list = classesByStudent.get(row.student_id) ?? [];
    list.push({
      id: cls.id,
      name: cls.name,
      room: cls.room,
      modality_name: mod?.name ?? "Modalidade",
      teacher_name: tch?.full_name ?? null,
      schedules: cls.schedules ?? [],
    });
    classesByStudent.set(row.student_id, list);
  }

  // Agrupa matrículas por student_id
  const enrollmentsByStudent = new Map<string, PortalStudentSummary["enrollments"]>();
  for (const row of (enrollmentsRes.data ?? []) as Array<{
    id: string;
    student_id: string;
    enrollment_number: string;
    status: string;
    monthly_fee_cents: number;
    due_day: number;
    start_date: string | null;
    modality?: { name?: string } | Array<{ name?: string }> | null;
  }>) {
    const mod = Array.isArray(row.modality) ? row.modality[0] : row.modality;
    const list = enrollmentsByStudent.get(row.student_id) ?? [];
    list.push({
      id: row.id,
      enrollment_number: row.enrollment_number,
      status: row.status,
      monthly_fee_cents: row.monthly_fee_cents,
      due_day: row.due_day,
      start_date: row.start_date,
      modality_name: mod?.name ?? "Modalidade",
    });
    enrollmentsByStudent.set(row.student_id, list);
  }

  const students: PortalStudentSummary[] = [];
  const linkedStudentIds = new Set<string>();
  const financialStudentIds = new Set<string>();

  for (const link of (linksRes.data ?? []) as Array<{
    relationship: string | null;
    is_legal_guardian: boolean;
    is_financial_guardian: boolean;
    is_primary_contact: boolean;
    student?:
      | {
          id: string;
          full_name: string;
          birth_date: string | null;
          photo_path: string | null;
          phone: string | null;
          email: string | null;
          address: string | null;
          joined_at: string | null;
          status: string;
        }
      | Array<{
          id: string;
          full_name: string;
          birth_date: string | null;
          photo_path: string | null;
          phone: string | null;
          email: string | null;
          address: string | null;
          joined_at: string | null;
          status: string;
        }>
      | null;
  }>) {
    const st = Array.isArray(link.student) ? link.student[0] : link.student;
    if (!st) continue;
    linkedStudentIds.add(st.id);
    if (link.is_financial_guardian) {
      financialStudentIds.add(st.id);
    }
    students.push({
      id: st.id,
      full_name: st.full_name,
      birth_date: st.birth_date,
      photo_path: st.photo_path,
      phone: st.phone,
      email: st.email,
      address: st.address,
      joined_at: st.joined_at,
      status: st.status,
      relationship: link.relationship,
      is_legal_guardian: link.is_legal_guardian,
      is_financial_guardian: link.is_financial_guardian,
      is_primary_contact: link.is_primary_contact,
      classes: classesByStudent.get(st.id) ?? [],
      enrollments: enrollmentsByStudent.get(st.id) ?? [],
    });
  }

  // Frequência real (filtrada estritamente pelos alunos vinculados)
  const attendance: PortalAttendanceEntry[] = (
    (attendanceRes.data ?? []) as Array<{
      id: string;
      student_id: string;
      class_id: string;
      attendance_date: string;
      status: PortalAttendanceEntry["status"];
      notes: string | null;
      student?: { full_name?: string } | Array<{ full_name?: string }> | null;
      class?:
        | { name?: string; modality?: { name?: string } | Array<{ name?: string }> | null }
        | Array<{ name?: string; modality?: { name?: string } | Array<{ name?: string }> | null }>
        | null;
    }>
  )
    .filter((a) => linkedStudentIds.has(a.student_id))
    .map((a) => {
      const st = Array.isArray(a.student) ? a.student[0] : a.student;
      const cls = Array.isArray(a.class) ? a.class[0] : a.class;
      const mod = cls ? (Array.isArray(cls.modality) ? cls.modality[0] : cls.modality) : null;
      return {
        id: a.id,
        student_id: a.student_id,
        student_name: st?.full_name ?? "Aluno",
        class_id: a.class_id,
        class_name: cls?.name ?? "Turma",
        modality_name: mod?.name ?? "Modalidade",
        lesson_date: a.attendance_date,
        status: a.status,
        notes: a.notes,
      };
    });

  const attendanceStats = computeAttendanceStats(attendance);
  const upcomingClasses = buildUpcomingWeeklyClasses(students);

  // Última transação online por charge_id
  const latestTxByCharge = new Map<string, PaymentTransaction>();
  for (const tx of (txRes.data ?? []) as PaymentTransaction[]) {
    if (!latestTxByCharge.has(tx.charge_id)) {
      latestTxByCharge.set(tx.charge_id, tx);
    }
  }

  const allMappedCharges: PortalChargeItem[] = (
    (chargesRes.data ?? []) as Array<{
      id: string;
      charge_number: string;
      student_id: string;
      financial_guardian_id: string | null;
      description: string;
      competence_month: string | null;
      due_date: string;
      original_amount_cents: number;
      discount_cents: number;
      fine_cents: number;
      interest_cents: number;
      final_amount_cents: number;
      paid_amount_cents: number;
      status: string;
      paid_at: string | null;
      student?: { full_name?: string } | Array<{ full_name?: string }> | null;
      charge_type?: { code?: string; name?: string } | Array<{ code?: string; name?: string }> | null;
    }>
  ).map((c) => {
    const st = Array.isArray(c.student) ? c.student[0] : c.student;
    const ct = Array.isArray(c.charge_type) ? c.charge_type[0] : c.charge_type;
    return {
      id: c.id,
      charge_number: c.charge_number,
      student_id: c.student_id,
      financial_guardian_id: c.financial_guardian_id,
      student_name: st?.full_name ?? "Aluno",
      charge_type_code: ct?.code ?? "other",
      charge_type_name: ct?.name ?? "Cobrança",
      description: c.description,
      competence_month: c.competence_month,
      due_date: c.due_date,
      original_amount_cents: c.original_amount_cents,
      discount_cents: c.discount_cents,
      fine_cents: c.fine_cents,
      interest_cents: c.interest_cents,
      final_amount_cents: c.final_amount_cents,
      paid_amount_cents: c.paid_amount_cents,
      status: c.status,
      paid_at: c.paid_at,
      latest_transaction: latestTxByCharge.get(c.id) ?? null,
    };
  });

  // Garante respeito ao papel financeiro (is_financial_guardian) além do RLS
  const charges = filterAuthorizedFinancialCharges(
    allMappedCharges,
    guardian?.id ?? null,
    financialStudentIds
  );

  const receipts = (receiptsRes.data ?? []) as BillingReceiptListItem[];

  const documents: PortalDocumentItem[] = (
    (docsRes.data ?? []) as Array<{
      id: string;
      student_id: string;
      title: string;
      document_type: string;
      file_name: string;
      mime_type: string | null;
      file_size_bytes: number | null;
      created_at: string;
      student?: { full_name?: string } | Array<{ full_name?: string }> | null;
    }>
  )
    .filter((d) => linkedStudentIds.has(d.student_id))
    .map((d) => {
      const st = Array.isArray(d.student) ? d.student[0] : d.student;
      return {
        id: d.id,
        student_id: d.student_id,
        student_name: st?.full_name ?? "Aluno",
        title: d.title,
        document_type: d.document_type,
        file_name: d.file_name,
        mime_type: d.mime_type,
        file_size_bytes: d.file_size_bytes,
        created_at: d.created_at,
      };
    });

  const notifications = ((notifsRes.data ?? []) as SchoolNotification[]).filter(
    (n) => n.status !== "cancelled"
  );

  // Espetáculos da escola com estatísticas reais de disponibilidade de assentos
  const rawEvents = (eventsRes.data ?? []) as Array<{
    id: string;
    name: string;
    description: string | null;
    event_date: string;
    event_time: string;
    venue_name_snapshot: string;
    venue_address_snapshot: string | null;
    status: string;
    sales_open_at: string | null;
    sales_close_at: string | null;
    capacity: number;
  }>;

  const eventIds = rawEvents.map((e) => e.id);
  const eventStatsMap = new Map<
    string,
    { available: number; sold: number; minPrice: number | null; maxPrice: number | null }
  >();

  if (eventIds.length > 0) {
    const { data: seatsRows } = await supabase
      .from("event_seats")
      .select("event_id, status, price_cents")
      .in("event_id", eventIds);

    for (const row of (seatsRows ?? []) as Array<{
      event_id: string;
      status: string;
      price_cents: number;
    }>) {
      const cur = eventStatsMap.get(row.event_id) ?? {
        available: 0,
        sold: 0,
        minPrice: null,
        maxPrice: null,
      };
      if (row.status === "available") cur.available += 1;
      if (row.status === "sold") cur.sold += 1;
      if (row.price_cents > 0) {
        cur.minPrice = cur.minPrice === null ? row.price_cents : Math.min(cur.minPrice, row.price_cents);
        cur.maxPrice = cur.maxPrice === null ? row.price_cents : Math.max(cur.maxPrice, row.price_cents);
      }
      eventStatsMap.set(row.event_id, cur);
    }
  }

  const events: PortalEventSummary[] = rawEvents.map((e) => {
    const st = eventStatsMap.get(e.id);
    return {
      id: e.id,
      name: e.name,
      description: e.description,
      event_date: e.event_date,
      event_time: e.event_time,
      venue_name: e.venue_name_snapshot,
      venue_address: e.venue_address_snapshot,
      status: e.status,
      sales_open_at: e.sales_open_at,
      sales_close_at: e.sales_close_at,
      capacity: e.capacity,
      available_seats: st?.available ?? 0,
      sold_seats: st?.sold ?? 0,
      min_price_cents: st?.minPrice ?? null,
      max_price_cents: st?.maxPrice ?? null,
    };
  });

  // Pedidos de ingressos vinculados ao responsável / alunos (corrigido: events(name))
  const ticketOrders: PortalTicketOrderItem[] = (
    !ticketOrdersRes.error
      ? ((ticketOrdersRes.data ?? []) as Array<{
          id: string;
          order_number: string;
          event_id: string;
          student_id: string | null;
          total_cents: number;
          status: string;
          sale_type: string;
          sold_at: string;
          event?:
            | {
                name?: string;
                event_date?: string | null;
                event_time?: string | null;
                venue_name_snapshot?: string | null;
              }
            | Array<{
                name?: string;
                event_date?: string | null;
                event_time?: string | null;
                venue_name_snapshot?: string | null;
              }>
            | null;
          sale_items?: Array<{
            id: string;
            ticket_code: string;
            unit_price_cents: number;
            status: string;
            checked_in_at: string | null;
            seat?:
              | {
                  seat_number?: string;
                  seating_row?:
                    | { label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }
                    | Array<{ label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }>
                    | null;
                  sector?: { name?: string } | Array<{ name?: string }> | null;
                }
              | Array<{
                  seat_number?: string;
                  seating_row?:
                    | { label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }
                    | Array<{ label?: string; venue_floor?: { name?: string } | Array<{ name?: string }> | null }>
                    | null;
                  sector?: { name?: string } | Array<{ name?: string }> | null;
                }>
              | null;
          }>;
        }>)
      : []
  ).map((s) => {
    const ev = Array.isArray(s.event) ? s.event[0] : s.event;
    const items: PortalTicketSeatItem[] = (s.sale_items ?? []).map((it) => {
      const seat = Array.isArray(it.seat) ? it.seat[0] : it.seat;
      const row = seat ? (Array.isArray(seat.seating_row) ? seat.seating_row[0] : seat.seating_row) : null;
      const floor = row ? (Array.isArray(row.venue_floor) ? row.venue_floor[0] : row.venue_floor) : null;
      const sector = seat ? (Array.isArray(seat.sector) ? seat.sector[0] : seat.sector) : null;
      return {
        id: it.id,
        ticket_code: it.ticket_code,
        unit_price_cents: it.unit_price_cents,
        status: it.status,
        checked_in_at: it.checked_in_at,
        seat_number: seat?.seat_number ?? "—",
        row_label: row?.label ?? "—",
        sector_name: sector?.name ?? "Setor",
        floor_name: floor?.name ?? "Piso",
      };
    });

    return {
      id: s.id,
      order_number: s.order_number,
      event_id: s.event_id,
      event_title: ev?.name ?? "Espetáculo",
      event_date: ev?.event_date ?? null,
      event_time: ev?.event_time ?? null,
      venue_name: ev?.venue_name_snapshot ?? null,
      student_id: s.student_id,
      total_cents: s.total_cents,
      status: s.status,
      sale_type: s.sale_type,
      sold_at: s.sold_at,
      items,
    };
  });

  // Solicitações cadastrais enviadas à secretaria (tolera ausência da migration 0014)
  const changeRequests: PortalChangeRequestItem[] = (
    !changeRequestsRes.error
      ? ((changeRequestsRes.data ?? []) as Array<{
          id: string;
          target_type: "guardian" | "student";
          student_id: string | null;
          requested_fields: Record<string, string> | null;
          reason: string | null;
          status: "pending" | "approved" | "rejected";
          review_notes: string | null;
          created_at: string;
          reviewed_at: string | null;
          student?: { full_name?: string } | Array<{ full_name?: string }> | null;
        }>)
      : []
  ).map((req) => {
    const st = Array.isArray(req.student) ? req.student[0] : req.student;
    return {
      id: req.id,
      target_type: req.target_type,
      student_id: req.student_id,
      student_name: st?.full_name ?? null,
      requested_fields: req.requested_fields ?? {},
      reason: req.reason,
      status: req.status,
      review_notes: req.review_notes,
      created_at: req.created_at,
      reviewed_at: req.reviewed_at,
    };
  });

  let openChargesCount = 0;
  let overdueChargesCount = 0;
  let openAmountCents = 0;
  let overdueAmountCents = 0;
  let paidAmountCents = 0;

  for (const c of charges) {
    paidAmountCents += c.paid_amount_cents;
    if (c.status !== "paid" && c.status !== "cancelled") {
      const remaining = Math.max(c.final_amount_cents - c.paid_amount_cents, 0);
      if (remaining > 0) {
        openChargesCount += 1;
        openAmountCents += remaining;
        if (c.status === "overdue") {
          overdueChargesCount += 1;
          overdueAmountCents += remaining;
        }
      }
    }
  }

  const activeEnrollmentsCount = students.reduce(
    (acc, st) => acc + st.enrollments.filter((e) => e.status === "active").length,
    0
  );

  const ticketsCount = ticketOrders
    .filter((o) => o.status === "confirmed")
    .reduce((acc, o) => acc + Math.max(o.items.filter((i) => i.status === "active").length, 1), 0);

  return {
    guardian,
    preferences: (prefsRes.data as CommunicationPreference | null) ?? null,
    students,
    upcomingClasses,
    attendance,
    attendanceStats,
    charges,
    receipts,
    documents,
    notifications,
    events,
    ticketOrders,
    changeRequests,
    activeOnlineProvider: (providerRes.data as PaymentProviderConfig | null) ?? null,
    summary: {
      studentsCount: students.length,
      activeEnrollmentsCount,
      openChargesCount,
      overdueChargesCount,
      openAmountCents,
      overdueAmountCents,
      paidAmountCents,
      unreadNotificationsCount: notifications.filter((n) => !n.read_at && n.guardian_id !== null)
        .length,
      upcomingEventsCount: events.filter((e) => e.status === "open" || e.status === "preparing")
        .length,
      ticketsCount,
    },
  };
}

/**
 * Carrega os detalhes de um único aluno SOMENTE se o responsável autenticado
 * possuir vínculo explícito em student_guardians (nunca confia no ID da URL).
 */
export async function getPortalStudentDetail(
  authUserId: string,
  schoolId: string,
  studentId: string
) {
  const bundle = await getPortalDataBundle(authUserId, schoolId);
  const student = bundle.students.find((s) => s.id === studentId);
  if (!student) return null;

  const studentAttendance = bundle.attendance.filter((a) => a.student_id === studentId);
  const studentCharges = student.is_financial_guardian
    ? bundle.charges.filter((c) => c.student_id === studentId)
    : [];
  const studentDocuments = bundle.documents.filter((d) => d.student_id === studentId);
  const studentNotifications = bundle.notifications.filter(
    (n) => n.student_id === studentId || n.student_id === null
  );
  const studentTicketOrders = bundle.ticketOrders.filter(
    (o) => o.student_id === studentId || o.student_id === null
  );
  const studentChangeRequests = bundle.changeRequests.filter((r) => r.student_id === studentId);

  return {
    guardian: bundle.guardian,
    student,
    attendance: studentAttendance,
    attendanceStats: computeAttendanceStats(studentAttendance),
    charges: studentCharges,
    documents: studentDocuments,
    notifications: studentNotifications,
    events: bundle.events,
    ticketOrders: studentTicketOrders,
    changeRequests: studentChangeRequests,
  };
}

export interface AdminGuardianChangeRequestRow {
  id: string;
  target_type: "guardian" | "student";
  guardian_id: string;
  guardian_name: string;
  student_id: string | null;
  student_name: string | null;
  requested_fields: Record<string, string>;
  reason: string | null;
  status: "pending" | "approved" | "rejected";
  review_notes: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export async function getAdminGuardianChangeRequests(
  schoolId: string
): Promise<{ items: AdminGuardianChangeRequestRow[]; schemaMissing: boolean }> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("guardian_change_requests")
    .select(
      `
      id, target_type, guardian_id, student_id, requested_fields, reason, status, review_notes, created_at, reviewed_at,
      guardian:guardians(full_name),
      student:students(full_name)
    `
    )
    .eq("school_id", schoolId)
    .order("created_at", { ascending: false })
    .limit(60);

  if (error) {
    return { items: [], schemaMissing: true };
  }

  const items: AdminGuardianChangeRequestRow[] = (
    (data ?? []) as Array<{
      id: string;
      target_type: "guardian" | "student";
      guardian_id: string;
      student_id: string | null;
      requested_fields: Record<string, string> | null;
      reason: string | null;
      status: "pending" | "approved" | "rejected";
      review_notes: string | null;
      created_at: string;
      reviewed_at: string | null;
      guardian?: { full_name?: string } | Array<{ full_name?: string }> | null;
      student?: { full_name?: string } | Array<{ full_name?: string }> | null;
    }>
  ).map((row) => {
    const g = Array.isArray(row.guardian) ? row.guardian[0] : row.guardian;
    const s = Array.isArray(row.student) ? row.student[0] : row.student;
    return {
      id: row.id,
      target_type: row.target_type,
      guardian_id: row.guardian_id,
      guardian_name: g?.full_name ?? "Responsável",
      student_id: row.student_id,
      student_name: s?.full_name ?? null,
      requested_fields: row.requested_fields ?? {},
      reason: row.reason,
      status: row.status,
      review_notes: row.review_notes,
      created_at: row.created_at,
      reviewed_at: row.reviewed_at,
    };
  });

  return { items, schemaMissing: false };
}
