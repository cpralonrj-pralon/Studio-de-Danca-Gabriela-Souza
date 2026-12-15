"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type { CmsHomeSectionType } from "@/types/cms";
import { CmsImageField, type CmsMediaPickerItem } from "@/components/website/cms-image-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

function s(val: unknown): string {
  return typeof val === "string" ? val : "";
}

export function HomeSectionFields({
  sectionType,
  config,
  onChange,
  disabled,
  mediaLibrary,
}: {
  sectionType: CmsHomeSectionType;
  config: Record<string, unknown>;
  onChange: (nextConfig: Record<string, unknown>) => void;
  disabled: boolean;
  mediaLibrary: CmsMediaPickerItem[];
}) {
  function setField(key: string, value: unknown) {
    onChange({ ...config, [key]: value });
  }

  switch (sectionType) {
    case "hero":
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Selo superior (badge)</Label>
              <Input
                value={s(config.badge)}
                onChange={(e) => setField("badge", e.target.value)}
                disabled={disabled}
                placeholder="Ex: Matrículas Abertas"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Alinhamento do conteúdo</Label>
              <div className="flex gap-2">
                {(["center", "left"] as const).map((align) => (
                  <Button
                    key={align}
                    type="button"
                    size="sm"
                    variant={
                      (config.alignment || "center") === align ? "default" : "outline"
                    }
                    disabled={disabled}
                    onClick={() => setField("alignment", align)}
                    className="flex-1"
                  >
                    {align === "center" ? "Centralizado" : "À esquerda"}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Título principal (linha 1)</Label>
              <Input
                value={s(config.title_line_1)}
                onChange={(e) => setField("title_line_1", e.target.value)}
                disabled={disabled}
                placeholder="Arte, técnica e leveza"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título destaque (linha 2)</Label>
              <Input
                value={s(config.title_line_2)}
                onChange={(e) => setField("title_line_2", e.target.value)}
                disabled={disabled}
                placeholder="para dançar em cada fase da vida."
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Subtítulo / descrição</Label>
            <Textarea
              rows={3}
              value={s(config.subtitle)}
              onChange={(e) => setField("subtitle", e.target.value)}
              disabled={disabled}
            />
          </div>

          <CmsImageField
            label="Imagem de fundo do Hero"
            value={s(config.background_image)}
            onChange={(url) => setField("background_image", url)}
            folder="banners"
            fallbackPreviewUrl="/images/hero-dance-blue.jpg"
            helperText="Recomendado: foto horizontal 16:9 em alta resolução."
            disabled={disabled}
            mediaLibrary={mediaLibrary}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Botão principal — texto</Label>
              <Input
                value={s(config.primary_cta_label)}
                onChange={(e) => setField("primary_cta_label", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Botão principal — link</Label>
              <Input
                value={s(config.primary_cta_href)}
                onChange={(e) => setField("primary_cta_href", e.target.value)}
                disabled={disabled}
                placeholder="/site/aula-experimental"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Botão secundário — texto</Label>
              <Input
                value={s(config.secondary_cta_label)}
                onChange={(e) => setField("secondary_cta_label", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Botão secundário — link</Label>
              <Input
                value={s(config.secondary_cta_href)}
                onChange={(e) => setField("secondary_cta_href", e.target.value)}
                disabled={disabled}
                placeholder="#encontre-sua-turma"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Selo circular — linha 1</Label>
              <Input
                value={s(config.seal_line_1)}
                onChange={(e) => setField("seal_line_1", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Selo circular — linha 2</Label>
              <Input
                value={s(config.seal_line_2)}
                onChange={(e) => setField("seal_line_2", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
        </div>
      );

    case "comparison": {
      const rows = (Array.isArray(config.rows) ? config.rows : []) as Array<{
        pain?: string;
        ours?: string;
      }>;
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Selo</Label>
              <Input
                value={s(config.badge)}
                onChange={(e) => setField("badge", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título da seção</Label>
              <Input
                value={s(config.title)}
                onChange={(e) => setField("title", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Subtítulo</Label>
            <Textarea
              rows={2}
              value={s(config.subtitle)}
              onChange={(e) => setField("subtitle", e.target.value)}
              disabled={disabled}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">Linhas comparativas</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() =>
                  setField("rows", [...rows, { pain: "", ours: "" }])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar linha
              </Button>
            </div>
            {rows.map((row, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-lg border bg-muted/20 p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    Comparativo #{idx + 1}
                  </span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    disabled={disabled}
                    onClick={() =>
                      setField(
                        "rows",
                        rows.filter((_, i) => i !== idx)
                      )
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
                <Input
                  value={s(row.pain)}
                  placeholder="Problema comum em outras escolas"
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...rows];
                    next[idx] = { ...row, pain: e.target.value };
                    setField("rows", next);
                  }}
                />
                <Input
                  value={s(row.ours)}
                  placeholder="Diferencial da nossa escola"
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...rows];
                    next[idx] = { ...row, ours: e.target.value };
                    setField("rows", next);
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      );
    }

    case "modalities":
      return (
        <div className="space-y-4">
          <p className="rounded-md bg-blue-50 p-3 text-xs text-blue-900">
            Os cards de modalidades são sincronizados automaticamente com as modalidades ativas em{" "}
            <strong>Gestão Escolar → Turmas e Modalidades</strong>. Aqui você personaliza os textos
            e o botão da seção.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Etiqueta superior</Label>
              <Input
                value={s(config.kicker)}
                onChange={(e) => setField("kicker", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título</Label>
              <Input
                value={s(config.title)}
                onChange={(e) => setField("title", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Texto do botão</Label>
              <Input
                value={s(config.cta_label)}
                onChange={(e) => setField("cta_label", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Link do botão</Label>
              <Input
                value={s(config.cta_href)}
                onChange={(e) => setField("cta_href", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
        </div>
      );

    case "courses": {
      const items = (Array.isArray(config.items) ? config.items : []) as Array<{
        title?: string;
        description?: string;
        image_url?: string;
        href?: string;
      }>;
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Etiqueta superior</Label>
              <Input
                value={s(config.kicker)}
                onChange={(e) => setField("kicker", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título da seção</Label>
              <Input
                value={s(config.title)}
                onChange={(e) => setField("title", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Subtítulo</Label>
            <Input
              value={s(config.subtitle)}
              onChange={(e) => setField("subtitle", e.target.value)}
              disabled={disabled}
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">Cursos exibidos ({items.length})</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() =>
                  setField("items", [
                    ...items,
                    {
                      title: "Novo Curso",
                      description: "Descreva os benefícios e a faixa etária do curso.",
                      image_url: "",
                      href: "/site/aula-experimental",
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar curso
              </Button>
            </div>

            {items.map((item, idx) => (
              <div key={idx} className="space-y-2.5 rounded-lg border bg-muted/20 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Curso #{idx + 1}</span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      disabled={disabled || idx === 0}
                      onClick={() => {
                        const next = [...items];
                        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                        setField("items", next);
                      }}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      disabled={disabled || idx === items.length - 1}
                      onClick={() => {
                        const next = [...items];
                        [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                        setField("items", next);
                      }}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      disabled={disabled}
                      onClick={() =>
                        setField(
                          "items",
                          items.filter((_, i) => i !== idx)
                        )
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                </div>
                <Input
                  value={s(item.title)}
                  placeholder="Nome do curso"
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...item, title: e.target.value };
                    setField("items", next);
                  }}
                />
                <Textarea
                  rows={2}
                  value={s(item.description)}
                  placeholder="Descrição do curso"
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...item, description: e.target.value };
                    setField("items", next);
                  }}
                />
                <Input
                  value={s(item.href)}
                  placeholder="Link (ex: /site/aula-experimental)"
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...item, href: e.target.value };
                    setField("items", next);
                  }}
                />
                <CmsImageField
                  label="Imagem do curso"
                  value={s(item.image_url)}
                  onChange={(url) => {
                    const next = [...items];
                    next[idx] = { ...item, image_url: url };
                    setField("items", next);
                  }}
                  folder="courses"
                  disabled={disabled}
                  mediaLibrary={mediaLibrary}
                />
              </div>
            ))}
          </div>
        </div>
      );
    }

    case "about_split":
    case "events":
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Etiqueta superior</Label>
              <Input
                value={s(config.kicker)}
                onChange={(e) => setField("kicker", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título</Label>
              <Input
                value={s(config.title)}
                onChange={(e) => setField("title", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Texto principal</Label>
            <Textarea
              rows={4}
              value={s(config.body)}
              onChange={(e) => setField("body", e.target.value)}
              disabled={disabled}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Texto do botão</Label>
              <Input
                value={s(config.cta_label)}
                onChange={(e) => setField("cta_label", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Link do botão</Label>
              <Input
                value={s(config.cta_href)}
                onChange={(e) => setField("cta_href", e.target.value)}
                disabled={disabled}
                placeholder={
                  sectionType === "events" ? "/site/espetaculos" : "/site/aula-experimental"
                }
              />
            </div>
          </div>

          <CmsImageField
            label="Foto de destaque da seção"
            value={s(config.image_url)}
            onChange={(url) => setField("image_url", url)}
            folder={sectionType === "events" ? "events" : "pages"}
            helperText="Se vazio, exibe automaticamente o card artístico azul da escola."
            disabled={disabled}
            mediaLibrary={mediaLibrary}
          />

          <div className="space-y-1.5">
            <Label className="text-xs">Texto alternativo da imagem (acessibilidade / SEO)</Label>
            <Input
              value={s(config.image_alt)}
              onChange={(e) => setField("image_alt", e.target.value)}
              disabled={disabled}
              placeholder="Descreva brevemente o que aparece na foto"
            />
          </div>
        </div>
      );

    case "teachers": {
      const customTeachers = (
        Array.isArray(config.custom_teachers) ? config.custom_teachers : []
      ) as Array<{
        full_name?: string;
        specialties?: string;
        bio?: string;
        photo_url?: string;
      }>;
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Selo</Label>
              <Input
                value={s(config.badge)}
                onChange={(e) => setField("badge", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título</Label>
              <Input
                value={s(config.title)}
                onChange={(e) => setField("title", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Subtítulo</Label>
            <Textarea
              rows={2}
              value={s(config.subtitle)}
              onChange={(e) => setField("subtitle", e.target.value)}
              disabled={disabled}
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <Label className="text-xs font-semibold">
                  Professores destacados no site ({customTeachers.length})
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Se deixar vazio, exibe automaticamente os professores de Gestão Escolar. Adicione
                  aqui para personalizar fotos, biografias e ordem de exibição.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() =>
                  setField("custom_teachers", [
                    ...customTeachers,
                    { full_name: "", specialties: "", bio: "", photo_url: "" },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar professor
              </Button>
            </div>

            {customTeachers.map((teacher, idx) => (
              <div key={idx} className="space-y-2 rounded-lg border bg-muted/20 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Professor #{idx + 1}</span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      disabled={disabled || idx === 0}
                      onClick={() => {
                        const next = [...customTeachers];
                        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                        setField("custom_teachers", next);
                      }}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      disabled={disabled || idx === customTeachers.length - 1}
                      onClick={() => {
                        const next = [...customTeachers];
                        [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                        setField("custom_teachers", next);
                      }}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      disabled={disabled}
                      onClick={() =>
                        setField(
                          "custom_teachers",
                          customTeachers.filter((_, i) => i !== idx)
                        )
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    value={s(teacher.full_name)}
                    placeholder="Nome completo"
                    disabled={disabled}
                    onChange={(e) => {
                      const next = [...customTeachers];
                      next[idx] = { ...teacher, full_name: e.target.value };
                      setField("custom_teachers", next);
                    }}
                  />
                  <Input
                    value={s(teacher.specialties)}
                    placeholder="Especialidades (ex: Ballet Clássico, Jazz)"
                    disabled={disabled}
                    onChange={(e) => {
                      const next = [...customTeachers];
                      next[idx] = { ...teacher, specialties: e.target.value };
                      setField("custom_teachers", next);
                    }}
                  />
                </div>
                <Textarea
                  rows={2}
                  value={s(teacher.bio)}
                  placeholder="Biografia breve do professor"
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...customTeachers];
                    next[idx] = { ...teacher, bio: e.target.value };
                    setField("custom_teachers", next);
                  }}
                />
                <CmsImageField
                  label="Foto do professor"
                  value={s(teacher.photo_url)}
                  onChange={(url) => {
                    const next = [...customTeachers];
                    next[idx] = { ...teacher, photo_url: url };
                    setField("custom_teachers", next);
                  }}
                  folder="teachers"
                  disabled={disabled}
                  mediaLibrary={mediaLibrary}
                />
              </div>
            ))}
          </div>
        </div>
      );
    }

    case "testimonials": {
      const items = (Array.isArray(config.items) ? config.items : []) as Array<{
        author?: string;
        role?: string;
        quote?: string;
        is_active?: boolean;
      }>;
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Selo</Label>
              <Input
                value={s(config.badge)}
                onChange={(e) => setField("badge", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título</Label>
              <Input
                value={s(config.title)}
                onChange={(e) => setField("title", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Subtítulo</Label>
            <Input
              value={s(config.subtitle)}
              onChange={(e) => setField("subtitle", e.target.value)}
              disabled={disabled}
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">
                Depoimentos autorizados ({items.length})
              </Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() =>
                  setField("items", [
                    ...items,
                    { author: "", role: "", quote: "", is_active: true },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Novo depoimento
              </Button>
            </div>

            {items.map((item, idx) => (
              <div key={idx} className="space-y-2 rounded-lg border bg-muted/20 p-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={item.is_active !== false}
                      disabled={disabled}
                      onCheckedChange={(checked) => {
                        const next = [...items];
                        next[idx] = { ...item, is_active: checked };
                        setField("items", next);
                      }}
                    />
                    <span className="text-xs font-medium">
                      {item.is_active !== false ? "Ativo no site" : "Desativado"}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    disabled={disabled}
                    onClick={() =>
                      setField(
                        "items",
                        items.filter((_, i) => i !== idx)
                      )
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    value={s(item.author)}
                    placeholder="Identificação autorizada (ex: Mãe da Sofia)"
                    disabled={disabled}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, author: e.target.value };
                      setField("items", next);
                    }}
                  />
                  <Input
                    value={s(item.role)}
                    placeholder="Turma ou vínculo (ex: Ballet Infantil)"
                    disabled={disabled}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, role: e.target.value };
                      setField("items", next);
                    }}
                  />
                </div>
                <Textarea
                  rows={2}
                  value={s(item.quote)}
                  placeholder="Texto do depoimento autorizado..."
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...item, quote: e.target.value };
                    setField("items", next);
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      );
    }

    case "gallery":
      return (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Título</Label>
            <Input
              value={s(config.title)}
              onChange={(e) => setField("title", e.target.value)}
              disabled={disabled}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Frase de destaque</Label>
            <Input
              value={s(config.highlight)}
              onChange={(e) => setField("highlight", e.target.value)}
              disabled={disabled}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Texto do botão</Label>
              <Input
                value={s(config.cta_label)}
                onChange={(e) => setField("cta_label", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Link do botão</Label>
              <Input
                value={s(config.cta_href)}
                onChange={(e) => setField("cta_href", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
        </div>
      );

    case "schedule":
      return (
        <div className="space-y-4">
          <p className="rounded-md bg-blue-50 p-3 text-xs text-blue-900">
            A grade de horários e vagas é sincronizada em tempo real com as turmas ativas da escola.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Etiqueta superior</Label>
              <Input
                value={s(config.kicker)}
                onChange={(e) => setField("kicker", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título</Label>
              <Input
                value={s(config.title)}
                onChange={(e) => setField("title", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Subtítulo</Label>
            <Textarea
              rows={2}
              value={s(config.subtitle)}
              onChange={(e) => setField("subtitle", e.target.value)}
              disabled={disabled}
            />
          </div>
        </div>
      );

    case "contact":
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Etiqueta superior</Label>
              <Input
                value={s(config.kicker)}
                onChange={(e) => setField("kicker", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título</Label>
              <Input
                value={s(config.title)}
                onChange={(e) => setField("title", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Endereço completo</Label>
            <Input
              value={s(config.address)}
              onChange={(e) => setField("address", e.target.value)}
              disabled={disabled}
              placeholder="Rua Exemplo, 123 - Bairro - Cidade/UF"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Horário de atendimento</Label>
            <Input
              value={s(config.opening_hours)}
              onChange={(e) => setField("opening_hours", e.target.value)}
              disabled={disabled}
              placeholder="Segunda a Sexta das 08h às 20h · Sábado das 09h às 13h"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Telefone</Label>
              <Input
                value={s(config.phone)}
                onChange={(e) => setField("phone", e.target.value)}
                disabled={disabled}
                placeholder="(11) 3333-4444"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">WhatsApp</Label>
              <Input
                value={s(config.whatsapp)}
                onChange={(e) => setField("whatsapp", e.target.value)}
                disabled={disabled}
                placeholder="(11) 99999-9999"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">E-mail de contato</Label>
              <Input
                type="email"
                value={s(config.email)}
                onChange={(e) => setField("email", e.target.value)}
                disabled={disabled}
                placeholder="contato@escoladedanca.com.br"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Instagram / Rede social (URL)</Label>
              <Input
                value={s(config.instagram_url)}
                onChange={(e) => setField("instagram_url", e.target.value)}
                disabled={disabled}
                placeholder="https://instagram.com/suaescola"
              />
            </div>
          </div>
        </div>
      );

    case "cta_final":
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Título (linha 1)</Label>
              <Input
                value={s(config.title_line_1)}
                onChange={(e) => setField("title_line_1", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Título destaque (linha 2)</Label>
              <Input
                value={s(config.title_line_2)}
                onChange={(e) => setField("title_line_2", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Subtítulo</Label>
            <Textarea
              rows={2}
              value={s(config.subtitle)}
              onChange={(e) => setField("subtitle", e.target.value)}
              disabled={disabled}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Botão principal — texto</Label>
              <Input
                value={s(config.primary_cta_label)}
                onChange={(e) => setField("primary_cta_label", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Botão principal — link</Label>
              <Input
                value={s(config.primary_cta_href)}
                onChange={(e) => setField("primary_cta_href", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Botão secundário — texto</Label>
              <Input
                value={s(config.secondary_cta_label)}
                onChange={(e) => setField("secondary_cta_label", e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Botão secundário — link</Label>
              <Input
                value={s(config.secondary_cta_href)}
                onChange={(e) => setField("secondary_cta_href", e.target.value)}
                disabled={disabled}
              />
            </div>
          </div>
        </div>
      );
  }
}
