import type { PaymentMethod, PaymentStatus, SaleStatus, SaleType } from "@/types/domain";

export interface ReceiptItemView {
  sale_item_id: string;
  ticket_code: string;
  qr_payload: string | null;
  floor_name: string;
  sector_name: string;
  row_label: string;
  seat_number: string;
  unit_price_cents: number;
  status: "active" | "cancelled";
}

export interface ReceiptViewData {
  sale_id: string;
  order_number: string;
  sale_type: SaleType;
  status: SaleStatus;
  sold_at: string;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  notes: string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  system_name: string;
  school_name: string;
  receipt_footer: string | null;
  event_id: string;
  event_name: string;
  school_display_name: string;
  event_date: string;
  event_time: string;
  venue_name: string;
  venue_address: string | null;
  buyer_name: string | null;
  buyer_phone: string | null;
  buyer_email: string | null;
  operator_name: string;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  items: ReceiptItemView[];
}

export interface SaleListItem {
  id: string;
  order_number: string;
  event_id: string;
  event_name: string;
  buyer_name: string | null;
  buyer_phone: string | null;
  operator_name: string;
  sale_type: SaleType;
  status: SaleStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  total_cents: number;
  subtotal_cents: number;
  sold_at: string;
  cancellation_reason: string | null;
  seat_labels: string[];
  floor_names: string[];
}
