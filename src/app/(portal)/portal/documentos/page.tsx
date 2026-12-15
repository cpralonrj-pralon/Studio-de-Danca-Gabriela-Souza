import { PortalDocumentsClient } from "@/components/portal/portal-documents-client";
import { requirePermission } from "@/lib/auth/session";
import { getPortalDataBundle } from "@/lib/queries/portal";

export const dynamic = "force-dynamic";

export default async function PortalDocumentosPage() {
  const ctx = await requirePermission("portal:view");
  const bundle = await getPortalDataBundle(ctx.user.id, ctx.school.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-tight">Documentos Privados</h1>
        <p className="text-sm text-muted-foreground">
          Documentos vinculados aos seus alunos protegidos por LGPD e acessados via link seguro
          temporário (60 segundos).
        </p>
      </div>

      <PortalDocumentsClient documents={bundle.documents} />
    </div>
  );
}
