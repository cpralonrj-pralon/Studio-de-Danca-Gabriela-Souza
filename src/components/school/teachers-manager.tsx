"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Edit3, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { upsertTeacherAction } from "@/actions/classes.actions";
import type { TeacherRecord } from "@/types/school";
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

export function TeachersManager({
  teachers,
  teacherUsers,
  classCountByTeacher,
  canManage,
}: {
  teachers: TeacherRecord[];
  teacherUsers: Array<{ id: string; full_name: string; email: string }>;
  classCountByTeacher: Record<string, number>;
  canManage: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    full_name: "",
    cpf: "",
    phone: "",
    email: "",
    specialtiesText: "",
    bio: "",
    is_active: true,
    user_id: "",
  });

  function openCreate() {
    setEditingId(null);
    setForm({
      full_name: "",
      cpf: "",
      phone: "",
      email: "",
      specialtiesText: "Ballet Clássico, Jazz",
      bio: "",
      is_active: true,
      user_id: "",
    });
    setOpen(true);
  }

  function openEdit(t: TeacherRecord) {
    setEditingId(t.id);
    setForm({
      full_name: t.full_name,
      cpf: t.cpf ?? "",
      phone: t.phone ?? "",
      email: t.email ?? "",
      specialtiesText: (t.specialties ?? []).join(", "),
      bio: t.bio ?? "",
      is_active: t.is_active,
      user_id: t.user_id ?? "",
    });
    setOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const specialties = form.specialtiesText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await upsertTeacherAction(
      {
        full_name: form.full_name,
        cpf: form.cpf || null,
        phone: form.phone || null,
        email: form.email || null,
        specialties,
        bio: form.bio || null,
        is_active: form.is_active,
        user_id: form.user_id || null,
      },
      editingId ?? undefined
    );
    setSaving(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar professor.");
      return;
    }
    toast.success(editingId ? "Professor atualizado." : "Professor cadastrado.");
    setOpen(false);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex justify-end">
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Novo Professor
          </Button>
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {teachers.length === 0 ? (
            <p className="py-14 text-center text-sm text-muted-foreground">
              Nenhum professor cadastrado ainda.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Professor</TableHead>
                  <TableHead>Especialidades</TableHead>
                  <TableHead>Contato</TableHead>
                  <TableHead>Acesso ao Sistema</TableHead>
                  <TableHead className="text-right">Turmas</TableHead>
                  <TableHead>Status</TableHead>
                  {canManage && <TableHead className="text-right">Ações</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {teachers.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">{t.full_name}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {(t.specialties ?? []).map((sp) => (
                          <Badge key={sp} variant="outline">
                            {sp}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <div>{t.phone || "—"}</div>
                      <div>{t.email || ""}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      {t.user_id ? (
                        <Badge variant="success">Vinculado (RLS ativo)</Badge>
                      ) : (
                        <span className="text-muted-foreground">Sem login vinculado</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs font-semibold">
                      {classCountByTeacher[t.id] ?? 0}
                    </TableCell>
                    <TableCell>
                      <Badge variant={t.is_active ? "success" : "secondary"}>
                        {t.is_active ? "Ativo" : "Inativo"}
                      </Badge>
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" onClick={() => openEdit(t)}>
                          <Edit3 className="h-3.5 w-3.5" />
                          Editar
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingId ? "Editar Professor" : "Cadastrar Professor"}</DialogTitle>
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
              <Label>Especialidades (separadas por vírgula)</Label>
              <Input
                value={form.specialtiesText}
                onChange={(e) => setForm((f) => ({ ...f, specialtiesText: e.target.value }))}
                placeholder="Ballet Clássico, Ballet Baby, Jazz"
              />
            </div>

            <div className="space-y-1">
              <Label>Vincular conta de usuário (perfil Professor)</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                value={form.user_id}
                onChange={(e) => setForm((f) => ({ ...f, user_id: e.target.value }))}
              >
                <option value="">Sem vínculo de login</option>
                {teacherUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name} ({u.email})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-muted-foreground">
                Ao vincular o login, o professor acessa apenas suas próprias turmas e chamadas via
                RLS.
              </p>
            </div>

            <div className="space-y-1">
              <Label>Mini biografia / Formação</Label>
              <Textarea
                value={form.bio}
                onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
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
    </div>
  );
}
