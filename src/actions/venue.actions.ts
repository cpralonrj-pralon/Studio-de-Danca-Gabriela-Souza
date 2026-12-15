"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  floorSchema,
  generateSeatsSchema,
  rowSchema,
  sectorSchema,
  updateSeatSchema,
  venueSchema,
} from "@/lib/validations/schemas";
import {
  TEATRO_BANGU_FLOOR1_ROWS,
  TEATRO_BANGU_FLOOR2_ROWS,
  type PresetRowDef,
} from "@/lib/venue-presets/teatro-bangu-shopping";
import {
  TEATRO_MIGUEL_FALABELLA_FLOOR1_ROWS,
  TEATRO_MIGUEL_FALABELLA_FLOOR2_ROWS,
  TEATRO_MIGUEL_FALABELLA_META,
} from "@/lib/venue-presets/teatro-miguel-falabella";
import {
  buildGeneralAdmissionSeats,
  GENERAL_ADMISSION_ROW_LABEL,
  getCulturalVenuePreset,
  type CulturalVenuePresetKey,
} from "@/lib/venue-presets/lonas-culturais";
import type { ActionResult } from "./auth.actions";

async function recalculateCapacities(venueId: string) {
  const supabase = await createServerSupabaseClient();
  const { data: floors } = await supabase
    .from("venue_floors")
    .select("id")
    .eq("venue_id", venueId);

  let venueTotal = 0;
  for (const floor of floors ?? []) {
    const { data: rows } = await supabase
      .from("seating_rows")
      .select("id")
      .eq("venue_floor_id", floor.id);
    const rowIds = (rows ?? []).map((r) => r.id);
    let floorTotal = 0;
    if (rowIds.length > 0) {
      const { count } = await supabase
        .from("seats")
        .select("id", { count: "exact", head: true })
        .in("seating_row_id", rowIds)
        .eq("is_active", true);
      floorTotal = count ?? 0;
    }
    venueTotal += floorTotal;
    await supabase.from("venue_floors").update({ capacity: floorTotal }).eq("id", floor.id);
  }
  await supabase.from("venues").update({ capacity: venueTotal }).eq("id", venueId);
}

export async function createDefaultTeatroBanguAction(): Promise<ActionResult<{ venueId: string }>> {
  const ctx = await requirePermission("venue:manage");
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase.rpc("create_default_teatro_bangu_venue", {
    p_school_id: ctx.school.id,
  });

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  revalidatePath("/admin/espetaculos");
  return { success: true, data: { venueId: data as string } };
}

/**
 * Cria a estrutura oficial completa do Teatro Miguel Falabella (NorteShopping — RJ)
 * com 440 lugares (1º Piso Plateia A..N sem K = 308 + 2º Piso Balcão O..T = 132).
 * Idempotente: não duplica caso o teatro já esteja cadastrado com assentos.
 */
export async function createTeatroMiguelFalabellaAction(): Promise<
  ActionResult<{ venueId: string; totalSeats: number; alreadyExists?: boolean }>
