"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  CornerDownRight,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteNavigationItemAction,
  reorderNavigationItemsAction,
  saveNavigationItemAction,
  toggleNavigationVisibilityAction,
} from "@/actions/cms-navigation.actions";
import { buildNavigationTree } from "@/lib/cms/media-and-nav";
import type { WebsiteNavigationItem } from "@/types/cms";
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
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

export interface NavShortcutOption {
  label: string;
  href: string;
}

export function NavigationManager({
  initialItems,
  pageShortcuts,
  canManage,
}: {
  initialItems: WebsiteNavigationItem[];
  pageShortcuts: NavShortcutOption[];
  canManage: boolean;
}) {
  const [items, setItems] = useState<WebsiteNavigationItem[]>(initialItems);
  const [location, setLocation] = useState<"header" | "footer">("header");

  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [href, setHref] = useState("/site");
  const [parentId, setParentId] = useState<string>("");
  const [openInNewTab, setOpenInNewTab] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<WebsiteNavigationItem | null>(null);

  const [isPending, startTransition] = useTransition();

  const tree = useMemo(() => buildNavigationTree(items, location), [items, location]);
  const rootOptions = useMemo(
    () =>
      items.filter(
        (i) => i.location === location && !i.parent_id && i.id !== editId
      ),
    [items, location, editId]
  );

  function openNewModal(defaultParentId = "") {
    setEditId(null);
    setLabel("");
    setHref("/site");
    setParentId(defaultParentId);
    setOpenInNewTab(false);
    setIsVisible(true);
    setModalOpen(true);
  }

  function openEditModal(item: WebsiteNavigationItem) {
    setEditId(item.id);
    setLabel(item.label);
    setHref(item.href);
    setParentId(item.parent_id ?? "");
    setOpenInNewTab(item.open_in_new_tab);
    setIsVisible(item.is_visible);
    setModalOpen(true);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveNavigationItemAction({
        id: editId,
        location,
        parent_id: parentId || null,
        label,
        href,
        is_external: href.startsWith("http://") || href.startsWith("https://"),
        open_in_new_tab: openInNewTab,
        is_visible: isVisible,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      setItems((prev) => {
        const exists = prev.some((i) => i.id === res.data.id);
        return exists
          ? prev.map((i) => (i.id === res.data.id ? res.data : i))
          : [...prev, res.data];
      });
      setModalOpen(false);
      toast.success("Menu atualizado no site público!");
    });
  }

  function handleToggleVisible(item: WebsiteNavigationItem) {
    const next = !item.is_visible;
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, is_visible: next } : i)));
    startTransition(async () => {
      const res = await toggleNavigationVisibilityAction(item.id, next);
      if (!res.ok) {
        toast.error(res.error);
        setItems((prev) =>
          prev.map((i) => (i.id === item.id ? { ...i, is_visible: item.is_visible } : i))
        );
        return;
      }
      toast.success(next ? "Item visível no menu." : "Item ocultado do menu.");
    });
  }

  function handleMoveSibling(list: WebsiteNavigationItem[], idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const reordered = [...list];
    [reordered[idx], reordered[target]] = [reordered[target], reordered[idx]];

    const orderMap = new Map(reordered.map((it, i) => [it.id, (i + 1) * 10]));
    setItems((prev) =>
      prev.map((it) =>
        orderMap.has(it.id) ? { ...it, display_order: orderMap.get(it.id)! } : it
      )
    );

    startTransition(async () => {
      const res = await reorderNavigationItemsAction({
        ordered_ids: reordered.map((i) => i.id),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Ordem do menu salva!");
    });
  }

  function handleConfirmDelete() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    startTransition(async () => {
      const res = await deleteNavigationItemAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setItems((prev) => prev.filter((i) => i.id !== id && i.parent_id !== id));
      setDeleteTarget(null);
      toast.success("Item removido do menu.");
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
          <Button
            type="button"
            size="sm"
            variant={location === "header" ? "default" : "ghost"}
            onClick={() => setLocation("header")}
          >
            Menu Principal (Topo)
          </Button>
          <Button
            type="button"
            size="sm"
            variant={location === "footer" ? "default" : "ghost"}
            onClick={() => setLocation("footer")}
          >
            Links do Rodapé
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/site" target="_blank">
              <ExternalLink className="h-3.5 w-3.5" />
              Ver site público
            </Link>
          </Button>
          {canManage && (
            <Button type="button" size="sm" onClick={() => openNewModal()}>
              <Plus className="h-4 w-4" />
              Adicionar link
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {location === "header" ? "Itens do Menu Principal" : "Itens do Rodapé"} ({tree.length}{" "}
            principais)
          </CardTitle>
          <CardDescription className="text-xs">
            Reordene, oculte ou crie submenus. Todas as alterações refletem automaticamente no
            desktop e no celular sem precisar de deploy.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-2.5">
          {tree.length === 0 ? (
            <p className="rounded-lg border border-dashed py-10 text-center text-xs text-muted-foreground">
              Nenhum link configurado para esta área ainda. Clique em &ldquo;Adicionar link&rdquo;
              para personalizar (enquanto vazio, o site utiliza os links padrão).
            </p>
          ) : (
            tree.map((node, idx) => (
              <div key={node.id} className="space-y-2 rounded-lg border bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className={`min-w-0 ${!node.is_visible ? "opacity-55" : ""}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#0b2454]">{node.label}</span>
                      <Badge variant={node.is_visible ? "success" : "secondary"} className="text-[10px]">
                        {node.is_visible ? "Visível" : "Oculto"}
                      </Badge>
                      {node.is_external && (
                        <Badge variant="outline" className="text-[10px]">
                          Externo
                        </Badge>
                      )}
                      {node.children.length > 0 && (
                        <Badge variant="outline" className="border-blue-200 text-[10px] text-blue-700">
                          {node.children.length} submenu(s)
                        </Badge>
                      )}
                    </div>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {node.href}
                    </p>
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap items-center gap-1">
                      {location === "header" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() => openNewModal(node.id)}
                        >
                          <Plus className="h-3 w-3" />
                          Submenu
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        disabled={isPending || idx === 0}
                        onClick={() => handleMoveSibling(tree, idx, -1)}
                        title="Mover para cima"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        disabled={isPending || idx === tree.length - 1}
                        onClick={() => handleMoveSibling(tree, idx, 1)}
                        title="Mover para baixo"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        disabled={isPending}
                        onClick={() => handleToggleVisible(node)}
                        title={node.is_visible ? "Ocultar" : "Exibir"}
                      >
                        {node.is_visible ? (
                          <Eye className="h-3.5 w-3.5 text-blue-700" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        onClick={() => openEditModal(node)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        onClick={() => setDeleteTarget(node)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  )}
                </div>

                {/* Submenus filhos */}
                {node.children.length > 0 && (
                  <div className="ml-4 space-y-1.5 border-l-2 border-blue-100 pl-3 pt-1">
                    {node.children.map((child, cIdx) => (
                      <div
                        key={child.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-blue-50/30 px-2.5 py-2"
                      >
                        <div className={`flex items-center gap-2 ${!child.is_visible ? "opacity-55" : ""}`}>
                          <CornerDownRight className="h-3.5 w-3.5 text-blue-600" />
                          <div>
                            <p className="text-xs font-semibold text-[#0b2454]">{child.label}</p>
                            <p className="font-mono text-[10px] text-muted-foreground">
                              {child.href}
                            </p>
                          </div>
                        </div>

                        {canManage && (
                          <div className="flex items-center gap-0.5">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              disabled={isPending || cIdx === 0}
                              onClick={() => handleMoveSibling(node.children, cIdx, -1)}
                            >
                              <ArrowUp className="h-3 w-3" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              disabled={isPending || cIdx === node.children.length - 1}
                              onClick={() => handleMoveSibling(node.children, cIdx, 1)}
                            >
                              <ArrowDown className="h-3 w-3" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={() => handleToggleVisible(child)}
                            >
                              {child.is_visible ? (
                                <Eye className="h-3 w-3 text-blue-700" />
                              ) : (
                                <EyeOff className="h-3 w-3 text-muted-foreground" />
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={() => openEditModal(child)}
                            >
                              <Edit3 className="h-3 w-3" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={() => setDeleteTarget(child)}
                            >
                              <Trash2 className="h-3 w-3 text-destructive" />
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Modal: Criar / Editar Item de Menu */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editId ? "Editar item de menu" : "Novo item de menu"}</DialogTitle>
            <DialogDescription>
              Escolha uma página interna do site ou informe um link externo (ex: Instagram).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Nome exibido no menu *</Label>
              <Input
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ex: Nossa Estrutura"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Atalho rápido (páginas do site)</Label>
              <div className="flex flex-wrap gap-1.5">
                {pageShortcuts.slice(0, 10).map((sc) => (
                  <Button
                    key={sc.href}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => {
                      setHref(sc.href);
                      if (!label.trim()) setLabel(sc.label);
                    }}
                  >
                    {sc.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Destino (URL interna ou externa) *</Label>
              <Input
                required
                value={href}
                onChange={(e) => setHref(e.target.value)}
                placeholder="/site/sobre ou https://instagram.com/..."
                className="font-mono text-xs"
              />
            </div>

            {location === "header" && rootOptions.length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs">Menu pai (opcional — para criar submenu)</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  value={parentId}
                  onChange={(e) => setParentId(e.target.value)}
                >
                  <option value="">Nenhum (item principal no topo)</option>
                  {rootOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      Dentro de: {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center justify-between">
              <Label className="text-xs">Abrir em nova aba</Label>
              <Switch checked={openInNewTab} onCheckedChange={setOpenInNewTab} />
            </div>

            <div className="flex items-center justify-between">
              <Label className="text-xs">Visível no website</Label>
              <Switch checked={isVisible} onCheckedChange={setIsVisible} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar item
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmar Exclusão */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remover item do menu?</DialogTitle>
            <DialogDescription>
              O item <strong>{deleteTarget?.label}</strong> (e eventuais submenus vinculados) será
              removido da navegação do website.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isPending}
              onClick={handleConfirmDelete}
            >
              Confirmar remoção
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
