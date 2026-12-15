import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getWhatsAppRuntimeStatus } from "@/lib/notifications/whatsapp-provider";
import { getGuardiansList, getModalitiesAndClasses, getStudentDetail } from "@/lib/queries/school";
import { getBillingReceiptsList, getChargesList } from "@/lib/queries/financial";
import { STUDENT_STATUS_LABELS } from "@/lib/school/formatters";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WhatsAppHistoryItem } from "@/components/communications/whatsapp-contact-panel";
import { PageHeader } from "@/components/layout/page-header";
import { StudentProfileTabs } from "@/components/students/student-profile-tabs";
import { Button } from "@/components/ui/button";

export default async function StudentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requirePermission("students:view");
  const supabase = await createServerSupabaseClient();

  const [
    detail,
    guardiansRes,
    classesRes,
    chargesRes,
    receiptsRes,
    whatsappHistoryRes,
    linkedLeadRes,
  ] = await Promise.all([
    getStudentDetail(id, ctx.school.id),
    getGuardiansList(ctx.school.id),
    getModalitiesAndClasses(ctx.school.id),
    getChargesList(ctx.school.id, { studentId: id }),
    getBillingReceiptsList(ctx.school.id, id),
    supabase
      .from("notifications")
      .select("id, body, status, sent_at, created_at")
      .eq("school_id", ctx.school.id)
      .eq("student_id", id)
      .eq("channel", "whatsapp")
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("leads")
      .select("id")
      .eq("school_id", ctx.school.id)
      .eq("converted_student_id", id)
      .limit(1)
      .maybeSingle(),
  ]);

  if (!detail) {
    notFound();
  }

  const recentWhatsApp = (
    !whatsappHistoryRes.error ? (whatsappHistoryRes.data ?? []) : []
  ) as WhatsAppHistoryItem[];
  const linkedLeadId = !linkedLeadRes.error ? (linkedLeadRes.data?.id ?? null) : null;
  const { whatsappConfigured } = getWhatsAppRuntimeStatus();

  return (
    <div className="space-y-6">
      <PageHeader
        title={detail.student.full_name}
        description={`Ficha individual do aluno · Status atual: ${STUDENT_STATUS_LABELS[detail.student.status]}`}
        actions={
          <Button variant="outline" asChild>
            <Link href="/admin/alunos">
              <ArrowLeft className="h-4 w-4" />
              Voltar para Alunos
            </Link>
          </Button>
        }
      />

      <StudentProfileTabs
        detail={detail}
        allGuardians={guardiansRes.items}
        availableClasses={classesRes.classes}
        studentCharges={chargesRes.items}
        studentReceipts={receiptsRes.items}
        canManage={hasPermission(ctx.user.role, "students:manage")}
        canManageGuardians={hasPermission(ctx.user.role, "guardians:manage")}
        canManageEnrollments={hasPermission(ctx.user.role, "enrollments:manage")}
        schoolName={ctx.school.name}
        whatsappApiConfigured={whatsappConfigured}
        recentWhatsApp={recentWhatsApp}
        linkedLeadId={linkedLeadId}
      />
    </div>
  );
}