> {
  const ctx = await requirePermission("venue:manage");
  const supabase = await createServerSupabaseClient();

  const { data: existing } = await supabase
    .from("venues")
    .select("id, capacity")
    .eq("school_id", ctx.school.id)
    .ilike("name", TEATRO_MIGUEL_FALABELLA_META.name)
    .maybeSingle();

  if (existing && Number(existing.capacity ?? 0) > 0) {
    return {
      success: true,
      data: {
        venueId: existing.id as string,
        totalSeats: Number(existing.capacity),
        alreadyExists: true,
      },
    };
  }

  let venueId = existing?.id as string | undefined;
  if (!venueId) {
    const { data: createdVenue, error: vErr } = await supabase
      .from("venues")
      .insert({
        school_id: ctx.school.id,
        name: TEATRO_MIGUEL_FALABELLA_META.name,
        address: TEATRO_MIGUEL_FALABELLA_META.address,
        city: TEATRO_MIGUEL_FALABELLA_META.city,
        state: TEATRO_MIGUEL_FALABELLA_META.state,
        description: TEATRO_MIGUEL_FALABELLA_META.description,
        capacity: 0,
      })
      .select("id")
      .single();

    if (vErr || !createdVenue) {
      return { success: false, error: vErr?.message ?? "Erro ao criar Teatro Miguel Falabella." };
    }
    venueId = createdVenue.id as string;
  }

  // Cria 1º Piso (Plateia) e 2º Piso (Balcão — Acesso por escadas)
  const { data: floor1, error: f1Err } = await supabase
    .from("venue_floors")
    .insert({
      venue_id: venueId,
      name: "1º Piso — Plateia",
      floor_number: 1,
      description: "Plateia principal com fileiras A a N (sem K) e assentos acessíveis.",
      capacity: TEATRO_MIGUEL_FALABELLA_META.floor1Capacity,
      display_order: 1,
      layout_metadata: {
        row_label_position: "center",
        top_barrier_label: "PALCO",
        bottom_access_label: "Acesso Plateia",
      },
    })
    .select("id")
    .single();

  if (f1Err || !floor1) {
    return { success: false, error: f1Err?.message ?? "Erro ao criar 1º Piso (Plateia)." };
  }

  const { data: floor2, error: f2Err } = await supabase
    .from("venue_floors")
    .insert({
      venue_id: venueId,
      name: "2º Piso — Balcão",
      floor_number: 2,
      description: "Balcão superior (acesso por escadas) com fileiras O a T.",
      capacity: TEATRO_MIGUEL_FALABELLA_META.floor2Capacity,
      display_order: 2,
      layout_metadata: {
        row_label_position: "center",
        top_barrier_label: "PALCO — Acesso por escadas",
      },
    })
    .select("id")
    .single();

  if (f2Err || !floor2) {
    return { success: false, error: f2Err?.message ?? "Erro ao criar 2º Piso (Balcão)." };
  }

  // Cria setores Plateia e Balcão
  const { data: platSector, error: s1Err } = await supabase
    .from("sectors")
    .insert({
      venue_floor_id: floor1.id,
      name: "Plateia",
      code: "PLAT",
      placement: "main",
      color: "#1d4ed8",
      default_price_cents: 8000,
      display_order: 1,
      description: "Plateia — Fileiras A a N (308 lugares)",
    })
    .select("id")
    .single();

  if (s1Err || !platSector) {
    return { success: false, error: s1Err?.message ?? "Erro ao criar setor Plateia." };
  }

  const { data: balcSector, error: s2Err } = await supabase
    .from("sectors")
    .insert({
      venue_floor_id: floor2.id,
      name: "Balcão",
      code: "BALC",
      placement: "main",
      color: "#0b2454",
      default_price_cents: 6000,
      display_order: 1,
      description: "Balcão (Acesso por escadas) — Fileiras O a T (132 lugares)",
    })
    .select("id")
    .single();

  if (s2Err || !balcSector) {
    return { success: false, error: s2Err?.message ?? "Erro ao criar setor Balcão." };
  }

  let totalSeats = 0;
  const insertFloorPreset = async (floorId: string, sectorId: string, rows: PresetRowDef[]) => {
    for (const rowDef of rows) {
      const { data: rowData, error: rErr } = await supabase
        .from("seating_rows")
        .insert({
          venue_floor_id: floorId,
          sector_id: sectorId,
          label: rowDef.label,
          display_order: rowDef.display_order,
          visual_offset_x: rowDef.visual_offset_x ?? 0,
          visual_offset_y: rowDef.visual_offset_y ?? 0,
          alignment: "center",
          has_central_aisle: rowDef.has_central_aisle,
          row_notice: rowDef.row_notice ?? null,
          aisle_positions: rowDef.aisle_positions ?? [],
        })
        .select("id")
        .single();

      if (rErr || !rowData) {
        throw new Error(rErr?.message ?? `Erro ao criar fileira ${rowDef.label}`);
      }

      const seatRows = rowDef.seats.map((st) => ({
        seating_row_id: rowData.id,
        sector_id: sectorId,
        seat_number: st.seat_number,
        side: st.side,
        sort_order: st.sort_order,
        seat_type: st.seat_type,
        is_blocked_default: Boolean(st.is_blocked_default),
        is_active: true,
      }));

      const { error: stErr } = await supabase.from("seats").insert(seatRows);
      if (stErr) throw new Error(stErr.message);
      totalSeats += seatRows.length;
    }
  };

  try {
    await insertFloorPreset(floor1.id, platSector.id, TEATRO_MIGUEL_FALABELLA_FLOOR1_ROWS);
    await insertFloorPreset(floor2.id, balcSector.id, TEATRO_MIGUEL_FALABELLA_FLOOR2_ROWS);
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Erro ao gerar assentos do Teatro Miguel Falabella.",
    };
  }

  await recalculateCapacities(venueId);

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "VENUE_PRESET_CREATED",
    entity_type: "venues",
    entity_id: venueId,
    new_data: {
      name: TEATRO_MIGUEL_FALABELLA_META.name,
      total_seats: totalSeats,
    },
  });

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  revalidatePath("/admin/espetaculos");
  revalidatePath("/admin/espetaculos/novo");
  return { success: true, data: { venueId, totalSeats } };
}

