"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ClipboardCheck, Loader2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { reviewGuardianChangeRequestAction } from "@/actions/portal.actions";
import { formatDateTimeBR } from "@/lib/formatters";
import type { AdminGuardianChangeRequestRow } from "@/lib/queries/portal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const FIELD_LABELS: Record<string, string> = {
  full_name: "Nome completo",
  birth_date: "Data de nascimento",
  cpf: "CPF",
  phone: "Telefone",
  whatsapp: "WhatsApp",
  email: "E-mail",
  address: "Endereço",
};

export function GuardianChangeRequestsPanel({
  requests,
  canManage,
  schemaMissing,
}: {
  requests: AdminGuardianChangeRequestRow[];
  canManage: boolean;
  schemaMissing: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [notesById, setNotesById] = useState<Record<string, string>>({});

  if (schemaMissing) {
    return (
      <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
        Para habilitar a fila de aprovação de alterações cadastrais enviadas pelo Portal do
        Responsável, aplique a migration <code>supabase/migrations/0014_portal_guardian_enhancements.sql</code>{" "}
        no Supabase SQL Editor.
      </div>
    );
  }

  const pendingCount = requests.filter((r) => r.status === "pending").length;
  if (requests.length === 0) {
    return null;
  }

  function handleDecision(requestId: string, decision: "approved" | "rejected") {
    startTransition(async () => {
      const res = await reviewGuardianChangeRequestAction({
        request_id: requestId,
        decision,
        review_notes: notesById[requestId] ?? "",
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      toast.success(
        decision === "approved"
          ? "Alteração aprovada e aplicada automaticamente no cadastro!"
          : "Solicitação recusada e registrada na auditoria."
      );
      router.refresh();
    });
  }

  return (
    <Card className={pendingCount > 0 ? "border-blue-300 bg-blue-50/30" : undefined}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ClipboardCheck className="h-4 w-4 text-blue-700" />
              Solicitações de Alteração do Portal do Responsável
            </CardTitle>
            <CardDescription>
              Revise e aprove alterações sensíveis solicitadas pelas famílias antes de aplicá-las.
            </CardDescription>
          </div>
          {pendingCount > 0 && <Badge variant="warning">{pendingCount} pendente(s)</Badge>}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {requests.map((req) => (
          <div key={req.id} className="rounded-lg border bg-white p-3.5 text-xs space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">
                  {req.guardian_name}{" "}
                  <span className="font-normal text-muted-foreground">
                    → {req.target_type === "student" ? `Aluno: ${req.student_name ?? "—"}` : "Próprio cadastro"}
                  </span>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Enviada em {formatDateTimeBR(req.created_at)}
                </p>
              </div>
              <Badge
                variant={
                  req.status === "approved"
                    ? "success"
                    : req.status === "rejected"
                      ? "destructive"
                      : "warning"
                }
              >
                {req.status === "approved"
                  ? "Aprovada"
                  : req.status === "rejected"
                    ? "Recusada"
                    : "Pendente"}
              </Badge>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {Object.entries(req.requested_fields).map(([field, val]) => (
                <Badge key={field} variant="outline" className="font-normal">
                  <strong>{FIELD_LABELS[field] ?? field}:</strong>&nbsp;{val}
                </Badge>
              ))}
            </div>

            {req.reason && <p className="text-muted-foreground">Motivo: {req.reason}</p>}
            {req.review_notes && <p className="text-blue-800">Observação: {req.review_notes}</p>}

            {req.status === "pending" && canManage && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t">
                <Input
                  value={notesById[req.id] ?? ""}
                  onChange={(e) => setNotesById((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  placeholder="Observação opcional da secretaria..."
                  className="h-8 max-w-sm text-xs"
                />
                <Button
                  size="sm"
                  disabled={isPending}
                  onClick={() => handleDecision(req.id, "approved")}
                >
                  {isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Aprovar e Aplicar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => handleDecision(req.id, "rejected")}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Recusar
                </Button>
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
