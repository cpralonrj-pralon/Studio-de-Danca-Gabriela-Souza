import { Clock, Mail, MapPin, Phone } from "lucide-react";
import { PublicLeadForm } from "@/components/website/public-lead-form";
import { getPublicWebsiteData } from "@/lib/queries/website";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function SiteContatoPage() {
  const data = await getPublicWebsiteData();
  if (!data) return null;

  const page = data.pages.contato;
  const content = (page?.content_json ?? {}) as {
    address?: string;
    opening_hours?: string;
    whatsapp_number?: string;
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-12">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-widest text-primary">Atendimento</p>
        <h1 className="font-serif text-3xl font-bold">{page?.title || "Fale Conosco"}</h1>
        <p className="text-sm text-stone-600">
          {page?.subtitle || "Entre em contato com nossa secretaria para dúvidas e visitas."}
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <Card className="border-stone-200 bg-white md:col-span-1">
          <CardHeader>
            <CardTitle className="font-serif text-lg">Informações</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-stone-600">
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>{content.address || "Consulte o endereço com nossa secretaria."}</span>
            </div>
            {(content.whatsapp_number || data.school.phone) && (
              <div className="flex items-start gap-2">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>{content.whatsapp_number || data.school.phone}</span>
              </div>
            )}
            {data.school.email && (
              <div className="flex items-start gap-2">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>{data.school.email}</span>
              </div>
            )}
            <div className="flex items-start gap-2">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>{content.opening_hours || "Segunda a Sábado em horário comercial."}</span>
            </div>
          </CardContent>
        </Card>

        <div className="md:col-span-2">
          <PublicLeadForm
            source="contact_form"
            title="Envie sua Mensagem"
            description="Responderemos pelo WhatsApp ou e-mail informado."
            submitLabel="Enviar Mensagem"
            modalities={data.modalities}
          />
        </div>
      </div>
    </div>
  );
}
