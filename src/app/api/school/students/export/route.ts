import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedContext } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { getStudentsList } from "@/lib/queries/school";
import { csvEscape } from "@/lib/security/csv";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { formatCents, formatDateBR, toSaoPauloDateKey } from "@/lib/formatters";
import { formatCpf, STUDENT_STATUS_LABELS } from "@/lib/school/formatters";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }
  if (!hasPermission(ctx.user.role, "students:view")) {
    return NextResponse.json({ error: "Sem permissão para exportar alunos" }, { status: 403 });
  }

  const rl = await checkRateLimit(`school:students:export:${ctx.user.id}`, 30, 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Muitas exportações em sequência." }, { status: 429 });
  }

  const sp = request.nextUrl.searchParams;
  const { items } = await getStudentsList(ctx.school.id, {
    search: sp.get("search") || undefined,
    status: sp.get("status") || undefined,
    modalityId: sp.get("modalityId") || undefined,
    classId: sp.get("classId") || undefined,
    page: 1,
    pageSize: 200,
  });

  const headers = [
    "Nome",
    "CPF",
    "Nascimento",
    "Status",
    "Ingresso",
    "Telefone",
    "E-mail",
    "Responsável Principal",
    "Turmas Ativas",
    "Matrículas Ativas",
    "Mensalidade Líquida (BRL)",
  ];

  const lines = [headers.map(csvEscape).join(";")];
  for (const s of items) {
    lines.push(
      [
        s.full_name,
        formatCpf(s.cpf),
        formatDateBR(s.birth_date),
        STUDENT_STATUS_LABELS[s.status],
        formatDateBR(s.joined_at),
        s.phone || "",
        s.email || "",
        s.primary_guardian_name || "Sem vínculo",
        s.active_classes.map((c) => c.name).join(" / "),
        String(s.active_enrollments_count),
        formatCents(s.monthly_commitment_cents),
      ]
        .map(csvEscape)
        .join(";")
    );
  }

  const csvBody = "\uFEFF" + lines.join("\r\n");
  const todayStr = toSaoPauloDateKey(new Date());

  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="alunos-${todayStr}.csv"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
