import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getConfiguredEmailProvider } from "@/lib/email/mailer";
import { getWhatsAppRuntimeStatus } from "@/lib/notifications/whatsapp-provider";
import {
  getBillingSettings,
  getChargesList,
  getChargeTypes,
  getGenerationRuns,
} from "@/lib/queries/financial";
import { getGuardiansList, getStudentsList } from "@/lib/queries/school";
import { PageHeader } from "@/components/layout/page-header";
import { ChargesManager } from "@/components/billing/charges-manager";

export default async function ChargesPage() {
  const ctx = await requirePermission("billing:view");
  const [chargesRes, chargeTypes, runs, settingsRes, studentsRes, guardiansRes] =
    await Promise.all([
      getChargesList(ctx.school.id),
      getChargeTypes(ctx.school.id),
      getGenerationRuns(ctx.school.id),
      getBillingSettings(ctx.school.id),
      getStudentsList(ctx.school.id, { page: 1, pageSize: 200 }),
      getGuardiansList(ctx.school.id),
    ]);

  const emailConfigured = Boolean(getConfiguredEmailProvider());
  const { whatsappConfigured } = getWhatsAppRuntimeStatus();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cobranças e Mensalidades"
        description="Geração automática idempotente de mensalidades, cobranças avulsas (matrícula, eventos, figurinos), lembretes humanizados por E-mail/WhatsApp e baixas manuais."
      />

      {chargesRes.schemaMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0008_financial_billing.sql</code> no
          Supabase SQL Editor para ativar este módulo.
        </div>
      )}

      <ChargesManager
        charges={chargesRes.items}
        chargeTypes={chargeTypes}
        generationRuns={runs}
        settings={settingsRes.settings}
        students={studentsRes.items.map((s) => ({ id: s.id, full_name: s.full_name }))}
        guardians={guardiansRes.items}
        canManage={hasPermission(ctx.user.role, "billing:manage")}
        schoolName={ctx.school.name}
        emailConfigured={emailConfigured}
        whatsappApiConfigured={whatsappConfigured}
      />
    </div>
  );
}
