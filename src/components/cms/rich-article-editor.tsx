"use client";

import { useRef, useState } from "react";
import {
  Bold,
  Eye,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Video,
} from "lucide-react";
import { toast } from "sonner";
import { isSafeCmsHref } from "@/lib/cms/home-blocks";
import { extractAllowedVideoEmbedUrl } from "@/lib/cms/rich-content";
import { CmsImageField, type CmsMediaPickerItem } from "@/components/website/cms-image-field";
import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import { RichArticleRenderer } from "./rich-article-renderer";

export function RichArticleEditor({
  value,
  onChange,
  disabled = false,
  mediaLibrary,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  mediaLibrary: CmsMediaPickerItem[];
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");

  const [imageOpen, setImageOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("");

  const [videoOpen, setVideoOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");

  function insertAtSelection(prefix: string, suffix = "", placeholder = "") {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || placeholder;
    const next = `${value.slice(0, start)}${prefix}${selected}${suffix}${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + prefix.length + selected.length + suffix.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  function insertBlockLine(line: string) {
    const el = textareaRef.current;
    const pos = el ? (el.selectionEnd ?? value.length) : value.length;
    const before = value.slice(0, pos);
    const after = value.slice(pos);
    const leadingBreak = before.length > 0 && !before.endsWith("\n\n") ? "\n\n" : "";
    const trailingBreak = after.length > 0 && !after.startsWith("\n") ? "\n\n" : "\n";
    onChange(`${before}${leadingBreak}${line}${trailingBreak}${after}`);
  }

  function handleInsertLink() {
    if (!linkUrl.trim() || !isSafeCmsHref(linkUrl)) {
      toast.error("Informe um link válido (https://... ou /site/...).");
      return;
    }
    const text = linkLabel.trim() || linkUrl.trim();
    insertAtSelection(`[${text}](${linkUrl.trim()})`);
    setLinkLabel("");
    setLinkUrl("");
    setLinkOpen(false);
  }

  function handleInsertImage() {
    if (!imageUrl.trim() || !isSafeCmsHref(imageUrl)) {
      toast.error("Selecione ou informe uma imagem válida.");
      return;
    }
    const alt = imageAlt.trim() || "Imagem ilustrativa";
    insertBlockLine(`![${alt}](${imageUrl.trim()})`);
    setImageUrl("");
    setImageAlt("");
    setImageOpen(false);
  }

  function handleInsertVideo() {
    if (!videoUrl.trim() || !extractAllowedVideoEmbedUrl(videoUrl)) {
      toast.error("Por segurança, apenas links públicos do YouTube ou Vimeo são permitidos.");
      return;
    }
    insertBlockLine(`@[video](${videoUrl.trim()})`);
    setVideoUrl("");
    setVideoOpen(false);
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-white">
      {/* Barra de formatação rica */}
      <div className="flex flex-wrap items-center justify-between gap-1 border-b bg-muted/30 px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-0.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Negrito"
            onClick={() => insertAtSelection("**", "**", "texto em negrito")}
          >
            <Bold className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Itálico"
            onClick={() => insertAtSelection("*", "*", "texto em itálico")}
          >
            <Italic className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Subtítulo (H2)"
            onClick={() => insertBlockLine("## Subtítulo da seção")}
          >
            <Heading2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Título menor (H3)"
            onClick={() => insertBlockLine("### Tópico")}
          >
            <Heading3 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Lista com marcadores"
            onClick={() => insertBlockLine("- Item 1\n- Item 2")}
          >
            <List className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Lista numerada"
            onClick={() => insertBlockLine("1. Primeiro passo\n2. Segundo passo")}
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Citação"
            onClick={() => insertBlockLine("> Escreva uma citação em destaque aqui.")}
          >
            <Quote className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Inserir link"
            onClick={() => setLinkOpen(true)}
          >
            <Link2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Inserir imagem"
            onClick={() => setImageOpen(true)}
          >
            <ImagePlus className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            disabled={disabled || showPreview}
            title="Inserir vídeo (YouTube ou Vimeo)"
            onClick={() => setVideoOpen(true)}
          >
            <Video className="h-3.5 w-3.5" />
          </Button>
        </div>

        <Button
          type="button"
          size="sm"
          variant={showPreview ? "default" : "outline"}
          className="h-7 text-xs"
          onClick={() => setShowPreview((p) => !p)}
        >
          <Eye className="h-3.5 w-3.5" />
          {showPreview ? "Voltar a editar" : "Visualizar formatação"}
        </Button>
      </div>

      {showPreview ? (
        <div className="min-h-[280px] p-4">
          <RichArticleRenderer content={value} />
        </div>
      ) : (
        <Textarea
          ref={textareaRef}
          rows={14}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          placeholder="Escreva o artigo completo aqui. Use os botões acima para negrito, títulos, listas, citações, imagens e vídeos do YouTube/Vimeo."
          className="border-0 font-sans text-sm leading-relaxed focus-visible:ring-0"
        />
      )}

      {/* Modal: Inserir Link */}
      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Inserir link no texto</DialogTitle>
            <DialogDescription>
              Adicione um link interno (ex: /site/aula-experimental) ou externo (https://...).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Texto exibido</Label>
              <Input
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
                placeholder="Ex: Agende sua aula experimental"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Endereço (URL)</Label>
              <Input
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://... ou /site/..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLinkOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={handleInsertLink}>
              Inserir link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Inserir Imagem */}
      <Dialog open={imageOpen} onOpenChange={setImageOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Inserir imagem no artigo</DialogTitle>
            <DialogDescription>
              Envie uma nova foto ou reutilize uma imagem já salva na Biblioteca de Mídia.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <CmsImageField
              label="Imagem do corpo do artigo"
              value={imageUrl}
              onChange={setImageUrl}
              folder="blog"
              mediaLibrary={mediaLibrary}
            />
            <div className="space-y-1.5">
              <Label className="text-xs">Legenda / texto alternativo (acessibilidade e SEO)</Label>
              <Input
                value={imageAlt}
                onChange={(e) => setImageAlt(e.target.value)}
                placeholder="Descreva a foto exibida"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setImageOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={handleInsertImage}>
              Inserir imagem
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Inserir Vídeo Permitido */}
      <Dialog open={videoOpen} onOpenChange={setVideoOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Incorporar vídeo (YouTube ou Vimeo)</DialogTitle>
            <DialogDescription>
              Cole o endereço de um vídeo público do YouTube ou Vimeo para exibi-lo com segurança
              dentro do artigo.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-xs">Link do vídeo</Label>
            <Input
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... ou https://vimeo.com/..."
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setVideoOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={handleInsertVideo}>
              Incorporar vídeo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