/**
 * Cria uma Lona Cultural / Areninha sem cadeira marcada (Entrada Livre — Ordem de Chegada).
 * Idempotente: se já existir com vagas configuradas, retorna o cadastro existente.
 */
export async function createCulturalVenuePresetAction(
  presetKey: CulturalVenuePresetKey
): Promise<ActionResult<{ venueId: string; totalSeats: number; alreadyExists?: boolean }>> {
  const ctx = await requirePermission("venue:manage");
  const supabase = await createServerSupabaseClient();
  const preset = getCulturalVenuePreset(presetKey);

  const { data: existing } = await supabase
    .from("venues")
    .select("id, capacity")
    .eq("school_id", ctx.school.id)
    .ilike("name", preset.name)
    .maybeSingle();

  if (existing && Number(existing.capacity ?? 0) > 0) {
    return {
      success: true,
      data: {
        venueId: existing.id as string,
        totalSeats: Number(existing.capacity),
        alreadyExists: true,
      },
    };
  }

  let venueId = existing?.id as string | undefined;
  if (!venueId) {
    const { data: createdVenue, error: vErr } = await supabase
      .from("venues")
      .insert({
        school_id: ctx.school.id,
        name: preset.name,
        address: preset.address,
        city: preset.city,
        state: preset.state,
        description: preset.description,
        capacity: 0,
      })
      .select("id")
      .single();

    if (vErr || !createdVenue) {
      return { success: false, error: vErr?.message ?? `Erro ao criar ${preset.name}.` };
    }
    venueId = createdVenue.id as string;
  }

  const { data: floor, error: fErr } = await supabase
    .from("venue_floors")
    .insert({
      venue_id: venueId,
      name: preset.floorName,
      floor_number: 1,
      description: preset.floorDescription,
      capacity: preset.capacity,
      display_order: 1,
      layout_metadata: preset.layoutMetadata,
    })
    .select("id")
    .single();

  if (fErr || !floor) {
    return { success: false, error: fErr?.message ?? "Erro ao criar área única da lona cultural." };
  }

  const { data: sector, error: sErr } = await supabase
    .from("sectors")
    .insert({
      venue_floor_id: floor.id,
      name: preset.sectorName,
      code: preset.sectorCode,
      placement: "main",
      color: preset.sectorColor,
      default_price_cents: preset.defaultPriceCents,
      display_order: 1,
      description: `${preset.sectorName} — Lotação ${preset.capacity} lugares (sem cadeira marcada)`,
    })
    .select("id")
    .single();

  if (sErr || !sector) {
    return { success: false, error: sErr?.message ?? "Erro ao criar setor de entrada livre." };
  }

  const { data: rowData, error: rErr } = await supabase
    .from("seating_rows")
    .insert({
      venue_floor_id: floor.id,
      sector_id: sector.id,
      label: GENERAL_ADMISSION_ROW_LABEL,
      display_order: 1,
      visual_offset_x: 0,
      visual_offset_y: 0,
      alignment: "center",
      has_central_aisle: false,
      row_notice: "Sem cadeira marcada — ocupação por ordem de chegada",
      aisle_positions: [],
    })
    .select("id")
    .single();

  if (rErr || !rowData) {
    return { success: false, error: rErr?.message ?? "Erro ao configurar lote de lotação." };
  }

  const seatDefs = buildGeneralAdmissionSeats(preset.capacity);
  const seatRows = seatDefs.map((st) => ({
    seating_row_id: rowData.id,
    sector_id: sector.id,
    seat_number: st.seat_number,
    side: st.side,
    sort_order: st.sort_order,
    seat_type: st.seat_type,
    is_blocked_default: false,
    is_active: true,
  }));

  const { error: stErr } = await supabase.from("seats").insert(seatRows);
  if (stErr) {
    return { success: false, error: stErr.message };
  }

  await recalculateCapacities(venueId);

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "VENUE_GENERAL_ADMISSION_CREATED",
    entity_type: "venues",
    entity_id: venueId,
    new_data: {
      name: preset.name,
      seating_mode: "general_admission",
      capacity: preset.capacity,
    },
  });

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  revalidatePath("/admin/espetaculos");
  revalidatePath("/admin/espetaculos/novo");
  return { success: true, data: { venueId, totalSeats: preset.capacity } };
}

