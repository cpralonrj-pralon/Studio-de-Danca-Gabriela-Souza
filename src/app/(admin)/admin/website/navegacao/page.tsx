import { NavigationManager, type NavShortcutOption } from "@/components/cms/navigation-manager";
import { PageHeader } from "@/components/layout/page-header";
import { resolvePublicPageHref } from "@/lib/cms/page-templates";
import { requireCmsPermission } from "@/lib/cms/server-permissions";
import { getNavigationItemsForAdmin } from "@/lib/queries/cms";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function WebsiteNavigationAdminPage() {
  const ctx = await requireCmsPermission("website.view");
  const supabase = await createServerSupabaseClient();

  const [navRes, pagesRes] = await Promise.all([
    getNavigationItemsForAdmin(ctx.school.id),
    supabase
      .from("website_pages")
      .select("title, slug")
      .eq("school_id", ctx.school.id)
      .eq("is_published", true)
      .order("title", { ascending: true }),
  ]);

  const defaultShortcuts: NavShortcutOption[] = [
    { label: "Início", href: "/site" },
    { label: "Modalidades", href: "/site/modalidades" },
    { label: "Grade de Horários", href: "/site#encontre-sua-turma" },
    { label: "Professores", href: "/site/professores" },
    { label: "Espetáculos", href: "/site/espetaculos" },
    { label: "Galeria", href: "/site/galeria" },
    { label: "Blog", href: "/site/noticias" },
    { label: "Aula Experimental", href: "/site/aula-experimental" },
    { label: "Contato", href: "/site/contato" },
  ];

  const seen = new Set(defaultShortcuts.map((s) => s.href));
  for (const p of (pagesRes.data ?? []) as Array<{ title: string; slug: string }>) {
    const href = resolvePublicPageHref(p.slug);
    if (!seen.has(href)) {
      defaultShortcuts.push({ label: p.title, href });
      seen.add(href);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Menu e Navegação"
        description="Gerencie os links do cabeçalho, submenus e rodapé do website sem precisar alterar código."
      />

      {!navRes.ready ? (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardContent className="p-4 text-sm text-amber-950">
            Aplique <code>supabase/migrations/0013_website_cms_enterprise.sql</code> para habilitar
            o editor de menu e submenus.
          </CardContent>
        </Card>
      ) : (
        <NavigationManager
          initialItems={navRes.items}
          pageShortcuts={defaultShortcuts}
          canManage={ctx.can("website.manage_navigation")}
        />
      )}
    </div>
  );
}
