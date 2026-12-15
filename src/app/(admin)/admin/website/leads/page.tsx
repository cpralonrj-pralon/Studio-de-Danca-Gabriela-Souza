import { PageHeader } from "@/components/layout/page-header";
import { WebsiteCmsManager } from "@/components/website/website-cms-manager";
import { hasPermission } from "@/lib/auth/permissions";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { getWhatsAppRuntimeStatus } from "@/lib/notifications/whatsapp-provider";
import { getWebsiteAdminOverview } from "@/lib/queries/website";

export const dynamic = "force-dynamic";

export default async function WebsiteLeadsPage() {
  const ctx = await requireCmsPermission("website.view");
  const overview = await getWebsiteAdminOverview(ctx.school.id);
  const { whatsappConfigured } = getWhatsAppRuntimeStatus();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leads & Captação do Website"
        description="Acompanhe aulas experimentais, pré-matrículas e contatos recebidos pelo site, entre em contato via WhatsApp e converta em aluno sem duplicidade."
      />
      <WebsiteCmsManager
        overview={overview}
        canManageWebsite={ctx.can("website.edit_pages") || ctx.can("website.manage_blog")}
        canConvertLeads={hasPermission(ctx.user.role, "students:manage")}
        schoolName={ctx.school.name}
        whatsappApiConfigured={whatsappConfigured}
      />
    </div>
  );
}
