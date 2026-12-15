import { PortalChangeRequestForm } from "@/components/portal/portal-change-request-form";
import { PortalProfileCard } from "@/components/portal/portal-profile-card";
import { requirePermission } from "@/lib/auth/session";
import { getPortalDataBundle } from "@/lib/queries/portal";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PortalPerfilPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  const guardianRequests = bundle.changeRequests.filter((r) => r.target_type === "guardian");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0b2454]">Meu Perfil</h1>
        <p className="text-sm text-muted-foreground">
          Atualize seus canais de contato e preferências de comunicação LGPD ou solicite à
          secretaria alterações em dados cadastrais sensíveis.
        </p>
      </div>

      {!bundle.guardian ? (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardContent className="p-4 text-sm text-amber-950">
            Sua conta ainda não está vinculada a um cadastro de responsável na secretaria.
          </CardContent>
        </Card>
      ) : (
        <>
          <PortalProfileCard guardian={bundle.guardian} preferences={bundle.preferences} />
          <PortalChangeRequestForm
            targetType="guardian"
            targetLabel={bundle.guardian.full_name}
            existingRequests={guardianRequests}
          />
        </>
      )}
    </div>
  );
}
