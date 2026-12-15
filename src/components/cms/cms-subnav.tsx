"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Compass,
  ExternalLink,
  FileText,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutTemplate,
  Newspaper,
  Search,
  Settings2,
  Users,
} from "lucide-react";
import type { CmsPermission } from "@/lib/cms/permissions";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface CmsTabLink {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  required?: CmsPermission;
}

const CMS_SUBMODULES: CmsTabLink[] = [
  { href: "/admin/website", label: "Visão Geral", icon: LayoutDashboard, required: "website.view" },
  {
    href: "/admin/website/pagina-principal",
    label: "Página Principal",
    icon: LayoutTemplate,
    required: "website.view",
  },
  {
    href: "/admin/website/paginas",
    label: "Páginas Institucionais",
    icon: FileText,
    required: "website.view",
  },
  { href: "/admin/website/blog", label: "Blog", icon: Newspaper, required: "website.view" },
  {
    href: "/admin/website/cursos",
    label: "Cursos e Modalidades",
    icon: BookOpen,
    required: "website.view",
  },
  {
    href: "/admin/website/midia",
    label: "Biblioteca de Imagens",
    icon: ImageIcon,
    required: "website.view",
  },
  {
    href: "/admin/website/navegacao",
    label: "Menu e Navegação",
    icon: Compass,
    required: "website.view",
  },
  { href: "/admin/website/seo", label: "SEO", icon: Search, required: "website.view" },
  {
    href: "/admin/website/historico",
    label: "Histórico",
    icon: History,
    required: "website.view",
  },
  {
    href: "/admin/website/publicacao",
    label: "Publicação & Permissões",
    icon: Settings2,
    required: "website.view",
  },
  {
    href: "/admin/website/leads",
    label: "Leads",
    icon: Users,
    required: "website.view",
  },
];

export function CmsSubnav({ permissions }: { permissions: CmsPermission[] }) {
  const pathname = usePathname();

  function isActive(href: string) {
    if (href === "/admin/website") return pathname === "/admin/website";
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const visible = CMS_SUBMODULES.filter(
    (item) => !item.required || permissions.includes(item.required)
  );

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {visible.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </div>

        <Button variant="outline" size="sm" asChild className="shrink-0 text-xs">
          <Link href="/site" target="_blank">
            <ExternalLink className="h-3.5 w-3.5" />
            Ver Website Público
          </Link>
        </Button>
      </div>
    </div>
  );
}
