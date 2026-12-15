"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ExternalLink, Loader2, Plus, Rocket, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { saveCoursesShowcaseAction } from "@/actions/cms-pages.actions";
import type { CourseShowcaseItem } from "@/lib/cms/page-templates";
import { CmsImageField, type CmsMediaPickerItem } from "@/components/website/cms-image-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

export function CoursesShowcaseManager({
  initialTitle,
  initialSubtitle,
  initialBanner,
  initialCards,
  mediaLibrary,
  canEdit,
}: {
  initialTitle: string;
  initialSubtitle: string;
  initialBanner: string;
  initialCards: CourseShowcaseItem[];
  mediaLibrary: CmsMediaPickerItem[];
  canEdit: boolean;
}) {
  const [pageTitle, setPageTitle] = useState(initialTitle);
  const [pageSubtitle, setPageSubtitle] = useState(initialSubtitle);
  const [heroBanner, setHeroBanner] = useState(initialBanner);
  const [cards, setCards] = useState<CourseShowcaseItem[]>(initialCards);
  const [isPending, startTransition] = useTransition();

  function updateCard(index: number, patch: Partial<CourseShowcaseItem>) {
    setCards((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  function moveCard(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= cards.length) return;
    const next = [...cards];
    [next[index], next[target]] = [next[target], next[index]];
    setCards(next);
  }

  function addCustomCourse() {
    setCards((prev) => [
      ...prev,
      {
        modality_id: `custom-${Date.now()}`,
        custom_title: "Novo Curso de Dança",
        description: "Descreva os benefícios, metodologia e objetivos deste curso.",
        age_range: "Todas as idades",
        image_url: "",
        cta_label: "Agendar aula experimental",
        cta_href: "/site/aula-experimental",
        is_visible: true,
      },
    ]);
  }

  function handleSave() {
    startTransition(async () => {
      const res = await saveCoursesShowcaseAction({
        page_title: pageTitle,
        page_subtitle: pageSubtitle,
        hero_banner_url: heroBanner || null,
        cards,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        `Vitrine de Cursos publicada (${res.data.savedCount} curso(s)) em /site/modalidades!`
      );
    });
  }

  return (
    <div className="space-y-5">
      <Card className="border-blue-100 bg-white">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-xs text-muted-foreground">
            Personalize fotos, descrições, faixa etária e ordem de exibição dos cursos em{" "}
            <code>/site/modalidades</code> sem alterar os cadastros internos de Gestão Escolar.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/site/modalidades" target="_blank">
                <ExternalLink className="h-3.5 w-3.5" />
                Ver página pública
              </Link>
            </Button>
            {canEdit && (
              <>
                <Button type="button" size="sm" variant="outline" onClick={addCustomCourse}>
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar curso
                </Button>
                <Button type="button" size="sm" disabled={isPending} onClick={handleSave}>
                  {isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Rocket className="h-3.5 w-3.5" />
                  )}
                  Publicar vitrine
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Cabeçalho da página de Cursos e Modalidades</CardTitle>
          <CardDescription className="text-xs">
            Título, subtítulo e banner opcional exibidos no topo de <code>/site/modalidades</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Título da página</Label>
              <Input
                value={pageTitle}
                disabled={!canEdit}
                onChange={(e) => setPageTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Subtítulo</Label>
              <Input
                value={pageSubtitle}
                disabled={!canEdit}
                onChange={(e) => setPageSubtitle(e.target.value)}
              />
            </div>
          </div>

          <CmsImageField
            label="Imagem de destaque do cabeçalho (opcional)"
            value={heroBanner}
            onChange={setHeroBanner}
            folder="courses"
            disabled={!canEdit}
            mediaLibrary={mediaLibrary}
          />
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {cards.map((card, idx) => (
          <Card key={card.modality_id} className={!card.is_visible ? "opacity-65" : undefined}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <div className="flex items-center gap-2">
                <Switch
                  checked={card.is_visible}
                  disabled={!canEdit}
                  onCheckedChange={(checked) => updateCard(idx, { is_visible: checked })}
                />
                <span className="text-xs font-semibold">
                  {card.is_visible ? "Visível no site" : "Oculto"}
                </span>
              </div>
              {canEdit && (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    disabled={idx === 0}
                    onClick={() => moveCard(idx, -1)}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    disabled={idx === cards.length - 1}
                    onClick={() => moveCard(idx, 1)}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  {card.modality_id.startsWith("custom-") && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      onClick={() => setCards((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  )}
                </div>
              )}
            </CardHeader>

            <CardContent className="space-y-3">
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Nome exibido no site</Label>
                  <Input
                    value={card.custom_title}
                    disabled={!canEdit}
                    onChange={(e) => updateCard(idx, { custom_title: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Faixa etária / nível</Label>
                  <Input
                    value={card.age_range}
                    disabled={!canEdit}
                    placeholder="Ex: Infantil · 4 a 7 anos"
                    onChange={(e) => updateCard(idx, { age_range: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Descrição pública</Label>
                <Textarea
                  rows={2}
                  value={card.description}
                  disabled={!canEdit}
                  onChange={(e) => updateCard(idx, { description: e.target.value })}
                />
              </div>

              <CmsImageField
                label="Foto do curso"
                value={card.image_url}
                onChange={(url) => updateCard(idx, { image_url: url })}
                folder="courses"
                disabled={!canEdit}
                mediaLibrary={mediaLibrary}
              />

              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Texto do botão</Label>
                  <Input
                    value={card.cta_label}
                    disabled={!canEdit}
                    onChange={(e) => updateCard(idx, { cta_label: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Link do botão</Label>
                  <Input
                    value={card.cta_href}
                    disabled={!canEdit}
                    onChange={(e) => updateCard(idx, { cta_href: e.target.value })}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
