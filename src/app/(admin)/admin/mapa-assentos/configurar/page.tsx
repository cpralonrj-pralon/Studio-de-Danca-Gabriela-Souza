import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getVenuesWithStructure } from "@/lib/queries/venue-and-events";
import { PageHeader } from "@/components/layout/page-header";
import { VenueConfigurator } from "@/components/venue/venue-configurator";
import { Button } from "@/components/ui/button";

export default async function VenueConfigPage() {
  const ctx = await requirePermission("venue:manage");
  const venues = await getVenuesWithStructure(ctx.school.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Configuração do Teatro e Planta"
        description="Cadastre pisos, setores, fileiras, numeração dos assentos, corredores e assentos especiais."
        actions={
          <Button variant="outline" asChild>
            <Link href="/admin/mapa-assentos">
              <ArrowLeft className="h-4 w-4" />
              Voltar ao Mapa
            </Link>
          </Button>
        }
      />

      <VenueConfigurator venues={venues} />
    </div>
  );
}
