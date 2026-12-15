export type StudentStatus =
  | "pre_registered"
  | "active"
  | "inactive"
  | "paused"
  | "cancelled";

export type ClassStatus = "active" | "full" | "paused" | "archived";

export type EnrollmentStatus =
  | "active"
  | "suspended"
  | "paused"
  | "cancelled"
  | "completed";

export type AttendanceStatus =
  | "present"
  | "absent"
  | "justified"
  | "class_cancelled";

export type StudentDocumentType =
  | "rg_cpf"
  | "medical_certificate"
  | "enrollment_contract"
  | "image_consent"
  | "photo"
  | "other";

export interface StudentRecord {
  id: string;
  school_id: string;
  full_name: string;
  birth_date: string | null;
  cpf: string | null;
  photo_path: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  joined_at: string;
  notes: string | null;
  status: StudentStatus;
  created_at: string;
  updated_at: string;
}

export interface GuardianRecord {
  id: string;
  school_id: string;
  user_id: string | null;
  full_name: string;
  cpf: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentGuardianLink {
  id: string;
  school_id: string;
  student_id: string;
  guardian_id: string;
  relationship: string;
  is_legal_guardian: boolean;
  is_financial_guardian: boolean;
  is_primary_contact: boolean;
  created_at: string;
  updated_at: string;
  guardian?: GuardianRecord;
  student?: Pick<StudentRecord, "id" | "full_name" | "status">;
}

export interface TeacherRecord {
  id: string;
  school_id: string;
  user_id: string | null;
  full_name: string;
  cpf: string | null;
  phone: string | null;
  email: string | null;
  specialties: string[];
  bio: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ModalityRecord {
  id: string;
  school_id: string;
  name: string;
  slug: string;
  description: string | null;
  age_range: string | null;
  default_enrollment_fee_cents: number;
  default_monthly_fee_cents: number;
  color: string;
  is_active: boolean;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export interface ClassScheduleRecord {
  id: string;
  school_id: string;
  class_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  created_at: string;
}

export interface ClassRecord {
  id: string;
  school_id: string;
  modality_id: string;
  teacher_id: string | null;
  name: string;
  age_range: string | null;
  room: string | null;
  capacity: number;
  status: ClassStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClassWithDetails extends ClassRecord {
  modality_name: string;
  modality_color: string;
  teacher_name: string | null;
  active_students_count: number;
  schedules: ClassScheduleRecord[];
}

export interface EnrollmentRecord {
  id: string;
  school_id: string;
  enrollment_number: string;
  student_id: string;
  financial_guardian_id: string;
  modality_id: string;
  class_id: string | null;
  start_date: string;
  end_date: string | null;
  enrollment_fee_cents: number;
  monthly_fee_cents: number;
  discount_cents: number;
  discount_percent: number;
  scholarship_percent: number;
  due_day: number;
  status: EnrollmentStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface EnrollmentHistoryRecord {
  id: string;
  school_id: string;
  enrollment_id: string;
  action: string;
  actor_id: string | null;
  actor_name?: string | null;
  previous_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

export interface EnrollmentListItem extends EnrollmentRecord {
  student_name: string;
  guardian_name: string;
  modality_name: string;
  modality_color: string;
  class_name: string | null;
}

export interface AttendanceRecord {
  id: string;
  school_id: string;
  class_id: string;
  student_id: string;
  attendance_date: string;
  status: AttendanceStatus;
  notes: string | null;
  recorded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentDocumentRecord {
  id: string;
  school_id: string;
  student_id: string;
  document_type: StudentDocumentType;
  title: string;
  file_path: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface StudentListItem extends StudentRecord {
  guardians_count: number;
  primary_guardian_name: string | null;
  active_classes: Array<{ id: string; name: string; modality_name: string }>;
  active_enrollments_count: number;
  monthly_commitment_cents: number;
}

export interface SchoolDashboardStats {
  available: boolean;
  active_students_count: number;
  total_students_count: number;
  new_enrollments_count: number;
  active_enrollments_count: number;
  classes_count: number;
  total_class_capacity: number;
  total_class_occupied: number;
  attendance_rate_percent: number | null;
  by_modality: Array<{
    modality_id: string;
    modality_name: string;
    color: string;
    students_count: number;
  }>;
}
