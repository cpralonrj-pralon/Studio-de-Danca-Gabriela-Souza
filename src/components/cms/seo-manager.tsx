"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ExternalLink, Globe, Loader2, RefreshCw, Save, Search } from "lucide-react";
import { toast } from "sonner";
import {
  saveCmsSeoSettingsAction,
  triggerWebsiteCacheRevalidationAction,
} from "@/actions/cms-governance.actions";
import { resolvePublicPageHref } from "@/lib/cms/page-templates";
import type { WebsiteCmsSettings } from "@/types/cms";
import type { WebsitePage } from "@/types/website";
import { CmsImageField, type CmsMediaPickerItem } from "@/components/website/cms-image-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

export function SeoManager({
  schoolName,
  initialSettings,
  pages,
  mediaLibrary,
  canManageSeo,
  canPublish,
}: {
  schoolName: string;
  initialSettings: WebsiteCmsSettings | null;
  pages: WebsitePage[];
  mediaLibrary: CmsMediaPickerItem[];
  canManageSeo: boolean;
  canPublish: boolean;
}) {
  const [seoTitle, setSeoTitle] = useState(
    initialSettings?.default_seo_title ?? `${schoolName} — Escola de Dança`
  );
  const [seoDesc, setSeoDesc] = useState(
    initialSettings?.default_seo_description ??
      "Aulas de dança para crianças, jovens e adultos com metodologia estruturada, professores dedicados e espetáculos em teatro."
  );
  const [ogImage, setOgImage] = useState(initialSettings?.default_og_image_url ?? "");
  const [allowIndexing, setAllowIndexing] = useState(
    initialSettings?.robots_allow_indexing ?? true
  );
  const [isPending, startTransition] = useTransition();

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveCmsSeoSettingsAction({
        default_seo_title: seoTitle,
        default_seo_description: seoDesc,
        default_og_image_url: ogImage || null,
        robots_allow_indexing: allowIndexing,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Configurações de SEO, robots.txt e sitemap.xml atualizadas sem deploy!");
    });
  }

  function handleRevalidate() {
    startTransition(async () => {
      const res = await triggerWebsiteCacheRevalidationAction();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Cache de todas as páginas públicas, sitemap.xml e robots.txt revalidado!");
    });
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">SEO Global, Open Graph &amp; Indexação</CardTitle>
            <CardDescription className="text-xs">
              Define os metadados padrão exibidos no Google e ao compartilhar links do site no
              WhatsApp, Instagram e Facebook.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Título SEO padrão</Label>
                  <span className="text-[11px] text-muted-foreground">
                    {seoTitle.length}/65 recomendados
                  </span>
                </div>
                <Input
                  value={seoTitle}
                  disabled={!canManageSeo}
                  onChange={(e) => setSeoTitle(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Meta description padrão</Label>
                  <span className="text-[11px] text-muted-foreground">
                    {seoDesc.length}/160 recomendados
                  </span>
                </div>
                <Textarea
                  rows={3}
                  value={seoDesc}
                  disabled={!canManageSeo}
                  onChange={(e) => setSeoDesc(e.target.value)}
                />
              </div>

              <CmsImageField
                label="Imagem padrão de compartilhamento (Open Graph 1200×630)"
                value={ogImage}
                onChange={setOgImage}
                folder="banners"
                fallbackPreviewUrl="/images/hero-dance-blue.jpg"
                disabled={!canManageSeo}
                mediaLibrary={mediaLibrary}
              />

              <div className="flex items-center justify-between rounded-lg border bg-blue-50/40 p-3">
                <div>
                  <p className="text-xs font-semibold text-[#0b2454]">
                    Permitir indexação nos buscadores (Google / Bing)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Desative temporariamente apenas se o site estiver em manutenção (atualiza{" "}
                    <code>/robots.txt</code> e <code>/sitemap.xml</code> automaticamente).
                  </p>
                </div>
                <Switch
                  checked={allowIndexing}
                  disabled={!canManageSeo}
                  onCheckedChange={setAllowIndexing}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {canManageSeo && (
                  <Button type="submit" disabled={isPending}>
                    {isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Salvar SEO global
                  </Button>
                )}
                {canPublish && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isPending}
                    onClick={handleRevalidate}
                  >
                    <RefreshCw className="h-4 w-4" />
                    Revalidar cache agora
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-4">
          {/* Prévia do resultado no Google */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                <Search className="h-4 w-4 text-blue-700" />
                Prévia no Google
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              <p className="text-xs text-emerald-700">https://suaescola.com.br/site</p>
              <p className="font-medium text-blue-800">{seoTitle || schoolName}</p>
              <p className="line-clamp-3 text-xs leading-relaxed text-slate-600">{seoDesc}</p>
            </CardContent>
          </Card>

          {/* Arquivos técnicos SEO */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                <Globe className="h-4 w-4 text-blue-700" />
                Sitemap &amp; Robots Dinâmicos
              </CardTitle>
              <CardDescription className="text-xs">
                Atualizados automaticamente a cada publicação de página ou artigo.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <Button variant="outline" size="sm" asChild className="w-full justify-between">
                <Link href="/sitemap.xml" target="_blank">
                  <span>Abrir /sitemap.xml</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild className="w-full justify-between">
                <Link href="/robots.txt" target="_blank">
                  <span>Abrir /robots.txt</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Diagnóstico SEO por página */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">SEO por Página Institucional ({pages.length})</CardTitle>
          <CardDescription className="text-xs">
            Para editar o SEO individual de uma página, clique em <strong>Páginas Institucionais</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {pages.map((p) => (
            <div key={p.id} className="space-y-1 rounded-lg border p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-blue-800">
                  {resolvePublicPageHref(p.slug)}
                </span>
                <Badge
                  variant={p.allow_indexing === false ? "warning" : "success"}
                  className="text-[10px]"
                >
                  {p.allow_indexing === false ? "noindex" : "Indexável"}
                </Badge>
              </div>
              <p className="font-medium text-[#0b2454]">{p.seo_title || p.title}</p>
              <p className="line-clamp-2 text-muted-foreground">
                {p.seo_description || "Sem meta description individual (usará o padrão global)."}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
