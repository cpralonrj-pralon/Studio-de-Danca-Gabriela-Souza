import { toSaoPauloDateKey } from "@/lib/formatters";
import type { PaymentMethod, PaymentStatus, SaleStatus, SaleType } from "@/types/domain";

export interface RawSaleForFinance {
  id: string;
  event_id: string;
  event_name: string;
  sale_type: SaleType;
  status: SaleStatus;
  subtotal_cents: number;
  total_cents: number;
  sold_at: string;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payment_amount_cents: number;
  items: Array<{
    floor_name: string;
    unit_price_cents: number;
    status: "active" | "cancelled";
  }>;
}

export interface RawComplimentaryForFinance {
  id: string;
  event_id: string;
  reference_value_cents: number;
  sale_status: SaleStatus;
}

export interface FinancialSummary {
  gross_billed_cents: number;
  total_received_cents: number;
  total_cancelled_cents: number;
  complimentary_count: number;
  complimentary_reference_cents: number;
  confirmed_sales_count: number;
  cancelled_sales_count: number;
  today_sales_count: number;
  today_received_cents: number;
  by_payment_method: Array<{
    method: PaymentMethod;
    count: number;
    amount_cents: number;
  }>;
  by_day: Array<{
    day: string;
    sales_count: number;
    revenue_cents: number;
  }>;
  by_floor: Array<{
    floor_name: string;
    tickets_count: number;
    revenue_cents: number;
  }>;
  by_event: Array<{
    event_id: string;
    event_name: string;
    tickets_count: number;
    confirmed_sales_count: number;
    received_cents: number;
    complimentary_count: number;
  }>;
}

export function computeFinancialSummary(
  sales: RawSaleForFinance[],
  complimentaryTickets: RawComplimentaryForFinance[],
  todayIsoDate: string
): FinancialSummary {
  let gross_billed_cents = 0;
  let total_received_cents = 0;
  let total_cancelled_cents = 0;
  let confirmed_sales_count = 0;
  let cancelled_sales_count = 0;
  let today_sales_count = 0;
  let today_received_cents = 0;

  const paymentMap = new Map<PaymentMethod, { count: number; amount_cents: number }>();
  const dayMap = new Map<string, { sales_count: number; revenue_cents: number }>();
  const floorMap = new Map<string, { tickets_count: number; revenue_cents: number }>();
  const eventMap = new Map<
    string,
    {
      event_id: string;
      event_name: string;
      tickets_count: number;
      confirmed_sales_count: number;
      received_cents: number;
      complimentary_count: number;
    }
  >();

  for (const s of sales) {
    const dayKey = toSaoPauloDateKey(s.sold_at);

    if (s.status === "cancelled") {
      cancelled_sales_count += 1;
      total_cancelled_cents += s.total_cents;
      continue;
    }

    // Venda confirmada
    confirmed_sales_count += 1;

    if (s.sale_type !== "complimentary") {
      gross_billed_cents += s.subtotal_cents;
      if (s.payment_status === "paid") {
        total_received_cents += s.payment_amount_cents;
      }
    }

    if (dayKey === todayIsoDate) {
      today_sales_count += 1;
      if (s.sale_type !== "complimentary" && s.payment_status === "paid") {
        today_received_cents += s.payment_amount_cents;
      }
    }

    // Por forma de pagamento
    const pm = paymentMap.get(s.payment_method) ?? { count: 0, amount_cents: 0 };
    pm.count += 1;
    pm.amount_cents += s.sale_type === "complimentary" ? 0 : s.total_cents;
    paymentMap.set(s.payment_method, pm);

    // Por dia
    const dayEntry = dayMap.get(dayKey) ?? { sales_count: 0, revenue_cents: 0 };
    dayEntry.sales_count += 1;
    dayEntry.revenue_cents += s.sale_type === "complimentary" ? 0 : s.total_cents;
    dayMap.set(dayKey, dayEntry);

    // Por evento
    const evEntry = eventMap.get(s.event_id) ?? {
      event_id: s.event_id,
      event_name: s.event_name,
      tickets_count: 0,
      confirmed_sales_count: 0,
      received_cents: 0,
      complimentary_count: 0,
    };
    evEntry.confirmed_sales_count += 1;
    evEntry.received_cents +=
      s.sale_type !== "complimentary" && s.payment_status === "paid"
        ? s.payment_amount_cents
        : 0;

    // Itens ativos por piso e evento (com rateio proporcional quando houver desconto)
    const discountRatio =
      s.sale_type !== "complimentary" && s.subtotal_cents > 0
        ? Math.min(Math.max(s.total_cents / s.subtotal_cents, 0), 1)
        : 1;

    for (const item of s.items) {
      if (item.status !== "active") continue;
      evEntry.tickets_count += 1;
      if (s.sale_type === "complimentary") {
        evEntry.complimentary_count += 1;
      }

      const fl = floorMap.get(item.floor_name) ?? { tickets_count: 0, revenue_cents: 0 };
      fl.tickets_count += 1;
      fl.revenue_cents +=
        s.sale_type === "complimentary" ? 0 : Math.round(item.unit_price_cents * discountRatio);
      floorMap.set(item.floor_name, fl);
    }

    eventMap.set(s.event_id, evEntry);
  }

  const activeComplimentary = complimentaryTickets.filter((c) => c.sale_status === "confirmed");
  const complimentary_count = activeComplimentary.length;
  const complimentary_reference_cents = activeComplimentary.reduce(
    (sum, c) => sum + c.reference_value_cents,
    0
  );

  return {
    gross_billed_cents,
    total_received_cents,
    total_cancelled_cents,
    complimentary_count,
    complimentary_reference_cents,
    confirmed_sales_count,
    cancelled_sales_count,
    today_sales_count,
    today_received_cents,
    by_payment_method: Array.from(paymentMap.entries())
      .map(([method, v]) => ({ method, ...v }))
      .sort((a, b) => b.amount_cents - a.amount_cents || b.count - a.count),
    by_day: Array.from(dayMap.entries())
      .map(([day, v]) => ({ day, ...v }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    by_floor: Array.from(floorMap.entries())
      .map(([floor_name, v]) => ({ floor_name, ...v }))
      .sort((a, b) => b.tickets_count - a.tickets_count),
    by_event: Array.from(eventMap.values()).sort((a, b) => b.received_cents - a.received_cents),
  };
}