/**
 * Ajusta a lotação máxima de uma Lona Cultural / Arena sem cadeira marcada,
 * ativando/criando novas vagas ou desativando vagas excedentes sem apagar histórico.
 */
export async function updateGeneralAdmissionCapacityAction(
  venueId: string,
  newCapacity: number
): Promise<ActionResult<{ capacity: number }>> {
  const ctx = await requirePermission("venue:manage");
  const target = Math.floor(Number(newCapacity));
  if (!Number.isFinite(target) || target < 10 || target > 5000) {
    return { success: false, error: "Informe uma lotação válida entre 10 e 5.000 lugares." };
  }

  const supabase = await createServerSupabaseClient();
  const { data: venue } = await supabase
    .from("venues")
    .select("id, name")
    .eq("id", venueId)
    .eq("school_id", ctx.school.id)
    .single();

  if (!venue) {
    return { success: false, error: "Espaço cultural não encontrado." };
  }

  const { data: floors } = await supabase
    .from("venue_floors")
    .select("id, layout_metadata")
    .eq("venue_id", venueId)
    .order("display_order", { ascending: true });

  const gaFloor = (floors ?? []).find(
    (f) => (f.layout_metadata as { seating_mode?: string } | null)?.seating_mode === "general_admission"
  );
  if (!gaFloor) {
    return {
      success: false,
      error: "Este local usa cadeiras marcadas. Ajuste a lotação diretamente nas fileiras.",
    };
  }

  const { data: row } = await supabase
    .from("seating_rows")
    .select("id, sector_id")
    .eq("venue_floor_id", gaFloor.id)
    .order("display_order", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!row || !row.sector_id) {
    return { success: false, error: "Estrutura de lotação do espaço não encontrada." };
  }

  const { data: existingSeats } = await supabase
    .from("seats")
    .select("id, sort_order, is_active")
    .eq("seating_row_id", row.id)
    .order("sort_order", { ascending: true });

  const seatsList = existingSeats ?? [];
  const toActivate = seatsList
    .filter((s) => Number(s.sort_order) <= target && !s.is_active)
    .map((s) => s.id as string);
  const toDeactivate = seatsList
    .filter((s) => Number(s.sort_order) > target && s.is_active)
    .map((s) => s.id as string);

  if (toActivate.length > 0) {
    await supabase.from("seats").update({ is_active: true }).in("id", toActivate);
  }
  if (toDeactivate.length > 0) {
    await supabase.from("seats").update({ is_active: false }).in("id", toDeactivate);
  }

  const maxSortOrder = seatsList.reduce((m, s) => Math.max(m, Number(s.sort_order ?? 0)), 0);
  if (target > maxSortOrder) {
    const padWidth = Math.max(3, String(target).length);
    const toInsert = [];
    for (let i = maxSortOrder + 1; i <= target; i += 1) {
      toInsert.push({
        seating_row_id: row.id,
        sector_id: row.sector_id,
        seat_number: String(i).padStart(padWidth, "0"),
        side: "center",
        sort_order: i,
        seat_type: "standard",
        is_blocked_default: false,
        is_active: true,
      });
    }
    const { error: insErr } = await supabase.from("seats").insert(toInsert);
    if (insErr) {
      return { success: false, error: insErr.message };
    }
  }

  await recalculateCapacities(venueId);

  // Sincroniza automaticamente espetáculos futuros vinculados a este espaço
  const { data: linkedEvents } = await supabase
    .from("events")
    .select("id")
    .eq("venue_id", venueId)
    .in("status", ["draft", "preparing", "open"]);

  for (const ev of linkedEvents ?? []) {
    await supabase.rpc("sync_event_seats", { p_event_id: ev.id });
  }

  await supabase.from("audit_logs").insert({
    school_id: ctx.school.id,
    actor_id: ctx.user.id,
    action: "VENUE_GENERAL_ADMISSION_CAPACITY_UPDATED",
    entity_type: "venues",
    entity_id: venueId,
    new_data: { name: venue.name, capacity: target },
  });

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  revalidatePath("/admin/espetaculos");
  revalidatePath("/admin/bilheteria");
  return { success: true, data: { capacity: target } };
}

