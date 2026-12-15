export type NotificationChannel = "email" | "whatsapp" | "portal";

export type NotificationTriggerKind =
  | "enrollment_confirmed"
  | "charge_issued"
  | "due_reminder_before"
  | "due_today"
  | "overdue_notice"
  | "payment_confirmed"
  | "receipt_sent"
  | "school_announcement";

export type NotificationDeliveryStatus =
  | "queued"
  | "sent"
  | "failed"
  | "skipped"
  | "cancelled";

export interface NotificationTemplate {
  id: string;
  school_id: string;
  code: string;
  name: string;
  trigger_kind: NotificationTriggerKind;
  channel: NotificationChannel;
  day_offset: number | null;
  is_active: boolean;
  subject: string | null;
  body_template: string;
  whatsapp_template_name: string | null;
  whatsapp_language_code: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommunicationPreference {
  id: string;
  school_id: string;
  guardian_id: string;
  allow_email_billing: boolean;
  allow_whatsapp_billing: boolean;
  allow_email_announcements: boolean;
  allow_whatsapp_announcements: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  created_at: string;
  updated_at: string;
}

export interface SchoolNotification {
  id: string;
  school_id: string;
  template_id: string | null;
  guardian_id: string | null;
  student_id: string | null;
  charge_id: string | null;
  trigger_kind: NotificationTriggerKind;
  channel: NotificationChannel;
  dedup_key: string | null;
  title: string;
  body: string;
  status: NotificationDeliveryStatus;
  scheduled_for: string;
  sent_at: string | null;
  read_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  guardian_name?: string | null;
  student_name?: string | null;
}

export interface NotificationLogEntry {
  id: string;
  school_id: string;
  notification_id: string;
  channel: NotificationChannel;
  recipient: string;
  provider: string | null;
  provider_message_id: string | null;
  status: NotificationDeliveryStatus;
  error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export type WhatsAppProviderKind = "evolution_api" | "whatsapp_cloud_api";

export interface ChannelRuntimeStatus {
  emailConfigured: boolean;
  emailProvider: "smtp" | "resend" | null;
  whatsappConfigured: boolean;
  whatsappProvider?: WhatsAppProviderKind | null;
  whatsappInstanceName?: string | null;
  whatsappMissingEnvVars: string[];
}

export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannel, string> = {
  email: "E-mail",
  whatsapp: "WhatsApp Oficial",
  portal: "Portal",
};

export const NOTIFICATION_TRIGGER_LABELS: Record<NotificationTriggerKind, string> = {
  enrollment_confirmed: "Confirmação de matrícula",
  charge_issued: "Cobrança emitida",
  due_reminder_before: "Lembrete antes do vencimento",
  due_today: "Aviso no vencimento",
  overdue_notice: "Aviso de atraso",
  payment_confirmed: "Confirmação de pagamento",
  receipt_sent: "Envio de recibo PDF",
  school_announcement: "Comunicado da escola",
};

export const NOTIFICATION_STATUS_LABELS: Record<NotificationDeliveryStatus, string> = {
  queued: "Na fila",
  sent: "Enviada",
  failed: "Falhou",
  skipped: "Ignorada",
  cancelled: "Cancelada",
};
