"use client";

import { useState } from "react";
import { CheckCircle2, Send } from "lucide-react";
import { toast } from "sonner";
import { submitPublicLeadAction } from "@/actions/website.actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function PublicLeadForm({
  source,
  title,
  description,
  submitLabel,
  modalities,
}: {
  source: "trial_class" | "pre_enrollment" | "contact_form";
  title: string;
  description: string;
  submitLabel: string;
  modalities: Array<{ id: string; name: string }>;
}) {
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [studentName, setStudentName] = useState("");
  const [studentAge, setStudentAge] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [modalityId, setModalityId] = useState("");
  const [preferredSchedule, setPreferredSchedule] = useState("");
  const [notes, setNotes] = useState("");

  const numericAge = studentAge.trim() ? Number(studentAge) : null;
  const requiresGuardian = numericAge !== null && Number.isFinite(numericAge) && numericAge < 18;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const selectedMod = modalities.find((m) => m.id === modalityId);
    const res = await submitPublicLeadAction({
      source,
      student_name: studentName,
      student_age: numericAge,
      guardian_name: guardianName.trim() || null,
      phone: phone.trim() || null,
      whatsapp,
      email: email.trim() || null,
      modality_id: modalityId || null,
      modality_interest_text: selectedMod?.name ?? null,
      preferred_schedule: preferredSchedule.trim() || null,
      notes: notes.trim() || null,
    });
    setBusy(false);

    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    setSubmitted(true);
    toast.success("Solicitação enviada! Nossa secretaria entrará em contato em breve.");
  }

  if (submitted) {
    return (
      <Card className="border-emerald-200 bg-emerald-50/70">
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-600" />
          <h3 className="font-serif text-xl font-semibold text-emerald-950">
            Solicitação recebida com sucesso!
          </h3>
          <p className="max-w-md text-sm text-emerald-900">
            Obrigado pelo interesse! Nossa equipe pedagógica já recebeu seus dados e entrará em
            contato pelo WhatsApp ou e-mail informado.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSubmitted(false);
              setStudentName("");
              setStudentAge("");
              setGuardianName("");
              setPhone("");
              setWhatsapp("");
              setEmail("");
              setModalityId("");
              setPreferredSchedule("");
              setNotes("");
            }}
          >
            Enviar outra solicitação
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="bg-white shadow-sm">
      <CardHeader>
        <CardTitle className="font-serif text-xl">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lead-name">
                {source === "contact_form" ? "Seu nome completo *" : "Nome do(a) aluno(a) *"}
              </Label>
              <Input
                id="lead-name"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                required
              />
            </div>

            {source !== "contact_form" && (
              <div className="space-y-1.5">
                <Label htmlFor="lead-age">Idade</Label>
                <Input
                  id="lead-age"
                  type="number"
                  min={2}
                  max={99}
                  value={studentAge}
                  onChange={(e) => setStudentAge(e.target.value)}
                  placeholder="Ex.: 7"
                />
              </div>
            )}

            {source !== "contact_form" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="lead-guardian">
                  Nome do responsável {requiresGuardian ? "*" : "(quando menor de idade)"}
                </Label>
                <Input
                  id="lead-guardian"
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  required={requiresGuardian}
                  placeholder="Nome completo do pai, mãe ou responsável legal"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="lead-whatsapp">WhatsApp *</Label>
              <Input
                id="lead-whatsapp"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="(21) 99999-9999"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="lead-phone">Telefone alternativo</Label>
              <Input
                id="lead-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(21) 3333-4444"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="lead-email">E-mail</Label>
              <Input
                id="lead-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@exemplo.com"
              />
            </div>

            {source !== "contact_form" && (
              <div className="space-y-1.5">
                <Label htmlFor="lead-mod">Modalidade de interesse</Label>
                <select
                  id="lead-mod"
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={modalityId}
                  onChange={(e) => setModalityId(e.target.value)}
                >
                  <option value="">Selecione uma modalidade...</option>
                  {modalities.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {source !== "contact_form" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="lead-sched">Horário desejado</Label>
                <Input
                  id="lead-sched"
                  value={preferredSchedule}
                  onChange={(e) => setPreferredSchedule(e.target.value)}
                  placeholder="Ex.: Terça e Quinta à tarde (17h) ou Sábado pela manhã"
                />
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lead-notes">
              {source === "contact_form" ? "Sua mensagem *" : "Observações (opcional)"}
            </Label>
            <Textarea
              id="lead-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              required={source === "contact_form"}
              placeholder={
                source === "contact_form"
                  ? "Como podemos ajudar?"
                  : "Experiência prévia com dança, dúvidas ou preferências..."
              }
            />
          </div>

          <Button type="submit" disabled={busy} className="w-full sm:w-auto">
            <Send className="h-4 w-4" />
            {busy ? "Enviando..." : submitLabel}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
