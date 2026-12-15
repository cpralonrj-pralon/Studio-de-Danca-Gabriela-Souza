"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Save, Shield } from "lucide-react";
import { toast } from "sonner";
import { updatePortalProfileAction } from "@/actions/portal.actions";
import type { PortalGuardianProfile } from "@/lib/queries/portal";
import type { CommunicationPreference } from "@/types/communications";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PortalProfileCard({
  guardian,
  preferences,
}: {
  guardian: PortalGuardianProfile;
  preferences: CommunicationPreference | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(guardian.phone ?? "");
  const [whatsapp, setWhatsapp] = useState(guardian.whatsapp ?? "");
  const [email, setEmail] = useState(guardian.email ?? "");
  const [address, setAddress] = useState(guardian.address ?? "");

  const [allowEmailBilling, setAllowEmailBilling] = useState(
    preferences?.allow_email_billing ?? true
  );
  const [allowWaBilling, setAllowWaBilling] = useState(preferences?.allow_whatsapp_billing ?? true);
  const [allowEmailAnn, setAllowEmailAnn] = useState(
    preferences?.allow_email_announcements ?? true
  );
  const [allowWaAnn, setAllowWaAnn] = useState(
    preferences?.allow_whatsapp_announcements ?? true
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await updatePortalProfileAction({
      phone,
      whatsapp,
      email,
      address,
      allow_email_billing: allowEmailBilling,
      allow_whatsapp_billing: allowWaBilling,
      allow_email_announcements: allowEmailAnn,
      allow_whatsapp_announcements: allowWaAnn,
    });
    setBusy(false);

    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Dados de contato e preferências de comunicação atualizados.");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Shield className="h-4 w-4 text-primary" />
          Meus Dados de Contato e Preferências (LGPD)
        </CardTitle>
        <CardDescription>
          Você pode atualizar telefone, WhatsApp, e-mail, endereço e escolher quais notificações
          deseja receber. Nome e CPF são alterados apenas pela secretaria.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Nome completo</Label>
              <Input value={guardian.full_name} disabled />
            </div>
            <div className="space-y-1.5">
              <Label>CPF</Label>
              <Input value={guardian.cpf ?? "Não informado"} disabled />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="portal-phone">Telefone</Label>
              <Input
                id="portal-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(21) 99999-9999"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="portal-whatsapp">WhatsApp</Label>
              <Input
                id="portal-whatsapp"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="(21) 99999-9999"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="portal-email">E-mail de contato</Label>
              <Input
                id="portal-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="portal-address">Endereço</Label>
              <Input
                id="portal-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
          </div>

          <div className="rounded-md border bg-muted/20 p-3 space-y-2">
            <p className="text-xs font-semibold">Preferências de Comunicação</p>
            <div className="grid gap-2 sm:grid-cols-2 text-xs">
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={allowEmailBilling}
                  onCheckedChange={(v) => setAllowEmailBilling(Boolean(v))}
                />
                Lembretes de cobrança por E-mail
              </label>
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={allowWaBilling}
                  onCheckedChange={(v) => setAllowWaBilling(Boolean(v))}
                />
                Lembretes de cobrança via WhatsApp
              </label>
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={allowEmailAnn}
                  onCheckedChange={(v) => setAllowEmailAnn(Boolean(v))}
                />
                Comunicados da escola por E-mail
              </label>
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={allowWaAnn}
                  onCheckedChange={(v) => setAllowWaAnn(Boolean(v))}
                />
                Comunicados da escola via WhatsApp
              </label>
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={busy}>
              <Save className="h-4 w-4" />
              Salvar Alterações
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
