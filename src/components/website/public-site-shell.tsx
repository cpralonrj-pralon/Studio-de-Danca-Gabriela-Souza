import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { isSafeCmsHref } from "@/lib/cms/home-blocks";
import { buildNavigationTree, type NavigationTreeNode } from "@/lib/cms/media-and-nav";
import type { PublicWebsiteBundle } from "@/lib/queries/website";
import type { WebsiteNavigationItem } from "@/types/cms";
import { SchoolLogo } from "@/components/brand/school-logo";
import { Button } from "@/components/ui/button";
import { PublicFloatingActions } from "./public-floating-actions";

const DEFAULT_HEADER_LINKS = [
  { href: "/site", label: "Início" },
  { href: "/site/modalidades", label: "Modalidades" },
  { href: "/site#encontre-sua-turma", label: "Grade de Horários" },
  { href: "/site/professores", label: "Professores" },
  { href: "/site/espetaculos", label: "Espetáculos" },
  { href: "/site/galeria", label: "Galeria" },
  { href: "/site/noticias", label: "Notícias" },
  { href: "/site/sobre", label: "Sobre Nós" },
  { href: "/site/contato", label: "Contato" },
];

const DEFAULT_FOOTER_LINKS = [
  { href: "/site/sobre", label: "Sobre Nós" },
  { href: "/site/modalidades", label: "Modalidades" },
  { href: "/site#encontre-sua-turma", label: "Grade de Horários" },
  { href: "/site/espetaculos", label: "Espetáculos" },
  { href: "/login", label: "Portal dos Responsáveis" },
];

function NavAnchor({
  href,
  label,
  openInNewTab,
  className,
}: {
  href: string;
  label: string;
  openInNewTab?: boolean;
  className?: string;
}) {
  const safe = isSafeCmsHref(href) ? href : "/site";
  const isExternal = safe.startsWith("http://") || safe.startsWith("https://");
  if (isExternal || openInNewTab) {
    return (
      <a
        href={safe}
        target={openInNewTab ? "_blank" : undefined}
        rel={openInNewTab ? "noopener noreferrer" : undefined}
        className={className}
      >
        {label}
      </a>
    );
  }
  return (
    <Link href={safe} className={className}>
      {label}
    </Link>
  );
}

