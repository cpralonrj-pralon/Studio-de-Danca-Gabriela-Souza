"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  resolvePendingCmsItemAction,
  saveCmsPublicationSettingsAction,
  triggerWebsiteCacheRevalidationAction,
  updateCollaboratorCmsPermissionsAction,
} from "@/actions/cms-governance.actions";
import {
  CMS_COLLABORATOR_PRESETS,
  CMS_PERMISSION_LABELS,
  CMS_PERMISSIONS,
  type CmsPermission,
} from "@/lib/cms/permissions";
import { formatDateTimeBR, USER_ROLE_LABELS } from "@/lib/formatters";
import type { WebsitePublicationLog } from "@/types/cms";
import type { UserRole } from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface PendingApprovalItem {
  entityType: "home_section" | "page" | "post";
  entityId: string;
  title: string;
  updatedAt: string;
}

export interface StaffCmsPermissionRow {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  effectivePermissions: Record<CmsPermission, boolean>;
}

const ENTITY_TYPE_PT: Record<PendingApprovalItem["entityType"], string> = {
  home_section: "Bloco da Home",
  page: "Página Institucional",
  post: "Artigo do Blog",
};

export function PublicationGovernanceManager({
  initialRequireApproval,
  pendingItems,
  recentLogs,
  staffList,
  myPermissions,
  isAdmin,
  canApprove,
  canPublish,
}: {
  initialRequireApproval: boolean;
  pendingItems: PendingApprovalItem[];
  recentLogs: WebsitePublicationLog[];
  staffList: StaffCmsPermissionRow[];
  myPermissions: Record<CmsPermission, boolean>;
  isAdmin: boolean;
  canApprove: boolean;
  canPublish: boolean;
}) {
  const router = useRouter();
  const [requireApproval, setRequireApproval] = useState(initialRequireApproval);
  const [selectedStaffId, setSelectedStaffId] = useState<string>(staffList[0]?.id ?? "");
  const [staffGrants, setStaffGrants] = useState<Record<string, Record<CmsPermission, boolean>>>(
    () =>
      Object.fromEntries(staffList.map((u) => [u.id, { ...u.effectivePermissions }]))
  );
  const [isPending, startTransition] = useTransition();

  const selectedStaff = staffList.find((s) => s.id === selectedStaffId) ?? null;
  const activeGrants = selectedStaff ? staffGrants[selectedStaff.id] : null;

  function handleToggleApprovalPolicy(next: boolean) {
    setRequireApproval(next);
    startTransition(async () => {
      const res = await saveCmsPublicationSettingsAction({
        require_approval_to_publish: next,
      });
      if (!res.ok) {
        setRequireApproval(!next);
        toast.error(res.error);
        return;
      }
      toast.success(
        next
          ? "Aprovação obrigatória ativada: editores enviarão para revisão antes de ir ao ar."
          : "Publicação direta ativada para colaboradores com permissão website.publish."
      );
      router.refresh();
    });
  }

  function handleResolvePending(
    item: PendingApprovalItem,
    decision: "approve_and_publish" | "return_to_draft"
  ) {
    startTransition(async () => {
      const res = await resolvePendingCmsItemAction({
        entityType: item.entityType,
        entityId: item.entityId,
        decision,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        decision === "approve_and_publish"
          ? `"${item.title}" aprovado e publicado no site sem deploy!`
          : `"${item.title}" devolvido para rascunho.`
      );
      router.refresh();
    });
  }

  function handleRevalidateCache() {
    startTransition(async () => {
      const res = await triggerWebsiteCacheRevalidationAction();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Cache público revalidado com sucesso!");
    });
  }

  function applyPresetToSelected(presetKey: keyof typeof CMS_COLLABORATOR_PRESETS) {
    if (!selectedStaff) return;
    const preset = CMS_COLLABORATOR_PRESETS[presetKey];
    const nextMap = Object.fromEntries(
      CMS_PERMISSIONS.map((perm) => [perm, preset.permissions.includes(perm)])
    ) as Record<CmsPermission, boolean>;

    setStaffGrants((prev) => ({ ...prev, [selectedStaff.id]: nextMap }));
  }

  function handleSaveStaffPermissions() {
    if (!selectedStaff || !activeGrants) return;
    startTransition(async () => {
      const res = await updateCollaboratorCmsPermissionsAction({
        target_user_id: selectedStaff.id,
        grants: activeGrants,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        `Permissões CMS de ${selectedStaff.full_name} atualizadas (aplicadas no backend e RLS)!`
      );
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {/* Fluxo de Publicação e Cache */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Fluxo de Publicação &amp; Revalidação</CardTitle>
              <CardDescription className="text-xs">
                Defina se colaboradores podem publicar diretamente ou precisam de aprovação prévia.
                Nenhuma publicação exige novo deploy.
              </CardDescription>
            </div>
            {canPublish && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={handleRevalidateCache}
              >
                {isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Revalidar cache público
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between rounded-lg border bg-blue-50/40 p-4">
            <div className="space-y-0.5 pr-4">
              <p className="text-sm font-semibold text-[#0b2454]">
                Exigir aprovação antes da publicação
              </p>
              <p className="text-xs text-muted-foreground">
                Quando ativado, somente Gestores com permissão <code>website.approve</code> e
                Administradores publicam diretamente; Editores enviam para a fila de aprovação
                abaixo.
              </p>
            </div>
            <Switch
              checked={requireApproval}
              disabled={!canApprove || isPending}
              onCheckedChange={handleToggleApprovalPolicy}
            />
          </div>
        </CardContent>
      </Card>

      {/* Fila de Aprovação */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Fila de Aprovação ({pendingItems.length})
          </CardTitle>
          <CardDescription className="text-xs">
            Conteúdos enviados por colaboradores aguardando revisão para ir ao ar.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pendingItems.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Nenhum conteúdo aguardando aprovação no momento.
            </p>
          ) : (
            <div className="space-y-2.5">
              {pendingItems.map((item) => (
                <div
                  key={`${item.entityType}-${item.entityId}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-amber-50/30 p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px]">
                        {ENTITY_TYPE_PT[item.entityType]}
                      </Badge>
                      <span className="text-sm font-semibold text-[#0b2454]">{item.title}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Enviado em {formatDateTimeBR(item.updatedAt)}
                    </p>
                  </div>

                  {canApprove && (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() => handleResolvePending(item, "return_to_draft")}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Devolver p/ rascunho
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isPending}
                        onClick={() => handleResolvePending(item, "approve_and_publish")}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Aprovar e Publicar
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Matriz de Permissões por Colaborador (Somente Administrador) */}
      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-primary" />
              Permissões do Website por Colaborador (Admin)
            </CardTitle>
            <CardDescription className="text-xs">
              Defina quem pode editar, publicar ou aprovar conteúdos do site sem conceder acesso ao
              Financeiro ou dados pessoais de alunos.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {staffList.length === 0 ? (
              <p className="py-4 text-xs text-muted-foreground">
                Nenhum colaborador não-administrador cadastrado nesta escola ainda.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-[260px] flex-1 max-w-md space-y-1.5">
                    <Label className="text-xs">Colaborador</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                      value={selectedStaffId}
                      onChange={(e) => setSelectedStaffId(e.target.value)}
                    >
                      {staffList.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name} ({USER_ROLE_LABELS[u.role]}) — {u.email}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">Aplicar perfil:</span>
                    {(
                      Object.keys(CMS_COLLABORATOR_PRESETS) as Array<
                        keyof typeof CMS_COLLABORATOR_PRESETS
                      >
                    ).map((key) => (
                      <Button
                        key={key}
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => applyPresetToSelected(key)}
                      >
                        {CMS_COLLABORATOR_PRESETS[key].name}
                      </Button>
                    ))}
                  </div>
                </div>

                {selectedStaff && activeGrants && (
                  <div className="space-y-4">
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {CMS_PERMISSIONS.map((perm) => (
                        <div
                          key={perm}
                          className="flex items-center justify-between rounded-lg border px-3 py-2.5"
                        >
                          <div className="pr-3">
                            <p className="text-xs font-semibold">
                              {CMS_PERMISSION_LABELS[perm].label}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {CMS_PERMISSION_LABELS[perm].description}
                            </p>
                          </div>
                          <Switch
                            checked={Boolean(activeGrants[perm])}
                            onCheckedChange={(checked) =>
                              setStaffGrants((prev) => ({
                                ...prev,
                                [selectedStaff.id]: {
                                  ...prev[selectedStaff.id],
                                  [perm]: checked,
                                },
                              }))
                            }
                          />
                        </div>
                      ))}
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      disabled={isPending}
                      onClick={handleSaveStaffPermissions}
                    >
                      {isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      Salvar permissões de {selectedStaff.full_name}
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Suas Permissões Ativas */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Suas Permissões Ativas no CMS
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {CMS_PERMISSIONS.map((perm) => (
            <div
              key={perm}
              className="flex items-center justify-between rounded-md border px-3 py-2 text-xs"
            >
              <div>
                <p className="font-semibold">{CMS_PERMISSION_LABELS[perm].label}</p>
                <p className="font-mono text-[10px] text-muted-foreground">{perm}</p>
              </div>
              <Badge variant={myPermissions[perm] ? "success" : "secondary"}>
                {myPermissions[perm] ? "Ativa" : "Bloqueada"}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Logs de Publicação */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Logs de Publicação e Aprovação</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {recentLogs.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              Nenhuma publicação registrada ainda.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Conteúdo</TableHead>
                  <TableHead>Ação</TableHead>
                  <TableHead>Usuário</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentLogs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTimeBR(log.created_at)}
                    </TableCell>
                    <TableCell className="text-xs font-semibold">{log.entity_title}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px]">
                        {log.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{log.actor_name ?? "Sistema"}</TableCell>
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
