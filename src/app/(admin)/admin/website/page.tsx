import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Clock,
  Compass,
  FileText,
  History,
  Image as ImageIcon,
  LayoutTemplate,
  Newspaper,
  Search,
  Settings2,
  Users,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { formatDateTimeBR } from "@/lib/formatters";
import { getCmsDashboardSummary } from "@/lib/queries/cms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

const SHORTCUTS = [
  {
    href: "/admin/website/pagina-principal",
    title: "Página Principal",
    description: "Blocos, textos, banners, ordem e prévia responsiva",
    icon: LayoutTemplate,
  },
  {
    href: "/admin/website/blog",
    title: "Blog & Artigos",
    description: "Editor rico, categorias, tags, rascunhos e agendamentos",
    icon: Newspaper,
  },
  {
    href: "/admin/website/paginas",
    title: "Páginas Institucionais",
    description: "Quem somos, estrutura, FAQ e modelos prontos",
    icon: FileText,
  },
  {
    href: "/admin/website/cursos",
    title: "Cursos e Modalidades",
    description: "Vitrine de cursos integrada às turmas da escola",
    icon: BookOpen,
  },
  {
    href: "/admin/website/midia",
    title: "Biblioteca de Imagens",
    description: "Upload JPG/PNG/WebP/SVG, categorias e reutilização",
    icon: ImageIcon,
  },
  {
    href: "/admin/website/navegacao",
    title: "Menu e Navegação",
    description: "Links, ordem e submenus do cabeçalho e rodapé",
    icon: Compass,
  },
  {
    href: "/admin/website/seo",
    title: "SEO & Indexação",
    description: "Meta tags, Open Graph, sitemap.xml e robots.txt",
    icon: Search,
  },
  {
    href: "/admin/website/historico",
    title: "Histórico de Alterações",
    description: "Controle de versões e restauração auditada",
    icon: History,
  },
  {
    href: "/admin/website/publicacao",
    title: "Publicação & Permissões",
    description: "Fluxo de aprovação e permissões por colaborador",
    icon: Settings2,
  },
  {
    href: "/admin/website/leads",
    title: "Leads & Aulas Experimentais",
    description: "Funil de captação e conversão sem duplicidade",
    icon: Users,
  },
];

export default async function WebsiteCmsOverviewPage() {
  const ctx = await requireCmsPermission("website.view");
  const summary = await getCmsDashboardSummary(ctx.school.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gestão do Website (CMS)"
        description="Administre a página principal, Blog, páginas institucionais, imagens, navegação, SEO e publicações sem depender de deploy."
      />

      {!summary.enterpriseMigrationReady && (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-amber-950">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">
                Migration 0013 (Fundação do CMS Completo) aguardando aplicação no Supabase
              </p>
              <p className="mt-1 text-xs text-amber-900">
                Execute{" "}
                <code className="rounded bg-amber-100 px-1 py-0.5">
                  supabase/migrations/0013_website_cms_enterprise.sql
                </code>{" "}
                no SQL Editor do Supabase para habilitar blocos da Home, permissões granulares{" "}
                <code>website.*</code>, categorias/tags, menu dinâmico e histórico de versões.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* KPIs do Dashboard CMS */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Páginas Publicadas</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{summary.publishedPagesCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {summary.draftPagesCount} em rascunho · {summary.homeSectionsCount} blocos na Home
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Artigos Publicados (Blog)</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-primary">
              {summary.publishedPostsCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {summary.draftPostsCount} em rascunho · {summary.scheduledPostsCount} agendado(s)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Aguardando Aprovação</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{summary.pendingApprovalCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Workflow:{" "}
            <strong>
              {summary.settings?.require_approval_to_publish ? "Aprovação obrigatória" : "Publicação direta"}
            </strong>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Última Publicação</CardDescription>
            <CardTitle className="truncate text-lg">
              {summary.lastPublisherName ?? "Sem publicações registradas"}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="h-3.5 w-3.5" />
            {summary.lastPublishedAt ? formatDateTimeBR(summary.lastPublishedAt) : "Aguardando primeira publicação"}
          </CardContent>
        </Card>
      </div>

      {/* Atalhos dos 10 submódulos + Leads */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Atalhos de Edição
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {SHORTCUTS.map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} className="group block">
                <Card className="h-full transition hover:border-primary/50 hover:shadow-sm">
                  <CardHeader className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-secondary text-primary">
                        <Icon className="h-4 w-4" />
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" />
                    </div>
                    <CardTitle className="text-sm">{item.title}</CardTitle>
                    <CardDescription className="text-xs leading-snug">
                      {item.description}
                    </CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Últimas alterações */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Últimas Alterações de Conteúdo</CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/admin/website/historico">Ver histórico</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {summary.recentVersions.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nenhuma versão registrada ainda.
              </p>
            ) : (
              summary.recentVersions.slice(0, 5).map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold">
                      {v.entity_title}{" "}
                      <span className="font-mono text-[10px] text-muted-foreground">
                        v{v.version_number}
                      </span>
                    </p>
                    <p className="text-muted-foreground">
                      {v.actor_name} · {formatDateTimeBR(v.created_at)}
                    </p>
                  </div>
                  <Badge variant="outline">{v.change_type}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Log de Publicações e Aprovações</CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/admin/website/publicacao">Configurar fluxo</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {summary.recentLogs.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nenhuma publicação registrada ainda.
              </p>
            ) : (
              summary.recentLogs.slice(0, 5).map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold">{log.entity_title}</p>
                    <p className="text-muted-foreground">
                      {log.actor_name} · {formatDateTimeBR(log.created_at)}
                    </p>
                  </div>
                  <Badge variant="secondary">{log.action}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
