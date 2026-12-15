"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import { FolderOpen, ImageIcon, Loader2, RotateCcw, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface CmsMediaPickerItem {
  id: string;
  title: string;
  public_url: string;
  category?: string | null;
  alt_text?: string | null;
}

export function CmsImageField({
  label,
  value,
  onChange,
  folder = "general",
  fallbackPreviewUrl,
  helperText,
  disabled = false,
  mediaLibrary,
}: {
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  folder?: string;
  fallbackPreviewUrl?: string;
  helperText?: string;
  disabled?: boolean;
  mediaLibrary?: CmsMediaPickerItem[];
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");

  const filteredMedia = useMemo(() => {
    const list = mediaLibrary ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.category ?? "").toLowerCase().includes(q) ||
        (item.alt_text ?? "").toLowerCase().includes(q)
    );
  }, [mediaLibrary, search]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", folder);

      const res = await fetch("/api/website/upload", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as { ok?: boolean; publicUrl?: string; error?: string };

      if (!res.ok || !json.ok || !json.publicUrl) {
        toast.error(json.error ?? "Não foi possível enviar a imagem.");
        return;
      }

      onChange(json.publicUrl);
      toast.success("Imagem enviada com sucesso!");
    } catch {
      toast.error("Erro de rede ao enviar a imagem.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const previewSrc = value.trim() || fallbackPreviewUrl || "";

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label className="text-xs font-semibold">{label}</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/svg+xml"
            className="hidden"
            onChange={handleFileSelect}
            disabled={disabled || uploading}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            {uploading ? "Enviando..." : "Enviar"}
          </Button>
          {mediaLibrary && mediaLibrary.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || uploading}
              onClick={() => setPickerOpen(true)}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Biblioteca
            </Button>
          )}
          {fallbackPreviewUrl && value.trim() && value.trim() !== fallbackPreviewUrl && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => onChange("")}
              title="Voltar para imagem padrão"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Padrão
            </Button>
          )}
          {!fallbackPreviewUrl && value.trim() && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              disabled={disabled}
              onClick={() => onChange("")}
              title="Remover imagem"
            >
              <Trash2 className="h-3.5 w-3.5 text-destructive" />
            </Button>
          )}
        </div>
      </div>

      {previewSrc ? (
        <div className="relative aspect-[16/7] w-full overflow-hidden rounded-md border bg-slate-900/10">
          <Image src={previewSrc} alt={label} fill unoptimized className="object-cover" />
        </div>
      ) : (
        <div className="flex h-24 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
          <ImageIcon className="mr-1.5 h-4 w-4 opacity-60" />
          Nenhuma imagem selecionada (JPG, PNG, WebP ou SVG até 5 MB)
        </div>
      )}

      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Envie uma foto acima, escolha na biblioteca ou cole a URL"
        className="text-xs"
        disabled={disabled || uploading}
      />
      {helperText && <p className="text-[11px] text-muted-foreground">{helperText}</p>}

      {mediaLibrary && (
        <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>Escolher imagem da Biblioteca</DialogTitle>
              <DialogDescription>
                Reutilize imagens já enviadas para a escola sem duplicar arquivos no armazenamento.
              </DialogDescription>
            </DialogHeader>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome ou categoria..."
                className="pl-9 text-sm"
              />
            </div>

            {filteredMedia.length === 0 ? (
              <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
                Nenhuma imagem encontrada para esta busca.
              </div>
            ) : (
              <div className="grid max-h-[380px] grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3">
                {filteredMedia.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onChange(item.public_url);
                      setPickerOpen(false);
                      toast.success("Imagem selecionada da biblioteca.");
                    }}
                    className={`group overflow-hidden rounded-lg border text-left transition hover:border-primary ${
                      value === item.public_url ? "border-primary ring-2 ring-primary/30" : ""
                    }`}
                  >
                    <div className="relative aspect-[16/10] w-full bg-muted">
                      <Image
                        src={item.public_url}
                        alt={item.alt_text || item.title}
                        fill
                        unoptimized
                        className="object-cover transition group-hover:scale-105"
                      />
                    </div>
                    <div className="p-2">
                      <p className="truncate text-xs font-medium">{item.title}</p>
                      {item.category && (
                        <p className="truncate text-[10px] text-muted-foreground">
                          {item.category}
                        </p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
