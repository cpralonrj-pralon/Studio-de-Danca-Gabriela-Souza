import Image from "next/image";
import { getPublicWebsiteData } from "@/lib/queries/website";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function SiteGaleriaPage() {
  const data = await getPublicWebsiteData();
  if (!data) return null;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-12">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-widest text-primary">Galeria</p>
        <h1 className="font-serif text-3xl font-bold">Momentos e Espetáculos</h1>
        <p className="text-sm text-stone-600">
          Registros das aulas, ensaios e apresentações da escola.
        </p>
      </div>

      {data.galleries.length === 0 ? (
        <Card className="bg-white">
          <CardContent className="py-12 text-center text-sm text-stone-500">
            Nenhuma galeria publicada no momento. Cadastre galerias e fotos no CMS administrativo.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-8">
          {data.galleries.map((gal) => (
            <Card key={gal.id} className="border-stone-200 bg-white">
              <CardHeader>
                <CardTitle className="font-serif text-xl">{gal.title}</CardTitle>
                {gal.description && <CardDescription>{gal.description}</CardDescription>}
              </CardHeader>
              <CardContent>
                {gal.media.length === 0 ? (
                  <p className="text-xs text-stone-500">Sem fotos adicionadas nesta galeria.</p>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
                    {gal.media.map((m) => (
                      <figure
                        key={m.id}
                        className="overflow-hidden rounded-lg border border-stone-200 bg-stone-50"
                      >
                        <div className="relative aspect-[4/3] w-full">
                          <Image
                            src={m.public_url}
                            alt={m.alt_text || m.title}
                            fill
                            unoptimized
                            className="object-cover"
                          />
                        </div>
                        <figcaption className="px-3 py-2 text-xs font-medium text-stone-700">
                          {m.title}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