export async function applyTeatroBanguOfficialLayoutAction(
  venueId: string
): Promise<ActionResult<{ totalSeats: number; syncedEvents: number }>> {
  const ctx = await requirePermission("venue:manage");
  const supabase = await createServerSupabaseClient();

  const { data: venue } = await supabase
    .from("venues")
    .select("id")
    .eq("id", venueId)
    .eq("school_id", ctx.school.id)
    .single();

  if (!venue) {
    return { success: false, error: "Teatro não encontrado." };
  }

  const { data: floors } = await supabase
    .from("venue_floors")
    .select("id, floor_number")
    .eq("venue_id", venueId);

  const floor1 = floors?.find((f) => f.floor_number === 1);
  const floor2 = floors?.find((f) => f.floor_number === 2);

  if (!floor1 || !floor2) {
    return {
      success: false,
      error: "Crie o 1º Piso (Plateia) e o 2º Piso (Balcão) antes de importar a planta oficial.",
    };
  }

  // Impede sobrescrever se ja houver fileiras cadastradas
  const { count: existingRows } = await supabase
    .from("seating_rows")
    .select("id", { count: "exact", head: true })
    .in("venue_floor_id", [floor1.id, floor2.id]);

  if ((existingRows ?? 0) > 0) {
    return {
      success: false,
      error:
        "Este teatro já possui fileiras cadastradas. Para evitar perda de dados, a importação oficial só executa em pisos vazios.",
    };
  }

  const { data: sectors } = await supabase
    .from("sectors")
    .select("id, venue_floor_id, code")
    .in("venue_floor_id", [floor1.id, floor2.id]);

  const sectorByCode = new Map<string, string>();
  for (const s of sectors ?? []) {
    sectorByCode.set(`${s.venue_floor_id}:${s.code}`, s.id);
  }

  let totalSeats = 0;

  async function insertFloorPreset(floorId: string, presetRows: PresetRowDef[]) {
    for (const rowDef of presetRows) {
      const sectorId = sectorByCode.get(`${floorId}:${rowDef.sector_code}`);
      if (!sectorId) continue;

      const { data: insertedRow, error: rowErr } = await supabase
        .from("seating_rows")
        .insert({
          venue_floor_id: floorId,
          sector_id: sectorId,
          label: rowDef.label,
          display_order: rowDef.display_order,
          visual_offset_x: rowDef.visual_offset_x ?? 0,
          visual_offset_y: rowDef.visual_offset_y ?? 0,
          alignment: "center",
          has_central_aisle: rowDef.has_central_aisle,
          row_notice: rowDef.row_notice ?? null,
          aisle_positions: rowDef.aisle_positions ?? [],
        })
        .select("id")
        .single();

      if (rowErr || !insertedRow) {
        throw new Error(rowErr?.message ?? `Erro ao criar fileira ${rowDef.label}`);
      }

      const seatsPayload = rowDef.seats.map((seat) => ({
        seating_row_id: insertedRow.id,
        sector_id: sectorId,
        seat_number: seat.seat_number,
        side: seat.side,
        sort_order: seat.sort_order,
        seat_type: seat.seat_type,
        is_blocked_default: seat.is_blocked_default ?? false,
        is_active: true,
      }));

      const { error: seatsErr } = await supabase.from("seats").insert(seatsPayload);
      if (seatsErr) {
        throw new Error(seatsErr.message);
      }
      totalSeats += seatsPayload.length;
    }
  }

  try {
    await insertFloorPreset(floor1.id, TEATRO_BANGU_FLOOR1_ROWS);
    await insertFloorPreset(floor2.id, TEATRO_BANGU_FLOOR2_ROWS);
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Erro ao importar planta oficial.",
    };
  }

  await recalculateCapacities(venueId);

  // Sincroniza automaticamente todos os espetaculos vinculados a este teatro
  const { data: events } = await supabase
    .from("events")
    .select("id")
    .eq("venue_id", venueId)
    .eq("school_id", ctx.school.id);

  let syncedEvents = 0;
  for (const ev of events ?? []) {
    await supabase.rpc("sync_event_seats", { p_event_id: ev.id });
    syncedEvents += 1;
  }

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  revalidatePath("/admin/bilheteria");
  revalidatePath("/admin/espetaculos");
  revalidatePath("/admin/dashboard");

  return { success: true, data: { totalSeats, syncedEvents } };
}