export function PublicSiteShell({
  school,
  navigationItems = [],
  children,
}: {
  school: PublicWebsiteBundle["school"];
  navigationItems?: WebsiteNavigationItem[];
  children: React.ReactNode;
}) {
  const waDigits = (school.phone ?? "").replace(/\D/g, "");
  const whatsappHref =
    waDigits.length >= 10
      ? `https://wa.me/${waDigits.startsWith("55") ? waDigits : `55${waDigits}`}?text=${encodeURIComponent(
          `Olá! Gostaria de saber mais sobre as aulas e agendar uma aula experimental na ${school.name}.`
        )}`
      : null;

  const headerTree: NavigationTreeNode[] =
    navigationItems.length > 0 ? buildNavigationTree(navigationItems, "header") : [];
  const footerTree: NavigationTreeNode[] =
    navigationItems.length > 0 ? buildNavigationTree(navigationItems, "footer") : [];

  const resolvedHeader: Array<{
    id: string;
    label: string;
    href: string;
    open_in_new_tab: boolean;
    children: Array<{ id: string; label: string; href: string; open_in_new_tab: boolean }>;
  }> =
    headerTree.length > 0
      ? headerTree.map((n) => ({
          id: n.id,
          label: n.label,
          href: n.href,
          open_in_new_tab: n.open_in_new_tab,
          children: n.children.map((c) => ({
            id: c.id,
            label: c.label,
            href: c.href,
            open_in_new_tab: c.open_in_new_tab,
          })),
        }))
      : DEFAULT_HEADER_LINKS.map((d) => ({
          id: d.href,
          label: d.label,
          href: d.href,
          open_in_new_tab: false,
          children: [],
        }));

  const mobileLinks = resolvedHeader.flatMap((item) => [
    { id: item.id, label: item.label, href: item.href, open_in_new_tab: item.open_in_new_tab },
    ...item.children,
  ]);

  const resolvedFooter =
    footerTree.length > 0
      ? footerTree.map((f) => ({
          id: f.id,
          label: f.label,
          href: f.href,
          open_in_new_tab: f.open_in_new_tab,
        }))
      : DEFAULT_FOOTER_LINKS.map((f) => ({
          id: f.href,
          label: f.label,
          href: f.href,
          open_in_new_tab: false,
        }));

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-white text-slate-900">
      <header className="sticky top-0 z-40 border-b border-blue-100/90 bg-white/95 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-4">
          <Link href="/" className="flex min-w-0 shrink items-center gap-2 sm:shrink-0 sm:gap-2.5">
            <SchoolLogo src={school.logo_url} alt={school.name} size={38} priority />
            <div className="min-w-0">
              <p className="truncate font-serif text-sm font-bold leading-tight text-[#0b2454] sm:whitespace-nowrap sm:text-base">
                {school.name}
              </p>
              <p className="truncate text-[11px] font-medium text-blue-700/80 sm:whitespace-nowrap">
                Escola de Dança
              </p>
            </div>
          </Link>

          <nav className="hidden items-center gap-3.5 xl:flex 2xl:gap-5">
            {resolvedHeader.map((item) =>
              item.children.length > 0 ? (
                <div key={item.id} className="group relative shrink-0">
                  <div className="inline-flex items-center gap-1 py-2">
                    <NavAnchor
                      href={item.href}
                      label={item.label}
                      openInNewTab={item.open_in_new_tab}
                      className="shrink-0 whitespace-nowrap text-xs font-medium text-slate-600 transition-colors hover:text-blue-700"
                    />
                    <ChevronDown className="h-3 w-3 text-slate-400 transition group-hover:rotate-180 group-hover:text-blue-700" />
                  </div>
                  <div className="invisible absolute left-0 top-full z-50 min-w-[190px] translate-y-1 rounded-xl border border-blue-100 bg-white p-1.5 opacity-0 shadow-lg transition-all group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
                    {item.children.map((sub) => (
                      <NavAnchor
                        key={sub.id}
                        href={sub.href}
                        label={sub.label}
                        openInNewTab={sub.open_in_new_tab}
                        className="block whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-blue-50 hover:text-blue-800"
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <NavAnchor
                  key={item.id}
                  href={item.href}
                  label={item.label}
                  openInNewTab={item.open_in_new_tab}
                  className="shrink-0 whitespace-nowrap text-xs font-medium text-slate-600 transition-colors hover:text-blue-700"
                />
              )
            )}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="hidden whitespace-nowrap text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-800 sm:inline-flex"
            >
              <Link href="/login">Portal / Entrar</Link>
            </Button>
            <Button
              size="sm"
              asChild
              className="whitespace-nowrap rounded-full bg-gradient-to-r from-[#0f2d6e] to-[#1d4ed8] px-3 text-[11px] text-white shadow-sm hover:brightness-110 sm:px-4 sm:text-xs"
            >
              <Link href="/site/aula-experimental">Aula Experimental</Link>
            </Button>
          </div>
        </div>

        {/* Navegação secundária responsiva em notebooks/tablets/celulares */}
        <div className="flex items-center gap-4 overflow-x-auto border-t border-blue-50 bg-blue-50/40 px-4 py-2 xl:hidden">
          {mobileLinks.map((item) => (
            <NavAnchor
              key={item.id}
              href={item.href}
              label={item.label}
              openInNewTab={item.open_in_new_tab}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-slate-700 hover:text-blue-700"
            />
          ))}
          <Link
            href="/login"
            className="shrink-0 whitespace-nowrap text-xs font-semibold text-blue-700 hover:text-blue-900 sm:hidden"
          >
            Portal / Entrar
          </Link>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <PublicFloatingActions />

      <footer className="border-t border-blue-900/40 bg-[#071739] text-blue-100">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <div className="flex flex-col justify-between gap-8 md:flex-row md:items-center">
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <SchoolLogo
                  src={school.logo_url}
                  alt={school.name}
                  size={44}
                  className="border-sky-300/40"
                />
                <p className="font-serif text-lg font-bold text-white">{school.name}</p>
              </div>
              <p className="max-w-md text-xs leading-relaxed text-blue-200/80">
                Formação em dança com técnica, acolhimento e espetáculos em teatro. Identidade Azul
                e Branco.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-blue-100">
              {resolvedFooter.map((f) => (
                <NavAnchor
                  key={f.id}
                  href={f.href}
                  label={f.label}
                  openInNewTab={f.open_in_new_tab}
                  className="hover:text-white"
                />
              ))}
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full border border-sky-400/40 bg-sky-400/10 px-3 py-1 text-sky-200 transition hover:bg-sky-400/20 hover:text-white"
                >
                  WhatsApp
                </a>
              )}
            </div>
          </div>

          <div className="mt-8 flex flex-col items-center justify-between gap-2 border-t border-blue-800/60 pt-6 text-[11px] text-blue-300/75 sm:flex-row">
            <p>
              © {new Date().getFullYear()} {school.name}. Todos os direitos reservados.
            </p>
            <p>Plataforma integrada {school.system_name}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
