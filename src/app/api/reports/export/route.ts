import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedContext } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getSalesList } from "@/lib/queries/sales";
import { csvEscape } from "@/lib/security/csv";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  formatDateTimeBR,
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  SALE_TYPE_LABELS,
  toSaoPauloDateKey,
} from "@/lib/formatters";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }
  if (!hasPermission(ctx.user.role, "reports:view")) {
    return NextResponse.json({ error: "Sem permissão para exportar relatórios" }, { status: 403 });
  }

  const rl = await checkRateLimit(`reports:export:${ctx.user.id}`, 30, 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas exportações em sequência. Aguarde um minuto." },
      { status: 429 }
    );
  }

  const sp = request.nextUrl.searchParams;
  const sales = await getSalesList(ctx.school.id, {
    eventId: sp.get("eventId") || undefined,
    floorName: sp.get("floorName") || undefined,
    paymentMethod: sp.get("paymentMethod") || undefined,
    status: sp.get("status") || undefined,
    dateFrom: sp.get("dateFrom") || undefined,
    dateTo: sp.get("dateTo") || undefined,
  });

  const headers = [
    "Pedido",
    "Data da Venda",
    "Espetáculo",
    "Pisos",
    "Assentos",
    "Qtd Ingressos",
    "Comprador",
    "Telefone",
    "Tipo de Venda",
    "Forma de Pagamento",
    "Operador",
    "Status",
    "Valor Total (BRL)",
  ];

  const lines = [headers.map(csvEscape).join(";")];
  for (const s of sales) {
    lines.push(
      [
        s.order_number,
        formatDateTimeBR(s.sold_at),
        s.event_name,
        s.floor_names.join(" / "),
        s.seat_labels.join(", "),
        String(s.seat_labels.length),
        s.buyer_name || "Não informado",
        s.buyer_phone || "",
        SALE_TYPE_LABELS[s.sale_type],
        PAYMENT_METHOD_LABELS[s.payment_method],
        s.operator_name,
        SALE_STATUS_LABELS[s.status],
        (s.total_cents / 100).toFixed(2).replace(".", ","),
      ]
        .map(csvEscape)
        .join(";")
    );
  }

  // BOM UTF-8 para abrir corretamente com acentos no Microsoft Excel
  const csvBody = "\uFEFF" + lines.join("\r\n");
  const todayStr = toSaoPauloDateKey(new Date());

  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="relatorio-vendas-${todayStr}.csv"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
