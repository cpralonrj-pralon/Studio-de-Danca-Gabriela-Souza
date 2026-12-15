"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Edit3, KeyRound, Loader2, Plus, Search, Users } from "lucide-react";
import { toast } from "sonner";
import {
  provisionGuardianPortalAccessAction,
  upsertGuardianAction,
} from "@/actions/guardians.actions";
import { formatCpf } from "@/lib/school/formatters";
import type { GuardianListItem } from "@/lib/queries/school";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

export function GuardiansManager({
  guardians,
  canManage,
}: {
  guardians: GuardianListItem[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [portalTarget, setPortalTarget] = useState<GuardianListItem | null>(null);
  const [portalEmail, setPortalEmail] = useState("");
  const [portalPassword, setPortalPassword] = useState("");
  const [provisioning, setProvisioning] = useState(false);
  const [form, setForm] = useState({
    full_name: "",
    cpf: "",
    phone: "",
    whatsapp: "",
    email: "",
    address: "",
    notes: "",
  });

  const filtered = guardians.filter((g) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return (
      g.full_name.toLowerCase().includes(q) ||
      (digits.length >= 3 && (g.cpf ?? "").includes(digits)) ||
      (g.email ?? "").toLowerCase().includes(q) ||
      (g.whatsapp ?? "").toLowerCase().includes(q) ||
      g.linked_students.some((s) => s.student_name.toLowerCase().includes(q))
    );
  });

  function openCreate() {
    setEditingId(null);
    setForm({
      full_name: "",
      cpf: "",
      phone: "",
      whatsapp: "",
      email: "",
      address: "",
      notes: "",
    });
    setDialogOpen(true);
  }

  function openEdit(g: GuardianListItem) {
    setEditingId(g.id);
    setForm({
      full_name: g.full_name,
      cpf: g.cpf ?? "",
      phone: g.phone ?? "",
      whatsapp: g.whatsapp ?? "",
      email: g.email ?? "",
      address: g.address ?? "",
      notes: g.notes ?? "",
    });
    setDialogOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await upsertGuardianAction(form, editingId ?? undefined);
    setSaving(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar responsável.");
      return;
    }
    toast.success(editingId ? "Responsável atualizado." : "Responsável cadastrado.");
    setDialogOpen(false);
    router.refresh();
  }

  function openPortalDialog(g: GuardianListItem) {
    setPortalTarget(g);
    setPortalEmail(g.email ?? "");
    setPortalPassword("");
  }

  async function handleProvisionPortal(e: React.FormEvent) {
    e.preventDefault();
    if (!portalTarget) return;
    setProvisioning(true);
    const res = await provisionGuardianPortalAccessAction({
      guardian_id: portalTarget.id,
      email: portalEmail,
      password: portalPassword,
    });
    setProvisioning(false);
    if (!res.success) {
      toast.error(res.error ?? "Não foi possível ativar o acesso ao Portal.");
      return;
    }
    toast.success(
      res.data?.mode === "linked_existing"
        ? `Conta existente (${res.data.email}) vinculada ao Portal do Responsável!`
        : `Acesso ao Portal criado e vinculado para ${res.data?.email}!`
    );
    setPortalTarget(null);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar responsável por nome, CPF, e-mail ou aluno vinculado..."
            className="pl-8"
          />
        </div>

        {canManage && (
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Novo Responsável
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center space-y-2">
              <Users className="h-9 w-9 text-muted-foreground/50" />
              <p className="text-sm font-medium">Nenhum responsável encontrado</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Responsável</TableHead>
                  <TableHead>CPF</TableHead>
                  <TableHead>Contato</TableHead>
                  <TableHead>Alunos Vinculados</TableHead>
                  <TableHead>Portal</TableHead>
                  {canManage && <TableHead className="text-right">Ações</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((g) => (
                  <TableRow key={g.id}>
                    <TableCell className="font-medium">{g.full_name}</TableCell>
                    <TableCell className="text-xs font-mono">{formatCpf(g.cpf)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <div>{g.whatsapp || g.phone || "—"}</div>
                      <div>{g.email || ""}</div>
                    </TableCell>
                    <TableCell>
                      {g.linked_students.length === 0 ? (
                        <span className="text-xs text-muted-foreground">Sem vínculos</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {g.linked_students.map((st) => (
                            <Link key={st.student_id} href={`/admin/alunos/${st.student_id}`}>
                              <Badge variant="outline" className="hover:bg-secondary">
                                {st.student_name} ({st.relationship})
                                {st.is_financial_guardian ? " · Fin." : ""}
                              </Badge>
                            </Link>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      {g.user_id ? (
                        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-emerald-200">
                          <CheckCircle2 className="mr-1 h-3 w-3" />
                          Ativo
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-slate-500">
                          Sem acesso
                        </Badge>
                      )}
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!g.user_id && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openPortalDialog(g)}
                              className="border-blue-200 text-[#1d4ed8] hover:bg-blue-50"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Acesso Portal
                            </Button>
                          )}
                          <Button variant="outline" size="sm" onClick={() => openEdit(g)}>
                            <Edit3 className="h-3.5 w-3.5" />
                            Editar
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "Editar Responsável" : "Cadastrar Responsável"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3">
            <div className="space-y-1">
              <Label>Nome completo *</Label>
              <Input
                required
                value={form.full_name}
                onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>CPF</Label>
                <Input
                  value={form.cpf}
                  onChange={(e) => setForm((f) => ({ ...f, cpf: e.target.value }))}
                  placeholder="000.000.000-00"
                />
              </div>
              <div className="space-y-1">
                <Label>WhatsApp</Label>
                <Input
                  value={form.whatsapp}
                  onChange={(e) => setForm((f) => ({ ...f, whatsapp: e.target.value }))}
                  placeholder="(21) 99999-9999"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Telefone</Label>
                <Input
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label>E-mail</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Endereço</Label>
              <Input
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Observações</Label>
              <Textarea
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(portalTarget)} onOpenChange={(open) => !open && setPortalTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Criar / Vincular Acesso ao Portal</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleProvisionPortal} className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Ative o acesso ao <strong>Portal do Responsável</strong> para{" "}
              <strong>{portalTarget?.full_name}</strong>. Se já existir um login com este e-mail,
              ele será vinculado automaticamente; caso contrário, uma nova conta será criada com a
              senha inicial informada.
            </p>
            <div className="space-y-1">
              <Label>E-mail de acesso *</Label>
              <Input
                type="email"
                required
                value={portalEmail}
                onChange={(e) => setPortalEmail(e.target.value)}
                placeholder="responsavel@email.com"
              />
            </div>
            <div className="space-y-1">
              <Label>Senha inicial (obrigatória apenas para nova conta)</Label>
              <Input
                type="password"
                minLength={8}
                value={portalPassword}
                onChange={(e) => setPortalPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres (deixe vazio se já tem login)"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPortalTarget(null)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={provisioning}
                className="bg-[#1d4ed8] text-white hover:bg-[#0b2454]"
              >
                {provisioning && <Loader2 className="h-4 w-4 animate-spin" />}
                Ativar Acesso ao Portal
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
