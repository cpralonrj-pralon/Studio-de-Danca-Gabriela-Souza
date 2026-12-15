import { PublicLeadForm } from "@/components/website/public-lead-form";
import { getPublicWebsiteData } from "@/lib/queries/website";

export const dynamic = "force-dynamic";

export default async function SitePreMatriculaPage() {
  const data = await getPublicWebsiteData();
  if (!data) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-12">
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">
          Matrículas Abertas
        </p>
        <h1 className="font-serif text-3xl font-bold text-[#0b2454]">Pré-matrícula Online</h1>
        <p className="text-sm text-slate-600">
          Adiante seu cadastro! Nossa secretaria entrará em contato para confirmar a turma,
          documentação e efetivação da matrícula.
        </p>
      </div>

      <PublicLeadForm
        source="pre_enrollment"
        title="Solicitação de Pré-matrícula"
        description="Os dados informados serão reutilizados na matrícula sem necessidade de recadastro."
        submitLabel="Enviar Pré-matrícula"
        modalities={data.modalities}
      />
    </div>
  );
}
