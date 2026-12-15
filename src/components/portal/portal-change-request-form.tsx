"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock, Loader2, Send, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { submitGuardianChangeRequestAction } from "@/actions/portal.actions";
import { formatDateTimeBR } from "@/lib/formatters";
import type { PortalChangeRequestItem } from "@/lib/queries/portal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const FIELD_LABELS: Record<string, string> = {
  full_name: "Nome completo",
  birth_date: "Data de nascimento",
  cpf: "CPF",
  phone: "Telefone",
  whatsapp: "WhatsApp",
  email: "E-mail",
  address: "Endereço",
};

const STATUS_META: Record<
  PortalChangeRequestItem["status"],
  { label: string; variant: "warning" | "success" | "destructive" }
> = {
  pending: { label: "Aguardando secretaria", variant: "warning" },
  approved: { label: "Aprovada", variant: "success" },
  rejected: { label: "Recusada", variant: "destructive" },
};

export function PortalChangeRequestForm({
  targetType,
  studentId,
  targetLabel,
  existingRequests,
}: {
  targetType: "guardian" | "student";
  studentId?: string | null;
  targetLabel: string;
  existingRequests: PortalChangeRequestItem[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [fullName, setFullName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [cpf, setCpf] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [reason, setReason] = useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await submitGuardianChangeRequestAction({
        target_type: targetType,
        student_id: targetType === "student" ? studentId : null,
        full_name: fullName,
        birth_date: birthDate,
        cpf: targetType === "guardian" ? cpf : "",
        phone,
        email,
        address,
        reason,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      toast.success("Solicitação enviada para aprovação da secretaria!");
      setFullName("");
      setBirthDate("");
      setCpf("");
      setPhone("");
      setEmail("");
      setAddress("");
      setReason("");
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldAlert className="h-4 w-4 text-blue-700" />
          Solicitar Alteração Cadastral — {targetLabel}
        </CardTitle>
        <CardDescription>
          Alterações sensíveis (nome, data de nascimento, CPF ou dados do aluno) são revisadas pela
          secretaria da escola para proteger a segurança cadastral e a LGPD. Preencha apenas os
          campos que deseja corrigir.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Novo nome completo (opcional)</Label>
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Deixe vazio para manter atual"
              />
            </div>

            {targetType === "student" ? (
              <div className="space-y-1.5">
                <Label>Nova data de nascimento (opcional)</Label>
                <Input
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>Novo CPF (opcional)</Label>
                <Input
                  value={cpf}
                  onChange={(e) => setCpf(e.target.value)}
                  placeholder="000.000.000-00"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Novo telefone (opcional)</Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(21) 99999-9999"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Novo e-mail (opcional)</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@exemplo.com"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Novo endereço (opcional)</Label>
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Rua, número, complemento, bairro e cidade"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Motivo da solicitação *</Label>
            <Textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex.: Correção na grafia do nome / mudança de endereço."
              required
            />
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Enviar para aprovação da secretaria
            </Button>
          </div>
        </form>

        {existingRequests.length > 0 && (
          <div className="space-y-2 border-t pt-4">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <Clock className="h-3.5 w-3.5" /> Histórico de Solicitações ({existingRequests.length})
            </h4>
            <div className="space-y-2">
              {existingRequests.map((req) => {
                const st = STATUS_META[req.status];
                return (
                  <div key={req.id} className="rounded-lg border bg-muted/20 p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {Object.entries(req.requested_fields)
                          .map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${v}`)
                          .join(" · ")}
                      </span>
                      <Badge variant={st.variant}>{st.label}</Badge>
                    </div>
                    {req.reason && <p className="text-muted-foreground">Motivo: {req.reason}</p>}
                    {req.review_notes && (
                      <p className="text-blue-800">Retorno da secretaria: {req.review_notes}</p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      Enviada em {formatDateTimeBR(req.created_at)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
