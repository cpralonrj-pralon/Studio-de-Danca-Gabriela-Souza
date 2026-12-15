import Link from "next/link";
import { AlertTriangle, ExternalLink, Users } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getSchoolFinancialDashboardData } from "@/lib/queries/financial";
import { formatCents, formatDateBR } from "@/lib/formatters";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function DelinquencyPage() {
  const ctx = await requirePermission("billing:view");
  const data = await getSchoolFinancialDashboardData(ctx.school.id);
  const { summary } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inadimplência"
        description="Acompanhamento exato de alunos inadimplentes (pessoas únicas) separado da quantidade de cobranças vencidas."
        actions={
          <Button size="sm" asChild>
            <Link href="/admin/cobrancas">Ir para Cobranças</Link>
          </Button>
        }
      />

      {!data.available && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aplique a migration <code>supabase/migrations/0008_financial_billing.sql</code> no
          Supabase SQL Editor para ativar este módulo.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Alunos Inadimplentes (Pessoas Únicas)</span>
              <Users className="h-4 w-4 text-red-700" />
            </div>
            <p className="text-2xl font-bold text-red-700 tabular-nums">
              {summary.delinquent_students_count}
            </p>
            <p className="text-xs text-muted-foreground">
              Taxa: {summary.delinquency_rate_percent}% da base de alunos
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Cobranças Vencidas em Aberto</span>
              <AlertTriangle className="h-4 w-4 text-red-700" />
            </div>
            <p className="text-2xl font-bold tabular-nums">{summary.overdue_charges_count}</p>
            <p className="text-xs text-muted-foreground">
              Contagem de títulos separada da contagem de alunos
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Valor Total Vencido</span>
              <AlertTriangle className="h-4 w-4 text-red-700" />
            </div>
            <p className="text-2xl font-bold text-red-700 tabular-nums">
              {formatCents(summary.total_overdue_cents)}
            </p>
            <p className="text-xs text-muted-foreground">Saldo atualizado com encargos</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Lista de Alunos com Cobranças em Atraso ({summary.delinquent_students_list.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {summary.delinquent_students_list.length === 0 ? (
            <p className="py-12 text-center text-sm text-emerald-700 font-medium">
              Nenhum aluno inadimplente no momento!
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Aluno</TableHead>
                  <TableHead>Responsável Financeiro</TableHead>
                  <TableHead>Contato (WhatsApp / E-mail)</TableHead>
                  <TableHead>Atraso mais antigo</TableHead>
                  <TableHead className="text-right">Cobranças</TableHead>
                  <TableHead className="text-right">Total Vencido</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.delinquent_students_list.map((p) => (
                  <TableRow key={p.student_id}>
                    <TableCell className="font-medium">
                      <Link href={`/admin/alunos/${p.student_id}`} className="hover:underline">
                        {p.student_name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs">{p.guardian_name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <div>{p.guardian_whatsapp || "—"}</div>
                      <div>{p.guardian_email || ""}</div>
                    </TableCell>
                    <TableCell className="text-xs text-red-700 font-medium">
                      {formatDateBR(p.oldest_overdue_date)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge variant="destructive">{p.overdue_charges_count}</Badge>
                    </TableCell>
                    <TableCell className="text-right font-bold text-red-700 tabular-nums">
                      {formatCents(p.overdue_amount_cents)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/admin/alunos/${p.student_id}`}>
                          Ficha
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
