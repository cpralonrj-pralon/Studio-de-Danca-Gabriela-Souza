import Link from "next/link";
import { PublicScheduleMatrix } from "@/components/website/public-schedule-matrix";
import { getPublicWebsiteData } from "@/lib/queries/website";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function SiteTurmasPage() {
  const data = await getPublicWebsiteData();
  if (!data) return null;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="h-6 w-1 rounded-full bg-gradient-to-b from-[#0f2d6e] to-[#3b82f6]" />
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">
              Grade Horária
            </p>
          </div>
          <h1 className="font-serif text-3xl font-bold text-[#0b2454]">Turmas e Horários</h1>
          <p className="text-sm text-slate-600">
            Filtre por modalidade e confira os horários semanais e vagas atualizadas em tempo real.
          </p>
        </div>
        <Button asChild size="sm" className="rounded-full bg-blue-700 text-white hover:bg-blue-800">
          <Link href="/site/aula-experimental">Agendar Aula Experimental</Link>
        </Button>
      </div>

      <PublicScheduleMatrix classes={data.classes} />
    </div>
  );
}
