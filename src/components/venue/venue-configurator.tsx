"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Accessibility,
  Building2,
  Edit3,
  EyeOff,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  applyTeatroBanguOfficialLayoutAction,
  createCulturalVenuePresetAction,
  createDefaultTeatroBanguAction,
  createTeatroMiguelFalabellaAction,
  deactivateSeatAction,
  deleteFloorAction,
  deleteRowAction,
  deleteSectorAction,
  generateSeatsForRowAction,
  updateGeneralAdmissionCapacityAction,
  updateSeatAction,
  upsertFloorAction,
  upsertRowAction,
  upsertSectorAction,
  upsertVenueAction,
} from "@/actions/venue.actions";
import {
  isGeneralAdmissionFloor,
  type CulturalVenuePresetKey,
} from "@/lib/venue-presets/lonas-culturais";
import type { VenueWithStructure } from "@/lib/queries/venue-and-events";
import {
  formatCents,
  parseCurrencyInputToCents,
  SEAT_TYPE_LABELS,
} from "@/lib/formatters";
import type {
  RowAlignment,
  Seat,
  SeatSide,
  SeatType,
  SectorPlacement,
} from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function VenueConfigurator({ venues }: { venues: VenueWithStructure[] }) {
  const router = useRouter();
  const [selectedVenueId, setSelectedVenueId] = useState<string>(venues[0]?.id ?? "");
  const activeVenue = venues.find((v) => v.id === selectedVenueId) ?? venues[0] ?? null;

  const [selectedFloorId, setSelectedFloorId] = useState<string>(
    activeVenue?.floors[0]?.id ?? ""
  );
  const activeFloor =
    activeVenue?.floors.find((f) => f.id === selectedFloorId) ??
    activeVenue?.floors[0] ??
    null;

  const [busy, setBusy] = useState(false);
  const [gaCapacityDraft, setGaCapacityDraft] = useState<string>("");

  // Dialog states
  const [venueDialogOpen, setVenueDialogOpen] = useState(false);
  const [editingVenue, setEditingVenue] = useState(false);
  const [venueForm, setVenueForm] = useState({
    name: "",
    address: "",
    city: "Rio de Janeiro",
    state: "RJ",
    description: "",
  });

  const [floorDialogOpen, setFloorDialogOpen] = useState(false);
  const [editingFloorId, setEditingFloorId] = useState<string | null>(null);
  const [floorForm, setFloorForm] = useState({
    name: "",
    floor_number: 1,
    description: "",
    display_order: 1,
    row_label_position: "center" as "center" | "sides",
    top_barrier_label: "PALCO",
    bottom_access_label: "Acesso Plateia",
    side_exit_label: "Saída de Emergência",
    partial_view_notice: "",
  });

  const [sectorDialogOpen, setSectorDialogOpen] = useState(false);
  const [editingSectorId, setEditingSectorId] = useState<string | null>(null);
  const [sectorForm, setSectorForm] = useState({
    name: "",
    code: "",
    placement: "main" as SectorPlacement,
    color: "#6D2842",
    priceReais: "80,00",
    display_order: 1,
    description: "",
  });

  const [rowDialogOpen, setRowDialogOpen] = useState(false);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [rowForm, setRowForm] = useState({
    label: "A",
    sector_id: "",
    display_order: 1,
    visual_offset_x: 0,
    visual_offset_y: 0,
    alignment: "center" as RowAlignment,
    has_central_aisle: true,
    row_notice: "",
    obstacle_label: "",
  });

  const [genSeatsRowId, setGenSeatsRowId] = useState<string | null>(null);
  const [genForm, setGenForm] = useState({
    sector_id: "",
    side: "left" as SeatSide,
    quantity: 10,
    start_number: 1,
    step: 1,
    seat_type: "standard" as SeatType,
    is_blocked_default: false,
    replace_existing_side: false,
  });

  const [editingSeat, setEditingSeat] = useState<Seat | null>(null);
  const [seatEditForm, setSeatEditForm] = useState({
    seat_number: "",
    sector_id: "",
    side: "center" as SeatSide,
    seat_type: "standard" as SeatType,
    is_blocked_default: false,
    notes: "",
  });

  async function handleInitTeatroBangu() {
    setBusy(true);
    const res = await createDefaultTeatroBanguAction();
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao inicializar Teatro Bangu Shopping.");
      return;
    }
    toast.success("Estrutura base do Teatro Bangu Shopping criada (1º e 2º pisos, sem assentos inventados).");
    if (res.data?.venueId) setSelectedVenueId(res.data.venueId);
    router.refresh();
  }

  async function handleInitTeatroMiguelFalabella() {
    setBusy(true);
    const res = await createTeatroMiguelFalabellaAction();
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao criar Teatro Miguel Falabella.");
      return;
    }
    toast.success(
      res.data?.alreadyExists
        ? `Teatro Miguel Falabella já cadastrado (${res.data.totalSeats} lugares).`
        : `Planta oficial do Teatro Miguel Falabella criada com ${res.data?.totalSeats ?? 440} lugares!`
    );
    if (res.data?.venueId) setSelectedVenueId(res.data.venueId);
    router.refresh();
  }

  async function handleInitCulturalVenue(presetKey: CulturalVenuePresetKey) {
    setBusy(true);
    const res = await createCulturalVenuePresetAction(presetKey);
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao criar espaço cultural.");
      return;
    }
    const label =
      presetKey === "arlindo_cruz"
        ? "Espaço Cultural Arlindo Cruz"
        : "Areninha Cultural Hermeto Pascoal";
    toast.success(
      res.data?.alreadyExists
        ? `${label} já cadastrado (${res.data.totalSeats} vagas — sem cadeira marcada).`
        : `${label} cadastrado com ${res.data?.totalSeats ?? 0} vagas (sem cadeira marcada)!`
    );
    if (res.data?.venueId) {
      setSelectedVenueId(res.data.venueId);
      setGaCapacityDraft("");
    }
    router.refresh();
  }

  async function handleUpdateGaCapacity(venueId: string, fallbackCapacity: number) {
    const parsed = Number(gaCapacityDraft || fallbackCapacity);
    setBusy(true);
    const res = await updateGeneralAdmissionCapacityAction(venueId, parsed);
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao atualizar lotação.");
      return;
    }
    toast.success(
      `Lotação atualizada para ${res.data?.capacity ?? parsed} lugares (sem cadeira marcada).`
    );
    setGaCapacityDraft("");
    router.refresh();
  }

  async function handleApplyOfficialTeatroBangu() {
    if (!activeVenue) return;
    setBusy(true);
    const res = await applyTeatroBanguOfficialLayoutAction(activeVenue.id);
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao importar planta oficial.");
      return;
    }
    toast.success(
      `Planta oficial importada: ${res.data?.totalSeats ?? 0} assentos (${res.data?.syncedEvents ?? 0} espetáculo(s) sincronizado(s)).`
    );
    router.refresh();
  }

  function openNewVenue() {
    setEditingVenue(false);
    setVenueForm({ name: "", address: "", city: "Rio de Janeiro", state: "RJ", description: "" });
    setVenueDialogOpen(true);
  }

  function openEditVenue() {
    if (!activeVenue) return;
    setEditingVenue(true);
    setVenueForm({
      name: activeVenue.name,
      address: activeVenue.address ?? "",
      city: activeVenue.city ?? "",
      state: activeVenue.state ?? "",
      description: activeVenue.description ?? "",
    });
    setVenueDialogOpen(true);
  }

  async function submitVenue() {
    setBusy(true);
    const res = await upsertVenueAction(
      { ...venueForm, capacity: activeVenue?.capacity ?? 0 },
      editingVenue && activeVenue ? activeVenue.id : undefined
    );
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar teatro.");
      return;
    }
    toast.success("Teatro salvo com sucesso.");
    setVenueDialogOpen(false);
    if (res.data?.id) setSelectedVenueId(res.data.id);
    router.refresh();
  }

  function openNewFloor() {
    if (!activeVenue) return;
    const nextNum = (activeVenue.floors.length ?? 0) + 1;
    setEditingFloorId(null);
    setFloorForm({
      name: nextNum === 1 ? "1º Piso — Plateia" : `${nextNum}º Piso — Balcão`,
      floor_number: nextNum,
      description: "",
      display_order: nextNum,
      row_label_position: nextNum === 1 ? "center" : "sides",
      top_barrier_label: nextNum === 1 ? "PALCO" : "Guarda-Corpo Espelhado",
      bottom_access_label: nextNum === 1 ? "Acesso Plateia" : "Acesso por escada",
      side_exit_label: nextNum === 1 ? "Saída de Emergência" : "",
      partial_view_notice: "",
    });
    setFloorDialogOpen(true);
  }

  function openEditFloor() {
    if (!activeFloor) return;
    setEditingFloorId(activeFloor.id);
    setFloorForm({
      name: activeFloor.name,
      floor_number: activeFloor.floor_number,
      description: activeFloor.description ?? "",
      display_order: activeFloor.display_order,
      row_label_position: activeFloor.layout_metadata?.row_label_position ?? "center",
      top_barrier_label: activeFloor.layout_metadata?.top_barrier_label ?? "",
      bottom_access_label: activeFloor.layout_metadata?.bottom_access_label ?? "",
      side_exit_label: activeFloor.layout_metadata?.side_exit_label ?? "",
      partial_view_notice: activeFloor.layout_metadata?.partial_view_notice ?? "",
    });
    setFloorDialogOpen(true);
  }

  async function submitFloor() {
    if (!activeVenue) return;
    setBusy(true);
    const res = await upsertFloorAction(
      {
        venue_id: activeVenue.id,
        name: floorForm.name,
        floor_number: Number(floorForm.floor_number),
        description: floorForm.description,
        capacity: editingFloorId && activeFloor ? activeFloor.capacity : 0,
        display_order: Number(floorForm.display_order),
        row_label_position: floorForm.row_label_position,
        top_barrier_label: floorForm.top_barrier_label,
        bottom_access_label: floorForm.bottom_access_label,
        side_exit_label: floorForm.side_exit_label,
        partial_view_notice: floorForm.partial_view_notice,
      },
      editingFloorId ?? undefined
    );
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar piso.");
      return;
    }
    toast.success("Piso salvo.");
    setFloorDialogOpen(false);
    if (res.data?.id) setSelectedFloorId(res.data.id);
    router.refresh();
  }

  async function handleDeleteFloor(floorId: string) {
    setBusy(true);
    const res = await deleteFloorAction(floorId);
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao remover piso.");
      return;
    }
    toast.success("Piso removido.");
    router.refresh();
  }

  function openNewSector() {
    if (!activeFloor) return;
    setEditingSectorId(null);
    setSectorForm({
      name: "",
      code: "",
      placement: "main",
      color: "#6D2842",
      priceReais: "80,00",
      display_order: activeFloor.sectors.length + 1,
      description: "",
    });
    setSectorDialogOpen(true);
  }

  function openEditSector(sector: VenueWithStructure["floors"][number]["sectors"][number]) {
    setEditingSectorId(sector.id);
    setSectorForm({
      name: sector.name,
      code: sector.code,
      placement: sector.placement,
      color: sector.color,
      priceReais: (sector.default_price_cents / 100).toFixed(2).replace(".", ","),
      display_order: sector.display_order,
      description: sector.description ?? "",
    });
    setSectorDialogOpen(true);
  }

  async function submitSector() {
    if (!activeFloor) return;
    setBusy(true);
    const res = await upsertSectorAction(
      {
        venue_floor_id: activeFloor.id,
        name: sectorForm.name,
        code: sectorForm.code.toUpperCase(),
        placement: sectorForm.placement,
        color: sectorForm.color,
        default_price_cents: parseCurrencyInputToCents(sectorForm.priceReais),
        display_order: Number(sectorForm.display_order),
        description: sectorForm.description,
      },
      editingSectorId ?? undefined
    );
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar setor.");
      return;
    }
    toast.success("Setor salvo.");
    setSectorDialogOpen(false);
    router.refresh();
  }

  async function handleDeleteSector(sectorId: string) {
    setBusy(true);
    const res = await deleteSectorAction(sectorId);
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Não foi possível excluir setor.");
      return;
    }
    toast.success("Setor removido.");
    router.refresh();
  }

  function openNewRow() {
    if (!activeFloor) return;
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const nextLetter = alphabet[activeFloor.rows.length] ?? `F${activeFloor.rows.length + 1}`;
    setEditingRowId(null);
    setRowForm({
      label: nextLetter,
      sector_id: activeFloor.sectors[0]?.id ?? "",
      display_order: activeFloor.rows.length + 1,
      visual_offset_x: 0,
      visual_offset_y: 0,
      alignment: "center",
      has_central_aisle: true,
      row_notice: "",
      obstacle_label: "",
    });
    setRowDialogOpen(true);
  }

  function openEditRow(row: VenueWithStructure["floors"][number]["rows"][number]) {
    setEditingRowId(row.id);
    const firstObstacle = row.aisle_positions?.find((a) => a.kind === "obstacle");
    setRowForm({
      label: row.label,
      sector_id: row.sector_id ?? activeFloor?.sectors[0]?.id ?? "",
      display_order: row.display_order,
      visual_offset_x: row.visual_offset_x,
      visual_offset_y: row.visual_offset_y,
      alignment: row.alignment,
      has_central_aisle: row.has_central_aisle,
      row_notice: row.row_notice ?? "",
      obstacle_label: firstObstacle?.label ?? "",
    });
    setRowDialogOpen(true);
  }

  async function submitRow() {
    if (!activeFloor) return;
    setBusy(true);
    const aislePositions = rowForm.obstacle_label.trim()
      ? [
          {
            after_index: 0,
            width_units: 4,
            label: rowForm.obstacle_label.trim(),
            kind: "obstacle" as const,
          },
        ]
      : [];

    const res = await upsertRowAction(
      {
        venue_floor_id: activeFloor.id,
        sector_id: rowForm.sector_id || null,
        label: rowForm.label.toUpperCase(),
        display_order: Number(rowForm.display_order),
        visual_offset_x: Number(rowForm.visual_offset_x),
        visual_offset_y: Number(rowForm.visual_offset_y),
        alignment: rowForm.alignment,
        has_central_aisle: rowForm.has_central_aisle,
        row_notice: rowForm.row_notice || null,
        aisle_positions: aislePositions,
      },
      editingRowId ?? undefined
    );
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar fileira.");
      return;
    }
    toast.success("Fileira salva.");
    setRowDialogOpen(false);
    router.refresh();
  }

  async function handleDeleteRow(rowId: string) {
    if (!activeVenue) return;
    setBusy(true);
    const res = await deleteRowAction(rowId, activeVenue.id);
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao remover fileira.");
      return;
    }
    toast.success("Fileira removida.");
    router.refresh();
  }

  function openGenerateSeats(row: VenueWithStructure["floors"][number]["rows"][number]) {
    const defaultSector = row.sector_id ?? activeFloor?.sectors[0]?.id ?? "";
    setGenSeatsRowId(row.id);
    setGenForm({
      sector_id: defaultSector,
      side: row.has_central_aisle ? "left" : "center",
      quantity: 10,
      start_number: 1,
      step: 1,
      seat_type: "standard",
      is_blocked_default: false,
      replace_existing_side: false,
    });
  }

  async function submitGenerateSeats() {
    if (!genSeatsRowId || !activeVenue) return;
    setBusy(true);
    const res = await generateSeatsForRowAction(
      {
        seating_row_id: genSeatsRowId,
        sector_id: genForm.sector_id,
        side: genForm.side,
        quantity: Number(genForm.quantity),
        start_number: Number(genForm.start_number),
        step: Number(genForm.step),
        seat_type: genForm.seat_type,
        is_blocked_default: genForm.is_blocked_default,
        replace_existing_side: genForm.replace_existing_side,
      },
      activeVenue.id
    );
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao gerar assentos.");
      return;
    }
    toast.success(`${res.data?.created ?? 0} assento(s) adicionados à fileira.`);
    setGenSeatsRowId(null);
    router.refresh();
  }

  function openSeatEditor(seat: Seat) {
    setEditingSeat(seat);
    setSeatEditForm({
      seat_number: seat.seat_number,
      sector_id: seat.sector_id,
      side: seat.side,
      seat_type: seat.seat_type,
      is_blocked_default: seat.is_blocked_default,
      notes: seat.notes ?? "",
    });
  }

  async function submitSeatEdit() {
    if (!editingSeat) return;
    setBusy(true);
    const res = await updateSeatAction({
      seat_id: editingSeat.id,
      ...seatEditForm,
    });
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao atualizar assento.");
      return;
    }
    toast.success("Assento atualizado.");
    setEditingSeat(null);
    router.refresh();
  }

  async function handleDeactivateSeat() {
    if (!editingSeat || !activeVenue) return;
    setBusy(true);
    const res = await deactivateSeatAction(editingSeat.id, activeVenue.id);
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao remover assento.");
      return;
    }
    toast.success("Assento removido da planta.");
    setEditingSeat(null);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {/* Seletor de Teatro ou Inicializacao Teatro Bangu */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              Teatro e Planta Base
            </CardTitle>
            <CardDescription>
              Configure a estrutura real do teatro. Nenhum assento é inventado automaticamente —
              você define cada fileira, bloco esquerdo/direito, numeração e assentos especiais.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={handleInitTeatroBangu} disabled={busy}>
              <Sparkles className="h-4 w-4" />
              Teatro Bangu Shopping
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleInitTeatroMiguelFalabella}
              disabled={busy}
              className="border-blue-200 text-[#0b2454] hover:bg-blue-50"
            >
              <Sparkles className="h-4 w-4 text-[#1d4ed8]" />
              Teatro Miguel Falabella (440)
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleInitCulturalVenue("arlindo_cruz")}
              disabled={busy}
              className="border-blue-200 text-[#0b2454] hover:bg-blue-50"
            >
              <Users className="h-4 w-4 text-[#1d4ed8]" />
              Espaço Arlindo Cruz (120)
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleInitCulturalVenue("hermeto_pascoal")}
              disabled={busy}
              className="border-blue-200 text-[#0b2454] hover:bg-blue-50"
            >
              <Users className="h-4 w-4 text-[#1d4ed8]" />
              Areninha Hermeto Pascoal (320)
            </Button>
            <Button size="sm" onClick={openNewVenue}>
              <Plus className="h-4 w-4" />
              Novo Teatro
            </Button>
          </div>
        </CardHeader>

        {activeVenue ? (
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 rounded-lg bg-muted/50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {venues.length > 1 ? (
                    <select
                      className="h-8 rounded-md border border-input bg-card px-2.5 text-sm font-semibold"
                      value={activeVenue.id}
                      onChange={(e) => {
                        setSelectedVenueId(e.target.value);
                        setGaCapacityDraft("");
                        const v = venues.find((x) => x.id === e.target.value);
                        setSelectedFloorId(v?.floors[0]?.id ?? "");
                      }}
                    >
                      {venues.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-semibold text-base">{activeVenue.name}</span>
                  )}
                  <Badge variant="secondary">{activeVenue.capacity} assento(s) configurados</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {[activeVenue.address, activeVenue.city, activeVenue.state]
                    .filter(Boolean)
                    .join(" · ") || "Endereço não informado"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeVenue.capacity === 0 && activeVenue.floors.length >= 2 && (
                  <Button
                    size="sm"
                    variant="default"
                    onClick={handleApplyOfficialTeatroBangu}
                    disabled={busy}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Importar planta oficial (532 lugares)
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={openEditVenue}>
                  <Edit3 className="h-3.5 w-3.5" />
                  Editar teatro
                </Button>
                <Button size="sm" variant="secondary" onClick={openNewFloor}>
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar piso
                </Button>
              </div>
            </div>

            {activeVenue.floors.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                Nenhum piso configurado. Adicione o <strong>1º Piso — Plateia</strong> e o{" "}
                <strong>2º Piso — Balcão</strong>.
              </div>
            ) : (
              <Tabs
                value={activeFloor?.id}
                onValueChange={setSelectedFloorId}
                className="w-full"
              >
                <TabsList className="flex flex-wrap h-auto gap-1">
                  {activeVenue.floors.map((floor) => (
                    <TabsTrigger key={floor.id} value={floor.id}>
                      {floor.name} ({floor.capacity})
                    </TabsTrigger>
                  ))}
                </TabsList>

                {activeVenue.floors.map((floor) => (
                  <TabsContent key={floor.id} value={floor.id} className="space-y-6">
                    {/* Cabecalho do Piso + Setores */}
                    <div className="grid gap-4 lg:grid-cols-2">
                      <Card>
                        <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
                          <div>
                            <CardTitle className="text-sm">{floor.name}</CardTitle>
                            <CardDescription className="text-xs">
                              {floor.description || "Sem descrição"}
                            </CardDescription>
                          </div>
                          <div className="flex gap-1.5">
                            <Button variant="outline" size="sm" onClick={openEditFloor}>
                              <Edit3 className="h-3.5 w-3.5" />
                              Editar
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive hover:text-destructive"
                              onClick={() => handleDeleteFloor(floor.id)}
                              title="Remover piso"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground space-y-1">
                          <div>
                            <strong>Posição das letras:</strong>{" "}
                            {floor.layout_metadata?.row_label_position === "sides"
                              ? "Nas duas laterais (estilo Balcão)"
                              : "No corredor central (estilo Plateia)"}
                          </div>
                          {floor.layout_metadata?.top_barrier_label && (
                            <div>
                              <strong>Referência superior:</strong>{" "}
                              {floor.layout_metadata.top_barrier_label}
                            </div>
                          )}
                          {floor.layout_metadata?.bottom_access_label && (
                            <div>
                              <strong>Acesso inferior:</strong>{" "}
                              {floor.layout_metadata.bottom_access_label}
                            </div>
                          )}
                          {floor.layout_metadata?.partial_view_notice && (
                            <div className="text-amber-700">
                              <strong>Aviso:</strong> {floor.layout_metadata.partial_view_notice}
                            </div>
                          )}
                        </CardContent>
                      </Card>

                      <Card>
                        <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
                          <div>
                            <CardTitle className="text-sm">Setores deste piso</CardTitle>
                            <CardDescription className="text-xs">
                              Plateia, Balcão ou Camarotes laterais opcionais.
                            </CardDescription>
                          </div>
                          <Button size="sm" variant="outline" onClick={openNewSector}>
                            <Plus className="h-3.5 w-3.5" />
                            Novo setor
                          </Button>
                        </CardHeader>
                        <CardContent className="space-y-2">
                          {floor.sectors.length === 0 ? (
                            <p className="text-xs text-muted-foreground">
                              Adicione pelo menos um setor antes de criar fileiras e assentos.
                            </p>
                          ) : (
                            floor.sectors.map((sec) => (
                              <div
                                key={sec.id}
                                className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    className="h-3 w-3 rounded-full shrink-0"
                                    style={{ backgroundColor: sec.color }}
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium truncate">
                                      {sec.name}{" "}
                                      <span className="text-xs text-muted-foreground">
                                        ({sec.code})
                                      </span>
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                      Preço padrão: {formatCents(sec.default_price_cents)} ·{" "}
                                      {sec.placement === "main"
                                        ? "Área central"
                                        : sec.placement === "left_wing"
                                          ? "Lateral esquerda (Camarote)"
                                          : "Lateral direita (Camarote)"}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => openEditSector(sec)}
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="text-destructive"
                                    onClick={() => handleDeleteSector(sec.id)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>
                            ))
                          )}
                        </CardContent>
                      </Card>
                    </div>

                    {/* Fileiras e Assentos (ou Controle de Lotação para Lona Cultural sem cadeira marcada) */}
                    {isGeneralAdmissionFloor(floor) ? (
                      <Card className="border-blue-200 bg-blue-50/30">
                        <CardHeader>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <CardTitle className="flex items-center gap-2 text-base text-[#0b2454]">
                                <Users className="h-4 w-4 text-[#1d4ed8]" />
                                Entrada Livre — Sem Cadeira Marcada
                              </CardTitle>
                              <CardDescription className="mt-1">
                                Esta lona/espaço cultural opera por ordem de chegada (sem numeração
                                de poltronas). O estoque controla a lotação máxima com proteção
                                anti-overbooking nas vendas presenciais e online.
                              </CardDescription>
                            </div>
                            <Badge variant="default">
                              {activeVenue.capacity} lugares de lotação
                            </Badge>
                          </div>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                            <div className="space-y-1 max-w-xs flex-1">
                              <Label htmlFor="ga-capacity-input" className="text-xs">
                                Ajustar lotação máxima (vagas)
                              </Label>
                              <Input
                                id="ga-capacity-input"
                                type="number"
                                min={10}
                                max={5000}
                                value={gaCapacityDraft || String(activeVenue.capacity)}
                                onChange={(e) => setGaCapacityDraft(e.target.value)}
                              />
                            </div>
                            <Button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleUpdateGaCapacity(activeVenue.id, activeVenue.capacity)
                              }
                            >
                              Salvar nova lotação
                            </Button>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Ao atualizar a lotação, todos os espetáculos futuros vinculados a este
                            espaço são sincronizados automaticamente.
                          </p>
                        </CardContent>
                      </Card>
                    ) : (
                    <Card>
                      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <CardTitle className="text-base">
                            Fileiras e Assentos — {floor.name}
                          </CardTitle>
                          <CardDescription>
                            Adicione fileiras com quantidades personalizadas de assentos. Clique em
                            qualquer assento gerado para marcar Cadeirante, Acompanhante, Visão
                            Parcial ou bloqueio padrão.
                          </CardDescription>
                        </div>
                        <Button
                          size="sm"
                          onClick={openNewRow}
                          disabled={floor.sectors.length === 0}
                        >
                          <Plus className="h-4 w-4" />
                          Adicionar fileira
                        </Button>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {floor.rows.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                            Nenhuma fileira cadastrada neste piso. Clique em{" "}
                            <strong>Adicionar fileira</strong> para montar a planta real.
                          </div>
                        ) : (
                          floor.rows.map((row) => {
                            const leftSeats = row.seats.filter((s) => s.side === "left");
                            const centerSeats = row.seats.filter((s) => s.side === "center");
                            const rightSeats = row.seats.filter((s) => s.side === "right");
                            const obstacle = row.aisle_positions?.find(
                              (a) => a.kind === "obstacle"
                            );

                            return (
                              <div
                                key={row.id}
                                className="rounded-lg border border-border bg-background/60 p-3.5 space-y-3"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Badge variant="default">Fileira {row.label}</Badge>
                                    <span className="text-xs text-muted-foreground">
                                      Ordem #{row.display_order} · {row.seats.length} assento(s)
                                    </span>
                                    {row.visual_offset_y > 0 && (
                                      <Badge variant="outline">
                                        Corredor acima ({row.visual_offset_y}px)
                                      </Badge>
                                    )}
                                    {row.row_notice && (
                                      <Badge variant="warning">{row.row_notice}</Badge>
                                    )}
                                    {obstacle?.label && (
                                      <Badge variant="secondary">
                                        Obstáculo: {obstacle.label}
                                      </Badge>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap gap-1.5">
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => openGenerateSeats(row)}
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                      Gerar assentos
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => openEditRow(row)}
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                      Editar
                                    </Button>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      className="text-destructive"
                                      onClick={() => handleDeleteRow(row.id)}
                                      title="Remover fileira"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </div>
                                </div>

                                {row.seats.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                    {leftSeats.map((seat) => (
                                      <ConfigSeatChip
                                        key={seat.id}
                                        seat={seat}
                                        onClick={() => openSeatEditor(seat)}
                                      />
                                    ))}
                                    {row.has_central_aisle &&
                                      (leftSeats.length > 0 || rightSeats.length > 0) && (
                                        <span className="mx-2 rounded bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground">
                                          {obstacle?.label
                                            ? obstacle.label
                                            : `Corredor (${row.label})`}
                                        </span>
                                      )}
                                    {centerSeats.map((seat) => (
                                      <ConfigSeatChip
                                        key={seat.id}
                                        seat={seat}
                                        onClick={() => openSeatEditor(seat)}
                                      />
                                    ))}
                                    {rightSeats.map((seat) => (
                                      <ConfigSeatChip
                                        key={seat.id}
                                        seat={seat}
                                        onClick={() => openSeatEditor(seat)}
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </CardContent>
                    </Card>
                    )}
                  </TabsContent>
                ))}
              </Tabs>
            )}
          </CardContent>
        ) : (
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Nenhum teatro cadastrado. Clique em{" "}
            <strong>Criar estrutura Teatro Bangu Shopping</strong> ou <strong>Novo Teatro</strong>{" "}
            para começar.
          </CardContent>
        )}
      </Card>

      {/* Dialog: Teatro */}
      <Dialog open={venueDialogOpen} onOpenChange={setVenueDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingVenue ? "Editar Teatro" : "Novo Teatro"}</DialogTitle>
            <DialogDescription>Informe os dados do local do espetáculo.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Nome do teatro *</Label>
              <Input
                value={venueForm.name}
                onChange={(e) => setVenueForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Ex.: Teatro Bangu Shopping"
              />
            </div>
            <div className="space-y-1">
              <Label>Endereço</Label>
              <Input
                value={venueForm.address}
                onChange={(e) => setVenueForm((f) => ({ ...f, address: e.target.value }))}
                placeholder="Rua Fonseca, 240 — Bangu Shopping"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Cidade</Label>
                <Input
                  value={venueForm.city}
                  onChange={(e) => setVenueForm((f) => ({ ...f, city: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>UF</Label>
                <Input
                  value={venueForm.state}
                  onChange={(e) => setVenueForm((f) => ({ ...f, state: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Descrição</Label>
              <Input
                value={venueForm.description}
                onChange={(e) => setVenueForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVenueDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submitVenue} disabled={busy}>
              Salvar teatro
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Piso */}
      <Dialog open={floorDialogOpen} onOpenChange={setFloorDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingFloorId ? "Editar Piso" : "Novo Piso"}</DialogTitle>
            <DialogDescription>
              Configure o nome, a posição das letras das fileiras e as referências visuais do piso.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1">
                <Label>Nome do piso *</Label>
                <Input
                  value={floorForm.name}
                  onChange={(e) => setFloorForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="1º Piso — Plateia"
                />
              </div>
              <div className="space-y-1">
                <Label>Nº Piso *</Label>
                <Input
                  type="number"
                  min={1}
                  value={floorForm.floor_number}
                  onChange={(e) =>
                    setFloorForm((f) => ({ ...f, floor_number: Number(e.target.value) }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Descrição</Label>
              <Input
                value={floorForm.description}
                onChange={(e) => setFloorForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Posição das letras</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={floorForm.row_label_position}
                  onChange={(e) =>
                    setFloorForm((f) => ({
                      ...f,
                      row_label_position: e.target.value as "center" | "sides",
                    }))
                  }
                >
                  <option value="center">Corredor central (1º Piso Plateia)</option>
                  <option value="sides">Laterais esquerda/direita (2º Piso Balcão)</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Ordem de exibição</Label>
                <Input
                  type="number"
                  min={0}
                  value={floorForm.display_order}
                  onChange={(e) =>
                    setFloorForm((f) => ({ ...f, display_order: Number(e.target.value) }))
                  }
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Rótulo superior (Palco / Guarda-Corpo)</Label>
                <Input
                  value={floorForm.top_barrier_label}
                  onChange={(e) =>
                    setFloorForm((f) => ({ ...f, top_barrier_label: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Rótulo de acesso inferior</Label>
                <Input
                  value={floorForm.bottom_access_label}
                  onChange={(e) =>
                    setFloorForm((f) => ({ ...f, bottom_access_label: e.target.value }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Saída lateral (opcional)</Label>
              <Input
                value={floorForm.side_exit_label}
                onChange={(e) => setFloorForm((f) => ({ ...f, side_exit_label: e.target.value }))}
                placeholder="Ex.: Saída de Emergência"
              />
            </div>
            <div className="space-y-1">
              <Label>Aviso de visão parcial (opcional)</Label>
              <Input
                value={floorForm.partial_view_notice}
                onChange={(e) =>
                  setFloorForm((f) => ({ ...f, partial_view_notice: e.target.value }))
                }
                placeholder="Ex.: Assentos das fileiras A e B possuem visão parcial"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFloorDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submitFloor} disabled={busy}>
              Salvar piso
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Setor */}
      <Dialog open={sectorDialogOpen} onOpenChange={setSectorDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingSectorId ? "Editar Setor" : "Novo Setor"}</DialogTitle>
            <DialogDescription>
              Defina setores principais (Plateia/Balcão) ou alas laterais (Camarotes).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1">
                <Label>Nome *</Label>
                <Input
                  value={sectorForm.name}
                  onChange={(e) => setSectorForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Plateia"
                />
              </div>
              <div className="space-y-1">
                <Label>Código *</Label>
                <Input
                  value={sectorForm.code}
                  onChange={(e) => setSectorForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="PLAT"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>Posição no mapa</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                  value={sectorForm.placement}
                  onChange={(e) =>
                    setSectorForm((f) => ({
                      ...f,
                      placement: e.target.value as SectorPlacement,
                    }))
                  }
                >
                  <option value="main">Área principal</option>
                  <option value="left_wing">Camarote esquerdo</option>
                  <option value="right_wing">Camarote direito</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Preço padrão (R$)</Label>
                <Input
                  value={sectorForm.priceReais}
                  onChange={(e) => setSectorForm((f) => ({ ...f, priceReais: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Cor</Label>
                <Input
                  type="color"
                  className="h-9 p-1"
                  value={sectorForm.color}
                  onChange={(e) => setSectorForm((f) => ({ ...f, color: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Descrição</Label>
              <Input
                value={sectorForm.description}
                onChange={(e) => setSectorForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSectorDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submitSector} disabled={busy}>
              Salvar setor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Fileira */}
      <Dialog open={rowDialogOpen} onOpenChange={setRowDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingRowId ? "Editar Fileira" : "Nova Fileira"}</DialogTitle>
            <DialogDescription>
              Configure a letra, ordem, deslocamento visual, corredor transversal e eventuais
              obstáculos (ex.: Controle de Som e Luz).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>Letra / Nome *</Label>
                <Input
                  value={rowForm.label}
                  onChange={(e) => setRowForm((f) => ({ ...f, label: e.target.value }))}
                  placeholder="A"
                />
              </div>
              <div className="space-y-1">
                <Label>Ordem *</Label>
                <Input
                  type="number"
                  min={0}
                  value={rowForm.display_order}
                  onChange={(e) =>
                    setRowForm((f) => ({ ...f, display_order: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Setor padrão</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                  value={rowForm.sector_id}
                  onChange={(e) => setRowForm((f) => ({ ...f, sector_id: e.target.value }))}
                >
                  {activeFloor?.sectors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>Alinhamento</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                  value={rowForm.alignment}
                  onChange={(e) =>
                    setRowForm((f) => ({ ...f, alignment: e.target.value as RowAlignment }))
                  }
                >
                  <option value="center">Centralizado</option>
                  <option value="left">Esquerda</option>
                  <option value="right">Direita</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Deslocamento X</Label>
                <Input
                  type="number"
                  min={-20}
                  max={20}
                  value={rowForm.visual_offset_x}
                  onChange={(e) =>
                    setRowForm((f) => ({ ...f, visual_offset_x: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Corredor acima (px)</Label>
                <Input
                  type="number"
                  min={0}
                  max={120}
                  value={rowForm.visual_offset_y}
                  onChange={(e) =>
                    setRowForm((f) => ({ ...f, visual_offset_y: Number(e.target.value) }))
                  }
                />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
              <div>
                <p className="text-sm font-medium">Possui corredor central</p>
                <p className="text-xs text-muted-foreground">
                  Separa assentos do lado esquerdo e do lado direito.
                </p>
              </div>
              <Switch
                checked={rowForm.has_central_aisle}
                onCheckedChange={(v) => setRowForm((f) => ({ ...f, has_central_aisle: v }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Aviso da fileira (opcional)</Label>
              <Input
                value={rowForm.row_notice}
                onChange={(e) => setRowForm((f) => ({ ...f, row_notice: e.target.value }))}
                placeholder="Ex.: Visão parcial"
              />
            </div>
            <div className="space-y-1">
              <Label>Obstáculo central (opcional)</Label>
              <Input
                value={rowForm.obstacle_label}
                onChange={(e) => setRowForm((f) => ({ ...f, obstacle_label: e.target.value }))}
                placeholder="Ex.: Controle de Som e Luz"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRowDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submitRow} disabled={busy}>
              Salvar fileira
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Gerar Assentos em Lote para Fileira */}
      <Dialog open={Boolean(genSeatsRowId)} onOpenChange={(o) => !o && setGenSeatsRowId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gerar Assentos na Fileira</DialogTitle>
            <DialogDescription>
              Defina quantidade, bloco (esquerdo/direito/único), número inicial e incremento
              (ex.: passo +1 para sequencial, +2 para ímpares/pares).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Setor</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                  value={genForm.sector_id}
                  onChange={(e) => setGenForm((f) => ({ ...f, sector_id: e.target.value }))}
                >
                  {activeFloor?.sectors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Bloco / Lado</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                  value={genForm.side}
                  onChange={(e) => setGenForm((f) => ({ ...f, side: e.target.value as SeatSide }))}
                >
                  <option value="left">Lado esquerdo (antes do corredor)</option>
                  <option value="right">Lado direito (após o corredor)</option>
                  <option value="center">Bloco único / sem divisão</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>Quantidade</Label>
                <Input
                  type="number"
                  min={1}
                  max={80}
                  value={genForm.quantity}
                  onChange={(e) => setGenForm((f) => ({ ...f, quantity: Number(e.target.value) }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Nº inicial</Label>
                <Input
                  type="number"
                  min={1}
                  value={genForm.start_number}
                  onChange={(e) =>
                    setGenForm((f) => ({ ...f, start_number: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Passo</Label>
                <Input
                  type="number"
                  value={genForm.step}
                  onChange={(e) => setGenForm((f) => ({ ...f, step: Number(e.target.value) }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Tipo de assento</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                value={genForm.seat_type}
                onChange={(e) =>
                  setGenForm((f) => ({ ...f, seat_type: e.target.value as SeatType }))
                }
              >
                {(Object.keys(SEAT_TYPE_LABELS) as SeatType[]).map((t) => (
                  <option key={t} value={t}>
                    {SEAT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
              <span className="text-sm">Criar já bloqueados por padrão</span>
              <Switch
                checked={genForm.is_blocked_default}
                onCheckedChange={(v) => setGenForm((f) => ({ ...f, is_blocked_default: v }))}
              />
            </div>

            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
              <span className="text-sm">Substituir assentos existentes deste lado</span>
              <Switch
                checked={genForm.replace_existing_side}
                onCheckedChange={(v) => setGenForm((f) => ({ ...f, replace_existing_side: v }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setGenSeatsRowId(null)}>
              Cancelar
            </Button>
            <Button onClick={submitGenerateSeats} disabled={busy}>
              Gerar assentos
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Editar Assento Individual */}
      <Dialog open={Boolean(editingSeat)} onOpenChange={(o) => !o && setEditingSeat(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Assento {editingSeat?.seat_number}</DialogTitle>
            <DialogDescription>
              Personalize numeração, tipo especial (Cadeirante, Acompanhante, Visão Parcial) ou
              bloqueio padrão.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Número</Label>
                <Input
                  value={seatEditForm.seat_number}
                  onChange={(e) =>
                    setSeatEditForm((f) => ({ ...f, seat_number: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Bloco / Lado</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                  value={seatEditForm.side}
                  onChange={(e) =>
                    setSeatEditForm((f) => ({ ...f, side: e.target.value as SeatSide }))
                  }
                >
                  <option value="left">Esquerdo</option>
                  <option value="right">Direito</option>
                  <option value="center">Centro</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Setor</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                  value={seatEditForm.sector_id}
                  onChange={(e) =>
                    setSeatEditForm((f) => ({ ...f, sector_id: e.target.value }))
                  }
                >
                  {activeFloor?.sectors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Tipo</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                  value={seatEditForm.seat_type}
                  onChange={(e) =>
                    setSeatEditForm((f) => ({ ...f, seat_type: e.target.value as SeatType }))
                  }
                >
                  {(Object.keys(SEAT_TYPE_LABELS) as SeatType[]).map((t) => (
                    <option key={t} value={t}>
                      {SEAT_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
              <span className="text-sm">Bloqueado por padrão</span>
              <Switch
                checked={seatEditForm.is_blocked_default}
                onCheckedChange={(v) =>
                  setSeatEditForm((f) => ({ ...f, is_blocked_default: v }))
                }
              />
            </div>
            <div className="space-y-1">
              <Label>Observação</Label>
              <Input
                value={seatEditForm.notes}
                onChange={(e) => setSeatEditForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter className="sm:justify-between">
            <Button variant="destructive" onClick={handleDeactivateSeat} disabled={busy}>
              <Trash2 className="h-4 w-4" />
              Remover assento
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setEditingSeat(null)}>
                Cancelar
              </Button>
              <Button onClick={submitSeatEdit} disabled={busy}>
                Salvar
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ConfigSeatChip({ seat, onClick }: { seat: Seat; onClick: () => void }) {
  const isBlocked = seat.is_blocked_default;
  const typeColor = isBlocked
    ? "border-red-300 bg-red-50 text-red-700"
    : seat.seat_type === "pcd"
      ? "border-sky-400 bg-sky-50 text-sky-800"
      : seat.seat_type === "companion"
        ? "border-indigo-400 bg-indigo-50 text-indigo-800"
        : seat.seat_type === "restricted_view"
          ? "border-amber-400 bg-amber-50 text-amber-800"
          : "border-border bg-card text-foreground hover:border-primary";

  return (
    <button
      type="button"
      onClick={onClick}
      title={`Assento ${seat.seat_number} — ${SEAT_TYPE_LABELS[seat.seat_type]}${isBlocked ? " (Bloqueado)" : ""}`}
      className={`inline-flex h-8 min-w-8 items-center justify-center gap-0.5 rounded-md border px-1.5 text-xs font-medium transition-colors cursor-pointer ${typeColor}`}
    >
      {isBlocked && <Lock className="h-3 w-3" />}
      {!isBlocked && seat.seat_type === "pcd" && <Accessibility className="h-3 w-3" />}
      {!isBlocked && seat.seat_type === "companion" && <UserCheck className="h-3 w-3" />}
      {!isBlocked && seat.seat_type === "restricted_view" && <EyeOff className="h-3 w-3" />}
      <span>{seat.seat_number}</span>
    </button>
  );
}