export async function upsertVenueAction(
  input: unknown,
  venueId?: string
): Promise<ActionResult<{ id: string }>> {
  const ctx = await requirePermission("venue:manage");
  const parsed = venueSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Dados do teatro inválidos" };
  }

  const supabase = await createServerSupabaseClient();
  if (venueId) {
    const { error } = await supabase
      .from("venues")
      .update(parsed.data)
      .eq("id", venueId)
      .eq("school_id", ctx.school.id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/mapa-assentos");
    revalidatePath("/admin/mapa-assentos/configurar");
    return { success: true, data: { id: venueId } };
  }

  const { data, error } = await supabase
    .from("venues")
    .insert({ ...parsed.data, school_id: ctx.school.id })
    .select("id")
    .single();
  if (error) return { success: false, error: error.message };

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true, data: { id: data.id } };
}

export async function upsertFloorAction(
  input: unknown,
  floorId?: string
): Promise<ActionResult<{ id: string }>> {
  await requirePermission("venue:manage");
  const parsed = floorSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Dados do piso inválidos" };
  }

  const {
    row_label_position,
    top_barrier_label,
    bottom_access_label,
    side_exit_label,
    partial_view_notice,
    ...rest
  } = parsed.data;

  const payload = {
    ...rest,
    layout_metadata: {
      row_label_position,
      top_barrier_label: top_barrier_label || undefined,
      bottom_access_label: bottom_access_label || undefined,
      side_exit_label: side_exit_label || undefined,
      partial_view_notice: partial_view_notice || undefined,
    },
  };

  const supabase = await createServerSupabaseClient();
  if (floorId) {
    const { error } = await supabase.from("venue_floors").update(payload).eq("id", floorId);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/mapa-assentos");
    revalidatePath("/admin/mapa-assentos/configurar");
    return { success: true, data: { id: floorId } };
  }

  const { data, error } = await supabase
    .from("venue_floors")
    .insert(payload)
    .select("id")
    .single();
  if (error) return { success: false, error: error.message };

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true, data: { id: data.id } };
}

