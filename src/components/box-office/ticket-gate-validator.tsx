"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  QrCode,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  validateTicketAtGateAction,
  type GateValidationResponse,
} from "@/actions/digital-tickets.actions";
import { formatDateBR, formatDateTimeBR, formatTimeBR } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface GateEventOption {
  id: string;
  name: string;
  event_date: string | null;
  event_time: string | null;
  status: string;
}

export interface GateValidationLogRow {
  id: string;
  event_id: string | null;
  ticket_code_input: string;
  result: string;
  is_admin_override: boolean;
  override_reason: string | null;
  notes: string | null;
  created_at: string;
}

interface TicketGateValidatorProps {
  events: GateEventOption[];
  initialLogs: GateValidationLogRow[];
  stats: {
    totalActiveTickets: number;
    checkedInTickets: number;
    pendingTickets: number;
  };
  isAdmin: boolean;
  migrationReady: boolean;
}

const RESULT_LABELS: Record<string, { label: string; badgeClass: string }> = {
  valid: { label: "Liberado", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  admin_override: {
    label: "Exceção Admin",
    badgeClass: "bg-blue-100 text-blue-800 border-blue-200",
  },
  already_used: { label: "Já utilizado", badgeClass: "bg-amber-100 text-amber-800 border-amber-200" },
  cancelled: { label: "Cancelado", badgeClass: "bg-red-100 text-red-800 border-red-200" },
  invalid_signature: {
    label: "Assinatura inválida",
    badgeClass: "bg-red-100 text-red-800 border-red-200",
  },
  wrong_event: { label: "Outro espetáculo", badgeClass: "bg-red-100 text-red-800 border-red-200" },
  not_found: { label: "Não encontrado", badgeClass: "bg-slate-100 text-slate-700 border-slate-200" },
  invalid_format: {
    label: "Formato inválido",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

export function TicketGateValidator({
  events,
  initialLogs,
  stats,
  isAdmin,
  migrationReady,
}: TicketGateValidatorProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedEventId, setSelectedEventId] = useState<string>(events[0]?.id ?? "");
  const [rawCode, setRawCode] = useState("");
  const [lastScannedCode, setLastScannedCode] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [result, setResult] = useState<GateValidationResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function runValidation(codeToValidate: string, adminOverride = false, reason?: string) {
    const trimmed = codeToValidate.trim();
    if (!trimmed) {
      setErrorMsg("Escaneie o QR Code ou digite o código do ingresso.");
      return;
    }

    setErrorMsg(null);
    startTransition(async () => {
      const res = await validateTicketAtGateAction({
        raw_code: trimmed,
        event_id: selectedEventId || null,
        admin_override: adminOverride,
        override_reason: reason?.trim() || null,
      });

      if (!res.ok) {
        setResult(null);
        setErrorMsg(res.error);
        return;
      }

      setResult(res.data);
      setLastScannedCode(trimmed);
      if (res.data.valid) {
        setRawCode("");
        setOverrideReason("");
      }
      router.refresh();
      setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    runValidation(rawCode, false);
  }

  function handleAdminOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideReason.trim() || overrideReason.trim().length < 5) {
      setErrorMsg("Informe uma justificativa clara (mínimo 5 caracteres) para auditoria.");
      return;
    }
    runValidation(lastScannedCode || rawCode, true, overrideReason);
  }

  const attendancePct =
    stats.totalActiveTickets > 0
      ? Math.round((stats.checkedInTickets / stats.totalActiveTickets) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {!migrationReady && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Migration 0019 pendente no banco de dados</p>
            <p className="mt-0.5 text-amber-800">
              Aplique{" "}
              <code className="rounded bg-amber-100 px-1.5 py-0.5 text-xs">
                supabase/migrations/0019_digital_tickets_and_validation.sql
              </code>{" "}
              no Supabase SQL Editor para ativar o check-in transacional com auditoria de portaria.
            </p>
          </div>
        </div>
      )}

      {/* KPIs de Portaria */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-blue-100 bg-white">
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Ingressos Ativos Emitidos
            </p>
            <p className="mt-1 text-2xl font-bold text-[#0b2454]">{stats.totalActiveTickets}</p>
            <p className="mt-0.5 text-xs text-slate-500">Vendas confirmadas (online + presencial)</p>
          </CardContent>
        </Card>
        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-emerald-700">
              Check-ins Validados
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <p className="text-2xl font-bold text-emerald-800">{stats.checkedInTickets}</p>
              <span className="text-xs font-semibold text-emerald-700">({attendancePct}%)</span>
            </div>
            <p className="mt-0.5 text-xs text-emerald-700/80">Entradas liberadas na portaria</p>
          </CardContent>
        </Card>
        <Card className="border-blue-100 bg-blue-50/40">
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-blue-800">
              Aguardando Entrada
            </p>
            <p className="mt-1 text-2xl font-bold text-[#1d4ed8]">{stats.pendingTickets}</p>
            <p className="mt-0.5 text-xs text-slate-600">Ingressos ainda não utilizados</p>
          </CardContent>
        </Card>
      </div>

      {/* Leitor de QR Code / Código Manual */}
      <Card className="border-blue-200 shadow-sm">
        <CardHeader className="border-b border-blue-100 bg-gradient-to-r from-[#0b2454] to-[#1d4ed8] text-white rounded-t-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg text-white">
                <ScanLine className="h-5 w-5" />
                Leitor de Portaria — Validação de Ingresso
              </CardTitle>
              <CardDescription className="mt-1 text-blue-100">
                Compatível com leitor óptico USB/Bluetooth de QR Code ou digitação do código de validação.
                Verificação criptográfica HMAC-SHA256 + trava transacional contra reuso simultâneo.
              </CardDescription>
            </div>
            <Badge className="bg-white/15 text-white border-white/25 hover:bg-white/20">
              <ShieldCheck className="mr-1 h-3.5 w-3.5" />
              Zero PII no QR
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-5 p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="gate-event-filter" className="text-slate-700">
                  Restringir ao espetáculo
                </Label>
                <select
                  id="gate-event-filter"
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  className="flex h-11 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#1d4ed8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                >
                  <option value="">Todos os espetáculos da escola</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                      {ev.event_date ? ` — ${formatDateBR(ev.event_date)}` : ""}
                      {ev.event_time ? ` ${formatTimeBR(ev.event_time)}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="gate-code-input" className="text-slate-700">
                  QR Code assinado (BT1.…) ou código de validação
                </Label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <QrCode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      ref={inputRef}
                      id="gate-code-input"
                      autoFocus
                      autoComplete="off"
                      value={rawCode}
                      onChange={(e) => setRawCode(e.target.value)}
                      placeholder="Aponte o leitor ou cole BT1.<codigo>.<assinatura>"
                      className="h-11 pl-9 font-mono text-sm"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={isPending}
                    className="h-11 bg-[#1d4ed8] px-6 text-white hover:bg-[#0b2454]"
                  >
                    {isPending ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Validando…
                      </>
                    ) : (
                      "Validar Entrada"
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </form>

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <XCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Banner de Resultado de Alto Contraste */}
          {result && (
            <div
              role="status"
              className={
                result.valid
                  ? "rounded-xl border-2 border-emerald-400 bg-emerald-50 p-5 text-emerald-950"
                  : result.result === "already_used"
                    ? "rounded-xl border-2 border-amber-400 bg-amber-50 p-5 text-amber-950"
                    : "rounded-xl border-2 border-red-400 bg-red-50 p-5 text-red-950"
              }
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  {result.valid ? (
                    <CheckCircle2 className="mt-0.5 h-8 w-8 shrink-0 text-emerald-600" />
                  ) : result.result === "already_used" ? (
                    <AlertTriangle className="mt-0.5 h-8 w-8 shrink-0 text-amber-600" />
                  ) : (
                    <XCircle className="mt-0.5 h-8 w-8 shrink-0 text-red-600" />
                  )}
                  <div>
                    <h3 className="text-lg font-bold tracking-tight">
                      {result.valid
                        ? result.result === "admin_override"
                          ? "ENTRADA LIBERADA (EXCEÇÃO ADMINISTRATIVA AUDITADA)"
                          : "ENTRADA LIBERADA"
                        : result.result === "already_used"
                          ? "INGRESSO JÁ UTILIZADO"
                          : "ENTRADA RECUSADA"}
                    </h3>
                    <p className="mt-0.5 text-sm opacity-90">{result.message}</p>
                  </div>
                </div>
                {result.order_number && (
                  <Badge variant="outline" className="bg-white/80 font-mono text-xs">
                    Pedido {result.order_number}
                  </Badge>
                )}
              </div>

              {(result.event_name || result.seat_number) && (
                <div className="mt-4 grid gap-3 rounded-lg bg-white/80 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <span className="block text-xs uppercase text-slate-500">Espetáculo</span>
                    <strong className="text-slate-900">{result.event_name ?? "—"}</strong>
                  </div>
                  <div>
                    <span className="block text-xs uppercase text-slate-500">Assento</span>
                    <strong className="text-[#0b2454]">
                      {result.floor_name ?? "Piso"} · {result.sector_name ?? "Setor"} · Fil.{" "}
                      {result.row_label ?? "—"} Ass. {result.seat_number ?? "—"}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-xs uppercase text-slate-500">Portador</span>
                    <strong className="text-slate-900">
                      {result.holder_name || "Não especificado"}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-xs uppercase text-slate-500">Check-in</span>
                    <strong className="text-slate-900">
                      {result.checked_in_at ? formatDateTimeBR(result.checked_in_at) : "Agora"}
                    </strong>
                  </div>
                </div>
              )}

              {/* Procedimento Administrativo Auditado para reentrada excepcional (somente Admin) */}
              {result.result === "already_used" && (
                <div className="mt-4 rounded-lg border border-amber-300 bg-white p-4">
                  {isAdmin ? (
                    <form onSubmit={handleAdminOverride} className="space-y-3">
                      <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                        <ShieldAlert className="h-4 w-4 text-amber-600" />
                        Exceção Administrativa Auditada (Reentrada)
                      </div>
                      <p className="text-xs text-slate-600">
                        Um ingresso já validado só pode ser liberado novamente por um Administrador,
                        com justificativa registrada permanentemente na trilha de auditoria.
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="Ex.: Responsável saiu momentaneamente para buscar documento"
                          className="flex-1 text-sm"
                        />
                        <Button
                          type="submit"
                          disabled={isPending}
                          variant="outline"
                          className="border-amber-500 text-amber-900 hover:bg-amber-100"
                        >
                          Autorizar Reentrada Auditada
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <p className="text-xs font-medium text-amber-900">
                      Reentrada bloqueada pela política anti-duplicidade. Caso seja uma exceção
                      legítima, solicite a um perfil <strong>Administrador</strong> a liberação
                      auditada.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Histórico Auditável de Validações */}
      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="text-base text-[#0b2454]">
            Histórico Recente de Validações na Portaria
          </CardTitle>
          <CardDescription>
            Registro imutável das últimas leituras de QR Code, recusas e exceções administrativas.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {initialLogs.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              Nenhuma validação registrada ainda. Assim que os ingressos forem lidos na portaria, o
              histórico aparecerá aqui.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2 pr-4">Horário</th>
                    <th className="py-2 pr-4">Resultado</th>
                    <th className="py-2 pr-4">Código Lido</th>
                    <th className="py-2">Observação / Justificativa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {initialLogs.map((log) => {
                    const meta = RESULT_LABELS[log.result] ?? {
                      label: log.result,
                      badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
                    };
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap py-2.5 pr-4 text-xs text-slate-600">
                          {formatDateTimeBR(log.created_at)}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-4">
                          <Badge variant="outline" className={meta.badgeClass}>
                            {meta.label}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-slate-700">
                          {log.ticket_code_input.length > 38
                            ? `${log.ticket_code_input.slice(0, 38)}…`
                            : log.ticket_code_input}
                        </td>
                        <td className="py-2.5 text-xs text-slate-600">
                          {log.override_reason ? (
                            <span className="font-medium text-blue-900">
                              Exceção: {log.override_reason}
                            </span>
                          ) : (
                            log.notes || "—"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
