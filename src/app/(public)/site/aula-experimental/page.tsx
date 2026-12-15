import { PublicLeadForm } from "@/components/website/public-lead-form";
import { getPublicWebsiteData } from "@/lib/queries/website";

export const dynamic = "force-dynamic";

export default async function SiteAulaExperimentalPage() {
  const data = await getPublicWebsiteData();
  if (!data) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-12">
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">
          Venha Conhecer
        </p>
        <h1 className="font-serif text-3xl font-bold text-[#0b2454]">Agendar Aula Experimental</h1>
        <p className="text-sm text-slate-600">
          Preencha os dados abaixo e escolha a modalidade e o horário de sua preferência.
        </p>
      </div>

      <PublicLeadForm
        source="trial_class"
        title="Formulário de Aula Experimental"
        description="Se o(a) aluno(a) for menor de 18 anos, informe também o nome do responsável."
        submitLabel="Solicitar Aula Experimental"
        modalities={data.modalities}
      />
    </div>
  );
}