export async function deleteFloorAction(floorId: string): Promise<ActionResult> {
  await requirePermission("venue:manage");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("venue_floors").delete().eq("id", floorId);
  if (error) {
    return {
      success: false,
      error: "Não é possível remover este piso (verifique se há assentos vinculados a espetáculos).",
    };
  }
  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true };
}

export async function upsertSectorAction(
  input: unknown,
  sectorId?: string
): Promise<ActionResult<{ id: string }>> {
  await requirePermission("venue:manage");
  const parsed = sectorSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Dados do setor inválidos" };
  }

  const supabase = await createServerSupabaseClient();
  if (sectorId) {
    const { error } = await supabase.from("sectors").update(parsed.data).eq("id", sectorId);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/mapa-assentos");
    revalidatePath("/admin/mapa-assentos/configurar");
    return { success: true, data: { id: sectorId } };
  }

  const { data, error } = await supabase
    .from("sectors")
    .insert(parsed.data)
    .select("id")
    .single();
  if (error) return { success: false, error: error.message };

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true, data: { id: data.id } };
}

export async function deleteSectorAction(sectorId: string): Promise<ActionResult> {
  await requirePermission("venue:manage");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("sectors").delete().eq("id", sectorId);
  if (error) {
    return {
      success: false,
      error: "Não é possível remover este setor enquanto existirem assentos vinculados a ele.",
    };
  }
  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true };
}

export async function upsertRowAction(
  input: unknown,
  rowId?: string
): Promise<ActionResult<{ id: string }>> {
  await requirePermission("venue:manage");
  const parsed = rowSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Dados da fileira inválidos" };
  }

  const supabase = await createServerSupabaseClient();
  if (rowId) {
    const { error } = await supabase.from("seating_rows").update(parsed.data).eq("id", rowId);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/mapa-assentos");
    revalidatePath("/admin/mapa-assentos/configurar");
    return { success: true, data: { id: rowId } };
  }

  const { data, error } = await supabase
    .from("seating_rows")
    .insert(parsed.data)
    .select("id")
    .single();
  if (error) return { success: false, error: error.message };

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true, data: { id: data.id } };
}

export async function deleteRowAction(rowId: string, venueId: string): Promise<ActionResult> {
  await requirePermission("venue:manage");
  const supabase = await createServerSupabaseClient();

  // Verifica se algum assento desta fileira ja esta vinculado a event_seats
  const { data: seats } = await supabase.from("seats").select("id").eq("seating_row_id", rowId);
  const seatIds = (seats ?? []).map((s) => s.id);
  if (seatIds.length > 0) {
    const { count } = await supabase
      .from("event_seats")
      .select("id", { count: "exact", head: true })
      .in("seat_id", seatIds);
    if ((count ?? 0) > 0) {
      // Soft-delete dos assentos para preservar integridade de eventos existentes
      await supabase.from("seats").update({ is_active: false }).in("id", seatIds);
      await recalculateCapacities(venueId);
      revalidatePath("/admin/mapa-assentos");
      revalidatePath("/admin/mapa-assentos/configurar");
      return {
        success: true,
      };
    }
  }

  const { error } = await supabase.from("seating_rows").delete().eq("id", rowId);
  if (error) return { success: false, error: error.message };

  await recalculateCapacities(venueId);
  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true };
}

