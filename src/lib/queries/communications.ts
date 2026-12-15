import { getConfiguredEmailProvider } from "@/lib/email/mailer";
import { getWhatsAppRuntimeStatus } from "@/lib/notifications/whatsapp-provider";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  ChannelRuntimeStatus,
  NotificationLogEntry,
  NotificationTemplate,
  SchoolNotification,
} from "@/types/communications";

export interface CommunicationsOverview {
  migrationReady: boolean;
  runtimeStatus: ChannelRuntimeStatus;
  templates: NotificationTemplate[];
  notifications: SchoolNotification[];
  logs: NotificationLogEntry[];
  guardians: Array<{
    id: string;
    full_name: string;
    email: string | null;
    whatsapp: string | null;
  }>;
  summary: {
    activeTemplatesCount: number;
    sentCount: number;
    skippedCount: number;
    failedCount: number;
    announcementsCount: number;
  };
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    Boolean(error.message?.includes("does not exist")) ||
    Boolean(error.message?.includes("Could not find the table"))
  );
}

export async function getCommunicationsOverview(schoolId: string): Promise<CommunicationsOverview> {
  const supabase = await createServerSupabaseClient();
  const emailProvider = getConfiguredEmailProvider();
  const waRuntime = getWhatsAppRuntimeStatus();
  const runtimeStatus: ChannelRuntimeStatus = {
    emailConfigured: Boolean(emailProvider),
    emailProvider,
    whatsappConfigured: waRuntime.whatsappConfigured,
    whatsappProvider: waRuntime.whatsappProvider,
    whatsappInstanceName: waRuntime.whatsappInstanceName,
    whatsappMissingEnvVars: waRuntime.whatsappMissingEnvVars,
  };

  const [templatesRes, notifRes, logsRes, guardiansRes] = await Promise.all([
    supabase
      .from("notification_templates")
      .select("*")
      .eq("school_id", schoolId)
      .order("day_offset", { ascending: true, nullsFirst: false })
      .order("channel", { ascending: true }),
    supabase
      .from("notifications")
      .select(
        `
        *,
        guardian:guardians(full_name),
        student:students(full_name)
      `
      )
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("notification_logs")
      .select("*")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("guardians")
      .select("id, full_name, email, whatsapp")
      .eq("school_id", schoolId)
      .order("full_name", { ascending: true })
      .limit(300),
  ]);

  if (isMissingTableError(templatesRes.error) || isMissingTableError(notifRes.error)) {
    return {
      migrationReady: false,
      runtimeStatus,
      templates: [],
      notifications: [],
      logs: [],
      guardians: [],
      summary: {
        activeTemplatesCount: 0,
        sentCount: 0,
        skippedCount: 0,
        failedCount: 0,
        announcementsCount: 0,
      },
    };
  }

  const templates = (templatesRes.data ?? []) as NotificationTemplate[];
  const notifications = ((notifRes.data ?? []) as Array<
    SchoolNotification & {
      guardian?: { full_name?: string } | Array<{ full_name?: string }> | null;
      student?: { full_name?: string } | Array<{ full_name?: string }> | null;
    }
  >).map((n) => {
    const gObj = Array.isArray(n.guardian) ? n.guardian[0] : n.guardian;
    const sObj = Array.isArray(n.student) ? n.student[0] : n.student;
    return {
      ...n,
      guardian_name: gObj?.full_name ?? null,
      student_name: sObj?.full_name ?? null,
    };
  });
  const logs = (logsRes.data ?? []) as NotificationLogEntry[];
  const guardians = (guardiansRes.data ?? []) as Array<{
    id: string;
    full_name: string;
    email: string | null;
    whatsapp: string | null;
  }>;

  let sentCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let announcementsCount = 0;

  for (const n of notifications) {
    if (n.status === "sent") sentCount += 1;
    else if (n.status === "skipped") skippedCount += 1;
    else if (n.status === "failed") failedCount += 1;
    if (n.trigger_kind === "school_announcement") announcementsCount += 1;
  }

  return {
    migrationReady: true,
    runtimeStatus,
    templates,
    notifications,
    logs,
    guardians,
    summary: {
      activeTemplatesCount: templates.filter((t) => t.is_active).length,
      sentCount,
      skippedCount,
      failedCount,
      announcementsCount,
    },
  };
}
