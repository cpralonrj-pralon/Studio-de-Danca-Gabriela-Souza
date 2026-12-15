"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import {
  createStaffUserAction,
  resetUserPasswordAction,
  sendUserPasswordResetEmailAction,
  updateSchoolSettingsAction,
  updateUserAccessAction,
} from "@/actions/settings.actions";
import { formatDateTimeBR, USER_ROLE_LABELS } from "@/lib/formatters";
import type { AuditLog, School, SchoolSettings, UserProfile, UserRole } from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function SettingsPanel({
  school,
  settings,
  users,
  currentUserId,
  auditLogs,
}: {
  school: School;
  settings?: SchoolSettings;
  users: UserProfile[];
  currentUserId: string;
  auditLogs: AuditLog[];
}) {
  const router = useRouter();
  const [schoolForm, setSchoolForm] = useState({
    name: school.name,
    system_name: school.system_name,
    document: school.document ?? "",
    phone: school.phone ?? "",
    email: school.email ?? "",
    receipt_footer: school.receipt_footer ?? "",
    primary_color: settings?.primary_color ?? "#6D2842",
    accent_color: settings?.accent_color ?? "#B8956A",
    lgpd_dpo_email: settings?.lgpd_dpo_email ?? "",
  });
  const [savingSchool, setSavingSchool] = useState(false);

  const [newUserOpen, setNewUserOpen] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    full_name: "",
    email: "",
    password: "",
    role: "secretary" as UserRole,
  });
  const [savingUser, setSavingUser] = useState(false);

  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [sendingResetEmail, setSendingResetEmail] = useState(false);

  async function handleSaveSchool(e: React.FormEvent) {
    e.preventDefault();
    setSavingSchool(true);
    const res = await updateSchoolSettingsAction(schoolForm);
    setSavingSchool(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao salvar configurações.");
      return;
    }
    toast.success("Configurações da escola e do sistema atualizadas.");
    router.refresh();
  }

  async function handleCreateUser() {
    setSavingUser(true);
    const res = await createStaffUserAction(newUserForm);
    setSavingUser(false);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao criar usuário.");
      return;
    }
    toast.success("Usuário criado com sucesso.");
    setNewUserOpen(false);
    setNewUserForm({ full_name: "", email: "", password: "", role: "operator" });
    router.refresh();
  }

  async function handleToggleUser(u: UserProfile, nextRole: UserRole, nextActive: boolean) {
    const res = await updateUserAccessAction(u.id, nextRole, nextActive);
    if (!res.success) {
      toast.error(res.error ?? "Erro ao atualizar permissões.");
      return;
    }
    toast.success(`Permissões de ${u.full_name} atualizadas.`);
    router.refresh();
  }

  function openResetDialog(u: UserProfile) {
    setResetTarget(u);
    setResetPassword("");
    setResetPasswordConfirm("");
    setShowResetPassword(false);
  }

  function generateTempPassword() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
    const arr = new Uint32Array(12);
    crypto.getRandomValues(arr);
    const pwd = Array.from(arr, (n) => chars[n % chars.length]).join("");
    setResetPassword(pwd);
    setResetPasswordConfirm(pwd);
    setShowResetPassword(true);
  }

  async function handleCopyTempPassword() {
    if (!resetPassword) return;
    try {
      await navigator.clipboard.writeText(resetPassword);
      toast.success("Senha copiada para a área de transferência.");
    } catch {
      toast.error("Não foi possível copiar automaticamente.");
    }
  }

  async function handleConfirmPasswordReset(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPassword.length < 8) {
      toast.error("A nova senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (resetPassword !== resetPasswordConfirm) {
      toast.error("A confirmação da senha não confere.");
      return;
    }

    setResettingPassword(true);
    const res = await resetUserPasswordAction({
      target_user_id: resetTarget.id,
      new_password: resetPassword,
    });
    setResettingPassword(false);

    if (!res.success) {
      toast.error(res.error ?? "Erro ao redefinir senha.");
      return;
    }
    toast.success(`Senha redefinida com sucesso para ${res.data?.email ?? resetTarget.email}!`);
    setResetTarget(null);
    router.refresh();
  }

  async function handleSendResetEmail() {
    if (!resetTarget) return;
    setSendingResetEmail(true);
    const res = await sendUserPasswordResetEmailAction(resetTarget.id);
    setSendingResetEmail(false);
    if (!res.success) {
      toast.error(res.error ?? "Não foi possível enviar o link por e-mail.");
      return;
    }
    toast.success(`Link de redefinição enviado para ${res.data?.email ?? resetTarget.email}.`);
    setResetTarget(null);
    router.refresh();
  }

  return (
    <Tabs defaultValue="school" className="space-y-4">
      <TabsList>
        <TabsTrigger value="school">Escola e Identidade</TabsTrigger>
        <TabsTrigger value="users">Usuários e Perfis ({users.length})</TabsTrigger>
        <TabsTrigger value="audit">Logs de Auditoria</TabsTrigger>
      </TabsList>

      <TabsContent value="school">
        <Card>
          <CardHeader>
            <CardTitle>Dados da Escola e Nome do Sistema</CardTitle>
            <CardDescription>
              Personalize o nome exibido na interface (padrão: BalletTicket) e as informações que
              aparecem nos comprovantes de venda.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveSchool} className="space-y-4 max-w-2xl">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="system_name">Nome do sistema *</Label>
                  <Input
                    id="system_name"
                    value={schoolForm.system_name}
                    onChange={(e) =>
                      setSchoolForm((f) => ({ ...f, system_name: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="school_name">Nome da escola de balé *</Label>
                  <Input
                    id="school_name"
                    value={schoolForm.name}
                    onChange={(e) => setSchoolForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>CNPJ / CPF</Label>
                  <Input
                    value={schoolForm.document}
                    onChange={(e) => setSchoolForm((f) => ({ ...f, document: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Telefone</Label>
                  <Input
                    value={schoolForm.phone}
                    onChange={(e) => setSchoolForm((f) => ({ ...f, phone: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>E-mail</Label>
                  <Input
                    type="email"
                    value={schoolForm.email}
                    onChange={(e) => setSchoolForm((f) => ({ ...f, email: e.target.value }))}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Mensagem de rodapé no comprovante</Label>
                <Textarea
                  value={schoolForm.receipt_footer}
                  onChange={(e) =>
                    setSchoolForm((f) => ({ ...f, receipt_footer: e.target.value }))
                  }
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3 pt-2 border-t border-border">
                <div className="space-y-1.5">
                  <Label htmlFor="primary_color">Cor primária da escola</Label>
                  <div className="flex items-center gap-2">
                    <input
                      id="primary_color"
                      type="color"
                      value={schoolForm.primary_color}
                      onChange={(e) =>
                        setSchoolForm((f) => ({ ...f, primary_color: e.target.value }))
                      }
                      className="h-9 w-12 cursor-pointer rounded border border-input bg-card p-1"
                    />
                    <Input
                      value={schoolForm.primary_color}
                      onChange={(e) =>
                        setSchoolForm((f) => ({ ...f, primary_color: e.target.value }))
                      }
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="accent_color">Cor de destaque</Label>
                  <div className="flex items-center gap-2">
                    <input
                      id="accent_color"
                      type="color"
                      value={schoolForm.accent_color}
                      onChange={(e) =>
                        setSchoolForm((f) => ({ ...f, accent_color: e.target.value }))
                      }
                      className="h-9 w-12 cursor-pointer rounded border border-input bg-card p-1"
                    />
                    <Input
                      value={schoolForm.accent_color}
                      onChange={(e) =>
                        setSchoolForm((f) => ({ ...f, accent_color: e.target.value }))
                      }
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lgpd_dpo_email">E-mail Encarregado LGPD (DPO)</Label>
                  <Input
                    id="lgpd_dpo_email"
                    type="email"
                    placeholder="privacidade@escola.com.br"
                    value={schoolForm.lgpd_dpo_email}
                    onChange={(e) =>
                      setSchoolForm((f) => ({ ...f, lgpd_dpo_email: e.target.value }))
                    }
                  />
                </div>
              </div>

              <Button type="submit" disabled={savingSchool}>
                {savingSchool ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Salvar configurações
              </Button>
            </form>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="users">
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-primary" />
                Usuários e Controle de Acesso
              </CardTitle>
              <CardDescription>
                Perfis V2: Administrador, Secretaria, Financeiro, Professor, Comunicação,
                Responsável (Portal) e Operador (legado bilheteria).
              </CardDescription>
            </div>

            <Dialog open={newUserOpen} onOpenChange={setNewUserOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4" />
                  Novo Usuário
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Cadastrar Usuário</DialogTitle>
                  <DialogDescription>
                    Cria conta no Supabase Auth e vincula imediatamente ao perfil escolhido.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label>Nome completo *</Label>
                    <Input
                      value={newUserForm.full_name}
                      onChange={(e) =>
                        setNewUserForm((f) => ({ ...f, full_name: e.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>E-mail *</Label>
                    <Input
                      type="email"
                      value={newUserForm.email}
                      onChange={(e) => setNewUserForm((f) => ({ ...f, email: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Senha inicial *</Label>
                    <Input
                      type="password"
                      value={newUserForm.password}
                      onChange={(e) =>
                        setNewUserForm((f) => ({ ...f, password: e.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Perfil de acesso *</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                      value={newUserForm.role}
                      onChange={(e) =>
                        setNewUserForm((f) => ({ ...f, role: e.target.value as UserRole }))
                      }
                    >
                      <option value="secretary">{USER_ROLE_LABELS.secretary}</option>
                      <option value="finance">{USER_ROLE_LABELS.finance}</option>
                      <option value="teacher">{USER_ROLE_LABELS.teacher}</option>
                      <option value="communication">{USER_ROLE_LABELS.communication}</option>
                      <option value="guardian">{USER_ROLE_LABELS.guardian}</option>
                      <option value="operator">{USER_ROLE_LABELS.operator}</option>
                      <option value="admin">{USER_ROLE_LABELS.admin}</option>
                    </select>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setNewUserOpen(false)}>
                    Cancelar
                  </Button>
                  <Button onClick={handleCreateUser} disabled={savingUser}>
                    {savingUser && <Loader2 className="h-4 w-4 animate-spin" />}
                    Criar usuário
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>E-mail</TableHead>
                  <TableHead>Perfil</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => {
                  const isSelf = u.id === currentUserId;
                  return (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium">
                        {u.full_name} {isSelf && <Badge variant="outline">Você</Badge>}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{u.email}</TableCell>
                      <TableCell>
                        <select
                          disabled={isSelf}
                          className="h-8 rounded-md border border-input bg-card px-2 text-xs"
                          value={u.role}
                          onChange={(e) =>
                            handleToggleUser(u, e.target.value as UserRole, u.is_active)
                          }
                        >
                          <option value="admin">{USER_ROLE_LABELS.admin}</option>
                          <option value="secretary">{USER_ROLE_LABELS.secretary}</option>
                          <option value="finance">{USER_ROLE_LABELS.finance}</option>
                          <option value="teacher">{USER_ROLE_LABELS.teacher}</option>
                          <option value="communication">{USER_ROLE_LABELS.communication}</option>
                          <option value="guardian">{USER_ROLE_LABELS.guardian}</option>
                          <option value="operator">{USER_ROLE_LABELS.operator}</option>
                        </select>
                      </TableCell>
                      <TableCell>
                        <Badge variant={u.is_active ? "success" : "destructive"}>
                          {u.is_active ? "Ativo" : "Inativo"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openResetDialog(u)}
                            className="border-blue-200 text-[#1d4ed8] hover:bg-blue-50"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            Resetar senha
                          </Button>
                          {!isSelf && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleToggleUser(u, u.role, !u.is_active)}
                            >
                              {u.is_active ? "Desativar" : "Reativar"}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Dialog open={Boolean(resetTarget)} onOpenChange={(open) => !open && setResetTarget(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-[#0b2454]">
                <KeyRound className="h-4 w-4 text-[#1d4ed8]" />
                Resetar Senha do Usuário
              </DialogTitle>
              <DialogDescription>
                Defina uma nova senha imediata para{" "}
                <strong>{resetTarget?.full_name}</strong> ({resetTarget?.email}) ou envie um link
                de redefinição por e-mail.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleConfirmPasswordReset} className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="admin-reset-pwd">Nova senha *</Label>
                  <button
                    type="button"
                    onClick={generateTempPassword}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1d4ed8] hover:underline"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Gerar senha forte
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <div className="relative flex-1">
                    <Input
                      id="admin-reset-pwd"
                      type={showResetPassword ? "text" : "password"}
                      required
                      minLength={8}
                      maxLength={72}
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres"
                      className="pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={showResetPassword ? "Ocultar senha" : "Mostrar senha"}
                    >
                      {showResetPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {resetPassword && (
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      onClick={handleCopyTempPassword}
                      title="Copiar senha"
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-reset-pwd-confirm">Confirmar nova senha *</Label>
                <Input
                  id="admin-reset-pwd-confirm"
                  type={showResetPassword ? "text" : "password"}
                  required
                  minLength={8}
                  maxLength={72}
                  value={resetPasswordConfirm}
                  onChange={(e) => setResetPasswordConfirm(e.target.value)}
                  placeholder="Repita a nova senha"
                />
              </div>

              <DialogFooter className="flex-col gap-2 pt-2 sm:flex-row sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  disabled={sendingResetEmail || resettingPassword}
                  onClick={handleSendResetEmail}
                  className="text-xs"
                >
                  {sendingResetEmail ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Mail className="h-3.5 w-3.5" />
                  )}
                  Enviar link por e-mail
                </Button>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setResetTarget(null)}
                    disabled={resettingPassword}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    disabled={resettingPassword || sendingResetEmail}
                    className="bg-[#1d4ed8] text-white hover:bg-[#0b2454]"
                  >
                    {resettingPassword && <Loader2 className="h-4 w-4 animate-spin" />}
                    Salvar nova senha
                  </Button>
                </div>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </TabsContent>

      <TabsContent value="audit">
        <Card>
          <CardHeader>
            <CardTitle>Logs de Operações Críticas</CardTitle>
            <CardDescription>
              Últimos 50 eventos registrados automaticamente (vendas, cancelamentos, bloqueios e
              alterações de acesso).
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {auditLogs.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                Nenhum evento de auditoria registrado ainda.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data / Horário</TableHead>
                    <TableHead>Ação</TableHead>
                    <TableHead>Entidade</TableHead>
                    <TableHead>Detalhes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditLogs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="text-xs whitespace-nowrap">
                        {formatDateTimeBR(log.created_at)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{log.action}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {log.entity_type}
                      </TableCell>
                      <TableCell className="text-xs font-mono text-muted-foreground max-w-md truncate">
                        {log.new_data ? JSON.stringify(log.new_data) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