export async function generateSeatsForRowAction(
  input: unknown,
  venueId: string
): Promise<ActionResult<{ created: number }>> {
  await requirePermission("venue:manage");
  const parsed = generateSeatsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Parâmetros de geração inválidos",
    };
  }

  const {
    seating_row_id,
    sector_id,
    side,
    quantity,
    start_number,
    step,
    seat_type,
    is_blocked_default,
    replace_existing_side,
  } = parsed.data;

  const supabase = await createServerSupabaseClient();

  if (replace_existing_side) {
    const { data: existingSideSeats } = await supabase
      .from("seats")
      .select("id")
      .eq("seating_row_id", seating_row_id)
      .eq("side", side)
      .eq("is_active", true);

    const existingIds = (existingSideSeats ?? []).map((s) => s.id);
    if (existingIds.length > 0) {
      const { count } = await supabase
        .from("event_seats")
        .select("id", { count: "exact", head: true })
        .in("seat_id", existingIds);
      if ((count ?? 0) > 0) {
        await supabase.from("seats").update({ is_active: false }).in("id", existingIds);
      } else {
        await supabase.from("seats").delete().in("id", existingIds);
      }
    }
  }

  const { data: existingSeats } = await supabase
    .from("seats")
    .select("seat_number, sort_order")
    .eq("seating_row_id", seating_row_id)
    .eq("is_active", true);

  const usedNumbers = new Set((existingSeats ?? []).map((s) => s.seat_number));
  const maxSort = (existingSeats ?? []).reduce((max, s) => Math.max(max, s.sort_order), 0);

  const toInsert = [];
  for (let i = 0; i < quantity; i++) {
    const num = start_number + i * step;
    if (num <= 0) {
      return {
        success: false,
        error: "A sequência de numeração gerou um número menor ou igual a zero.",
      };
    }
    const seatNumber = String(num);
    if (usedNumbers.has(seatNumber)) {
      return {
        success: false,
        error: `O assento número ${seatNumber} já existe nesta fileira. Ajuste a numeração inicial ou marque substituir bloco.`,
      };
    }
    usedNumbers.add(seatNumber);
    toInsert.push({
      seating_row_id,
      sector_id,
      seat_number: seatNumber,
      side,
      sort_order: maxSort + i + 1,
      seat_type,
      is_blocked_default,
      is_active: true,
    });
  }

  const { error } = await supabase.from("seats").insert(toInsert);
  if (error) return { success: false, error: error.message };

  await recalculateCapacities(venueId);
  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true, data: { created: toInsert.length } };
}

export async function updateSeatAction(input: unknown): Promise<ActionResult> {
  await requirePermission("venue:manage");
  const parsed = updateSeatSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Dados do assento inválidos" };
  }

  const { seat_id, ...fields } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("seats").update(fields).eq("id", seat_id);
  if (error) return { success: false, error: error.message };

  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true };
}

export async function deactivateSeatAction(
  seatId: string,
  venueId: string
): Promise<ActionResult> {
  await requirePermission("venue:manage");
  const supabase = await createServerSupabaseClient();

  const { count } = await supabase
    .from("event_seats")
    .select("id", { count: "exact", head: true })
    .eq("seat_id", seatId);

  if ((count ?? 0) > 0) {
    const { error } = await supabase.from("seats").update({ is_active: false }).eq("id", seatId);
    if (error) return { success: false, error: error.message };
  } else {
    const { error } = await supabase.from("seats").delete().eq("id", seatId);
    if (error) return { success: false, error: error.message };
  }

  await recalculateCapacities(venueId);
  revalidatePath("/admin/mapa-assentos");
  revalidatePath("/admin/mapa-assentos/configurar");
  return { success: true };
}
