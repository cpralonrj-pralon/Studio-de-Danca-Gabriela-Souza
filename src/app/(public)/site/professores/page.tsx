import { getPublicWebsiteData } from "@/lib/queries/website";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function SiteProfessoresPage() {
  const data = await getPublicWebsiteData();
  if (!data) return null;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-12">
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">
          Corpo Docente
        </p>
        <h1 className="font-serif text-3xl font-bold text-[#0b2454]">Nossos Professores</h1>
        <p className="text-sm text-slate-600">
          Profissionais qualificados e apaixonados pela formação artística em dança.
        </p>
      </div>

      {data.teachers.length === 0 ? (
        <Card className="bg-white">
          <CardContent className="py-12 text-center text-sm text-stone-500">
            Perfis de professores serão exibidos assim que cadastrados no sistema.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {data.teachers.map((t) => (
            <Card key={t.id} className="border-stone-200 bg-white">
              <CardHeader>
                <CardTitle className="font-serif text-lg">{t.full_name}</CardTitle>
                {t.specialties && <CardDescription>{t.specialties}</CardDescription>}
              </CardHeader>
              <CardContent className="text-sm text-stone-600">
                {t.bio || "Docente integrante da equipe pedagógica da escola."}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
