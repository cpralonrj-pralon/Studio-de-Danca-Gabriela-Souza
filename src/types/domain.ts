export type UserRole =
  | "admin"
  | "secretary"
  | "operator"
  | "finance"
  | "teacher"
  | "communication"
  | "guardian";

export type EventStatus =
  | "draft"
  | "preparing"
  | "open"
  | "closed"
  | "completed"
  | "cancelled";

export type SectorPlacement = "main" | "left_wing" | "right_wing";

export type RowAlignment = "left" | "center" | "right";

export type SeatSide = "left" | "right" | "center";

export type SeatType =
  | "standard"
  | "pcd"
  | "companion"
  | "obese"
  | "restricted_view";

export type SeatStatus = "available" | "reserved" | "sold" | "blocked";

export type SeatHoldKind =
  | "online_reservation"
  | "in_payment"
  | "admin_hold"
  | "complimentary"
  | "blocked";

export type OnlineSaleStage =
  | "preparing"
  | "announced"
  | "awaiting_open"
  | "waiting_room"
  | "open"
  | "sold_out"
  | "closed"
  | "cancelled";

export type SaleType = "box_office" | "historical" | "complimentary" | "online";

export type SaleStatus = "confirmed" | "cancelled";

export type SaleItemStatus = "active" | "cancelled";

export type PaymentMethod =
  | "cash"
  | "pix"
  | "debit_card"
  | "credit_card"
  | "complimentary"
  | "other";

export type PaymentStatus = "paid" | "pending" | "refunded" | "cancelled";

export interface School {
  id: string;
  name: string;
  system_name: string;
  document: string | null;
  phone: string | null;
  email: string | null;
  receipt_footer: string | null;
  created_at: string;
  updated_at: string;
}

export interface SchoolSettings {
  school_id: string;
  logo_url: string | null;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  timezone: string;
  website_enabled: boolean;
  portal_enabled: boolean;
  ticketing_enabled: boolean;
  lgpd_dpo_email: string | null;
  lgpd_policy_version: string;
  created_at?: string;
  updated_at?: string;
}

export interface ConsentRecord {
  id: string;
  school_id: string;
  user_id: string | null;
  subject_type: "guardian" | "student" | "customer" | "lead" | "staff";
  subject_id: string | null;
  consent_type:
    | "privacy_policy"
    | "minor_data_processing"
    | "image_use"
    | "whatsapp_notifications"
    | "email_notifications";
  policy_version: string;
  granted: boolean;
  granted_at: string;
  revoked_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface UserProfile {
  id: string;
  school_id: string;
  full_name: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Venue {
  id: string;
  school_id: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  description: string | null;
  capacity: number;
  created_at: string;
  updated_at: string;
}

export type FloorSeatingMode = "numbered" | "general_admission";

export interface FloorLayoutMetadata {
  seating_mode?: FloorSeatingMode;
  row_label_position?: "center" | "sides";
  top_barrier_label?: string;
  bottom_access_label?: string;
  side_exit_label?: string;
  partial_view_notice?: string;
}

export interface VenueFloor {
  id: string;
  venue_id: string;
  name: string;
  floor_number: number;
  description: string | null;
  capacity: number;
  display_order: number;
  layout_metadata: FloorLayoutMetadata;
  created_at: string;
  updated_at: string;
}

export interface Sector {
  id: string;
  venue_floor_id: string;
  name: string;
  code: string;
  placement: SectorPlacement;
  color: string;
  default_price_cents: number;
  display_order: number;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface RowAisleItem {
  after_index: number;
  width_units?: number;
  label?: string;
  kind?: "aisle" | "obstacle" | "entrance";
}

export interface SeatingRow {
  id: string;
  venue_floor_id: string;
  sector_id: string | null;
  label: string;
  display_order: number;
  visual_offset_x: number;
  visual_offset_y: number;
  alignment: RowAlignment;
  has_central_aisle: boolean;
  row_notice: string | null;
  aisle_positions: RowAisleItem[];
  created_at: string;
  updated_at: string;
}

export interface Seat {
  id: string;
  seating_row_id: string;
  sector_id: string;
  seat_number: string;
  side: SeatSide;
  sort_order: number;
  seat_type: SeatType;
  is_blocked_default: boolean;
  is_active: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventRecord {
  id: string;
  school_id: string;
  venue_id: string;
  name: string;
  school_display_name: string;
  description: string | null;
  event_date: string;
  event_time: string;
  venue_name_snapshot: string;
  venue_address_snapshot: string | null;
  capacity: number;
  status: EventStatus;
  sales_open_at: string | null;
  sales_close_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventSeat {
  id: string;
  event_id: string;
  seat_id: string;
  sector_id: string;
  price_cents: number;
  status: SeatStatus;
  reserved_until: string | null;
  blocked_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface MapSeatView {
  event_seat_id: string;
  event_id: string;
  seat_id: string;
  seat_number: string;
  side: SeatSide;
  sort_order: number;
  seat_type: SeatType;
  status: SeatStatus;
  hold_kind?: SeatHoldKind | null;
  reserved_until?: string | null;
  is_complimentary?: boolean;
  reserved_by_me?: boolean;
  price_cents: number;
  blocked_reason: string | null;
  row_id: string;
  row_label: string;
  sector_id: string;
  sector_name: string;
  sector_color: string;
  sector_placement: SectorPlacement;
  floor_id: string;
  floor_name: string;
}

export interface MapRowView extends SeatingRow {
  seats: MapSeatView[];
}

export interface MapFloorView extends VenueFloor {
  sectors: Sector[];
  rows: MapRowView[];
}

export interface Customer {
  id: string;
  school_id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Sale {
  id: string;
  school_id: string;
  event_id: string;
  customer_id: string | null;
  operator_id: string;
  order_number: string;
  sale_type: SaleType;
  status: SaleStatus;
  subtotal_cents: number;
  discount_cents: number;
  convenience_fee_cents: number;
  total_cents: number;
  sold_at: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  event_id: string;
  event_seat_id: string;
  seat_id: string;
  unit_price_cents: number;
  status: SaleItemStatus;
  ticket_code: string;
  qr_payload: string | null;
  checked_in_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Payment {
  id: string;
  sale_id: string;
  school_id: string;
  method: PaymentMethod;
  amount_cents: number;
  status: PaymentStatus;
  paid_at: string;
  refunded_at: string | null;
  external_reference: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ComplimentaryTicket {
  id: string;
  school_id: string;
  sale_id: string;
  sale_item_id: string;
  event_id: string;
  beneficiary_name: string | null;
  reason: string | null;
  authorized_by: string;
  reference_value_cents: number;
  created_at: string;
  updated_at: string;
}

export interface AuditLog {
  id: string;
  school_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
}
