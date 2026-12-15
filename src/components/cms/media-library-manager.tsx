"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Copy,
  Edit3,
  ImageIcon,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteMediaSafelyAction,
  updateMediaMetadataAction,
} from "@/actions/cms-media.actions";
import {
  formatFileSizeBytes,
  MEDIA_CATEGORIES,
} from "@/lib/cms/media-and-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface MediaLibraryRecord {
  id: string;
  title: string;
  alt_text: string | null;
  category: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  width: number | null;
  height: number | null;
  public_url: string;
  created_at: string;
  used_in: string[];
}

function readImageDimensions(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (!file.type.startsWith("image/")) {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve(null);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

function formatMimeShort(mime: string | null | undefined): string {
  if (!mime) return "IMG";
  if (mime.includes("jpeg")) return "JPG";
  if (mime.includes("png")) return "PNG";
  if (mime.includes("webp")) return "WebP";
  if (mime.includes("svg")) return "SVG";
  return mime.toUpperCase();
}

export function MediaLibraryManager({
  initialItems,
  canManage,
}: {
  initialItems: MediaLibraryRecord[];
  canManage: boolean;
}) {
  const router = useRouter();
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const [items, setItems] = useState<MediaLibraryRecord[]>(initialItems);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  // Upload modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadAlt, setUploadAlt] = useState("");
  const [uploadCategory, setUploadCategory] = useState("geral");
  const [uploading, setUploading] = useState(false);

  // Edit metadata modal
  const [editTarget, setEditTarget] = useState<MediaLibraryRecord | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editAlt, setEditAlt] = useState("");
  const [editCategory, setEditCategory] = useState("geral");

  // Replace file target
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);

  // Delete confirm modal
  const [deleteTarget, setDeleteTarget] = useState<MediaLibraryRecord | null>(null);

  const [isPending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== "all" && (item.category || "geral") !== categoryFilter) {
        return false;
      }
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !(item.alt_text ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, search, categoryFilter]);

  async function handleUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile) {
      toast.error("Selecione uma imagem para enviar.");
      return;
    }

    setUploading(true);
    try {
      const dims = await readImageDimensions(uploadFile);
      const fd = new FormData();
      fd.append("file", uploadFile);
      fd.append("folder", uploadCategory);
      fd.append("category", uploadCategory);
      fd.append("title", uploadTitle.trim() || uploadFile.name.replace(/\.[^.]+$/, ""));
      fd.append("alt_text", uploadAlt.trim() || uploadTitle.trim());
      if (dims?.width) fd.append("width", String(dims.width));
      if (dims?.height) fd.append("height", String(dims.height));

      const res = await fetch("/api/website/upload", { method: "POST", body: fd });
      const json = (await res.json()) as {
        ok?: boolean;
        mediaId?: string;
        publicUrl?: string;
        mimeType?: string;
        sizeBytes?: number;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.publicUrl) {
        toast.error(json.error ?? "Erro ao enviar imagem.");
        return;
      }

      const created: MediaLibraryRecord = {
        id: json.mediaId ?? `temp-${Date.now()}`,
        title: uploadTitle.trim() || uploadFile.name.replace(/\.[^.]+$/, ""),
        alt_text: uploadAlt.trim() || uploadTitle.trim() || null,
        category: uploadCategory,
        mime_type: json.mimeType ?? uploadFile.type,
        file_size_bytes: json.sizeBytes ?? uploadFile.size,
        width: dims?.width ?? null,
        height: dims?.height ?? null,
        public_url: json.publicUrl,
        created_at: new Date().toISOString(),
        used_in: [],
      };

      setItems((prev) => [created, ...prev]);
      setUploadOpen(false);
      setUploadFile(null);
      setUploadTitle("");
      setUploadAlt("");
      toast.success("Imagem adicionada à Biblioteca de Mídia!");
      router.refresh();
    } catch {
      toast.error("Erro de rede ao enviar imagem.");
    } finally {
      setUploading(false);
    }
  }

  async function handleReplaceFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const targetId = replaceTargetId;
    if (!file || !targetId) return;

    const currentItem = items.find((i) => i.id === targetId);
    setReplacingId(targetId);
    try {
      const dims = await readImageDimensions(file);
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", currentItem?.category || "geral");
      fd.append("category", currentItem?.category || "geral");
      fd.append("replace_media_id", targetId);
      if (dims?.width) fd.append("width", String(dims.width));
      if (dims?.height) fd.append("height", String(dims.height));

      const res = await fetch("/api/website/upload", { method: "POST", body: fd });
      const json = (await res.json()) as {
        ok?: boolean;
        publicUrl?: string;
        mimeType?: string;
        sizeBytes?: number;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.publicUrl) {
        toast.error(json.error ?? "Não foi possível substituir a imagem.");
        return;
      }

      setItems((prev) =>
        prev.map((m) =>
          m.id === targetId
            ? {
                ...m,
                public_url: json.publicUrl!,
                mime_type: json.mimeType ?? file.type,
                file_size_bytes: json.sizeBytes ?? file.size,
                width: dims?.width ?? m.width,
                height: dims?.height ?? m.height,
              }
            : m
        )
      );
      toast.success("Imagem substituída com sucesso!");
      router.refresh();
    } catch {
      toast.error("Erro de rede ao substituir imagem.");
    } finally {
      setReplacingId(null);
      setReplaceTargetId(null);
      if (replaceInputRef.current) replaceInputRef.current.value = "";
    }
  }

  function openEdit(item: MediaLibraryRecord) {
    setEditTarget(item);
    setEditTitle(item.title);
    setEditAlt(item.alt_text ?? "");
    setEditCategory(item.category || "geral");
  }

  function handleSaveMetadata(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    startTransition(async () => {
      const res = await updateMediaMetadataAction({
        id: editTarget.id,
        title: editTitle,
        alt_text: editAlt,
        category: editCategory,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setItems((prev) =>
        prev.map((m) =>
          m.id === editTarget.id
            ? { ...m, title: editTitle, alt_text: editAlt, category: editCategory }
            : m
        )
      );
      setEditTarget(null);
      toast.success("Metadados da imagem atualizados!");
    });
  }

  function handleConfirmDelete() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    startTransition(async () => {
      const res = await deleteMediaSafelyAction(id);
      if (!res.ok) {
        toast.error(res.error);
        setDeleteTarget(null);
        return;
      }
      setItems((prev) => prev.filter((m) => m.id !== id));
      setDeleteTarget(null);
      toast.success("Imagem removida da biblioteca e do Storage.");
    });
  }

  function copyUrl(url: string) {
    navigator.clipboard.writeText(url);
    toast.success("URL copiada para a área de transferência!");
  }

  return (
    <div className="space-y-5">
      {/* Input oculto para substituição de arquivo */}
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/svg+xml"
        className="hidden"
        onChange={handleReplaceFileChange}
      />

      {/* Barra de busca, filtros e upload */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar imagem por nome ou texto alternativo..."
                className="pl-9"
              />
            </div>

            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-[190px]">
                <SelectValue placeholder="Categoria" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as categorias ({items.length})</SelectItem>
                {MEDIA_CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {canManage && (
            <Button type="button" size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="h-4 w-4" />
              Enviar nova imagem
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Grade de Mídia */}
      {filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center text-sm text-muted-foreground">
            <ImageIcon className="h-10 w-10 opacity-40" />
            <p>Nenhuma imagem encontrada para este filtro.</p>
            {canManage && (
              <Button type="button" size="sm" variant="outline" onClick={() => setUploadOpen(true)}>
                <Upload className="h-4 w-4" />
                Enviar primeira imagem
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((item) => {
            const inUse = item.used_in.length > 0;
            const isReplacing = replacingId === item.id;
            return (
              <Card key={item.id} className="flex flex-col overflow-hidden">
                <div className="relative aspect-[16/10] w-full bg-slate-100">
                  <Image
                    src={item.public_url}
                    alt={item.alt_text || item.title}
                    fill
                    unoptimized
                    className="object-cover"
                  />
                  <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                    <Badge className="bg-[#0b2454]/85 text-[10px] text-white">
                      {formatMimeShort(item.mime_type)}
                    </Badge>
                    {inUse && (
                      <Badge
                        variant="success"
                        className="gap-1 text-[10px]"
                        title={`Em uso em: ${item.used_in.join(", ")}`}
                      >
                        <Link2 className="h-2.5 w-2.5" />
                        Em uso ({item.used_in.length})
                      </Badge>
                    )}
                  </div>
                </div>

                <CardContent className="flex flex-1 flex-col justify-between gap-3 p-3.5 text-xs">
                  <div className="space-y-1">
                    <p className="truncate font-semibold text-[#0b2454]" title={item.title}>
                      {item.title}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      Alt: {item.alt_text || "Não informado"}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px] text-muted-foreground">
                      <Badge variant="outline" className="text-[10px]">
                        {MEDIA_CATEGORIES.find((c) => c.value === item.category)?.label ??
                          item.category ??
                          "Geral"}
                      </Badge>
                      <span>{formatFileSizeBytes(item.file_size_bytes)}</span>
                      {item.width && item.height ? (
                        <span>
                          · {item.width}×{item.height}px
                        </span>
                      ) : null}
                    </div>
                    {inUse && (
                      <p className="line-clamp-2 pt-1 text-[10px] text-emerald-700">
                        Usada em: {item.used_in.join(" · ")}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 border-t pt-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => copyUrl(item.public_url)}
                    >
                      <Copy className="h-3 w-3" />
                      URL
                    </Button>
                    {canManage && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-[11px]"
                          onClick={() => openEdit(item)}
                        >
                          <Edit3 className="h-3 w-3" />
                          Editar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-[11px]"
                          disabled={isReplacing}
                          onClick={() => {
                            setReplaceTargetId(item.id);
                            replaceInputRef.current?.click();
                          }}
                          title="Substituir arquivo da imagem"
                        >
                          {isReplacing ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          Trocar
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="ml-auto h-7 w-7"
                          disabled={isPending}
                          title={
                            inUse
                              ? "Imagem em uso no site — exclusão protegida"
                              : "Excluir imagem"
                          }
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2
                            className={`h-3.5 w-3.5 ${
                              inUse ? "text-muted-foreground/50" : "text-destructive"
                            }`}
                          />
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal: Upload de Nova Imagem */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enviar imagem para a Biblioteca</DialogTitle>
            <DialogDescription>
              Formatos aceitos: JPG, PNG, WebP e SVG sanitizado (máximo 5 MB). Imagens salvas aqui
              podem ser reutilizadas na Home, Blog, Páginas e Cursos.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUploadSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Arquivo de imagem *</Label>
              <Input
                ref={uploadInputRef}
                type="file"
                required
                accept="image/jpeg,image/png,image/webp,image/svg+xml"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setUploadFile(f);
                  if (f && !uploadTitle) {
                    setUploadTitle(f.name.replace(/\.[^.]+$/, ""));
                  }
                }}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Título da imagem *</Label>
                <Input
                  required
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="Ex: Banner Espetáculo 2027"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Categoria</Label>
                <Select value={uploadCategory} onValueChange={setUploadCategory}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MEDIA_CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Texto alternativo (SEO e acessibilidade)</Label>
              <Input
                value={uploadAlt}
                onChange={(e) => setUploadAlt(e.target.value)}
                placeholder="Descreva o que aparece na foto"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={uploading || !uploadFile}>
                {uploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                {uploading ? "Enviando..." : "Enviar imagem"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Editar Metadados */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar informações da imagem</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveMetadata} className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Título *</Label>
              <Input
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Categoria</Label>
              <Select value={editCategory} onValueChange={setEditCategory}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MEDIA_CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Texto alternativo (alt)</Label>
              <Input value={editAlt} onChange={(e) => setEditAlt(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Salvar alterações
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmar / Bloquear Exclusão */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {deleteTarget && deleteTarget.used_in.length > 0 && (
                <ShieldAlert className="h-5 w-5 text-amber-600" />
              )}
              {deleteTarget && deleteTarget.used_in.length > 0
                ? "Imagem em uso no website"
                : "Excluir imagem da biblioteca?"}
            </DialogTitle>
            <DialogDescription>
              {deleteTarget && deleteTarget.used_in.length > 0 ? (
                <>
                  Por segurança, <strong>{deleteTarget.title}</strong> não pode ser excluída porque
                  está sendo utilizada em:
                </>
              ) : (
                <>
                  A imagem <strong>{deleteTarget?.title}</strong> será removida permanentemente da
                  Biblioteca e do Storage.
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {deleteTarget && deleteTarget.used_in.length > 0 && (
            <ul className="list-disc space-y-1 rounded-md border border-amber-200 bg-amber-50 p-3 pl-7 text-xs text-amber-950">
              {deleteTarget.used_in.map((ref, idx) => (
                <li key={idx}>{ref}</li>
              ))}
            </ul>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Fechar
            </Button>
            {deleteTarget && deleteTarget.used_in.length === 0 && (
              <Button
                type="button"
                variant="destructive"
                disabled={isPending}
                onClick={handleConfirmDelete}
              >
                Confirmar exclusão
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
