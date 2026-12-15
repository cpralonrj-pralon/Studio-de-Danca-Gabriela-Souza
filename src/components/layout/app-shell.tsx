"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BellRing,
  BookOpen,
  CalendarDays,
  CircleDollarSign,
  ClipboardCheck,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Globe,
  GraduationCap,
  Grid2x2,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  ReceiptText,
  ScanLine,
  Settings,
  Ticket,
  UserCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { logoutAction } from "@/actions/auth.actions";
import { getDefaultHomeRoute, hasPermission, type Permission } from "@/lib/auth/permissions";
import { USER_ROLE_LABELS } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { School, SchoolSettings, UserProfile } from "@/types/domain";
import { SchoolLogo } from "@/components/brand/school-logo";
import { Button } from "@/components/ui/button";
import { GlobalSearchDialog } from "./global-search-dialog";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  permission: Permission;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: "Visão Geral",
    items: [
      {
        label: "Dashboard",
        href: "/admin/dashboard",
        icon: LayoutDashboard,
        permission: "dashboard:view",
      },
    ],
  },
  {
    title: "Gestão Escolar",
    items: [
      {
        label: "Alunos",
        href: "/admin/alunos",
        icon: GraduationCap,
        permission: "students:view",
      },
      {
        label: "Responsáveis",
        href: "/admin/responsaveis",
        icon: UserCheck,
        permission: "guardians:view",
      },
      {
        label: "Matrículas",
        href: "/admin/matriculas",
        icon: FileCheck2,
        permission: "enrollments:view",
      },
      {
        label: "Turmas e Modalidades",
        href: "/admin/turmas",
        icon: BookOpen,
        permission: "classes:view",
      },
      {
        label: "Professores",
        href: "/admin/professores",
        icon: Users,
        permission: "classes:view",
      },
      {
        label: "Frequência",
        href: "/admin/frequencia",
        icon: ClipboardCheck,
        permission: "attendance:view",
      },
      {
        label: "Quadro de Avisos",
        href: "/admin/avisos",
        icon: BellRing,
        permission: "notices:view",
      },
    ],
  },
  {
    title: "Financeiro Escolar",
    items: [
      {
        label: "Visão Financeira",
        href: "/admin/financeiro",
        icon: Wallet,
        permission: "billing:view",
      },
      {
        label: "Cobranças",
        href: "/admin/cobrancas",
        icon: CircleDollarSign,
        permission: "billing:view",
      },
      {
        label: "Pagamentos",
        href: "/admin/pagamentos",
        icon: CreditCard,
        permission: "billing:view",
      },
      {
        label: "Pagamentos Online",
        href: "/admin/pagamentos-online",
        icon: QrCode,
        permission: "billing:view",
      },
      {
        label: "Inadimplência",
        href: "/admin/inadimplencia",
        icon: AlertTriangle,
        permission: "billing:view",
      },
      {
        label: "Recibos PDF",
        href: "/admin/recibos",
        icon: FileText,
        permission: "billing:view",
      },
      {
        label: "Comunicação & Régua",
        href: "/admin/comunicacao",
        icon: Megaphone,
        permission: "billing:view",
      },
    ],
  },
  {
    title: "Bilheteria Digital",
    items: [
      {
        label: "Espetáculos",
        href: "/admin/espetaculos",
        icon: CalendarDays,
        permission: "events:view",
      },
      {
        label: "Mapa de Assentos",
        href: "/admin/mapa-assentos",
        icon: Grid2x2,
        permission: "venue:view",
      },
      {
        label: "Bilheteria (PDV)",
        href: "/admin/bilheteria",
        icon: Ticket,
        permission: "box_office:sell",
      },
      {
        label: "Validar Portaria",
        href: "/admin/bilheteria/validar",
        icon: ScanLine,
        permission: "box_office:sell",
      },
      {
        label: "Operação & Fila",
        href: "/admin/bilheteria/operacao",
        icon: Activity,
        permission: "events:view",
      },
      {
        label: "Vendas",
        href: "/admin/vendas",
        icon: ReceiptText,
        permission: "sales:view",
      },
      {
        label: "Compradores",
        href: "/admin/clientes",
        icon: Users,
        permission: "customers:view",
      },
      {
        label: "Financeiro Bilheteria",
        href: "/admin/bilheteria/financeiro",
        icon: Wallet,
        permission: "finance:view",
      },
    ],
  },
  {
    title: "Gestão do Website",
    items: [
      {
        label: "Visão Geral (CMS)",
        href: "/admin/website",
        icon: Globe,
        permission: "website:view",
      },
      {
        label: "Página Principal",
        href: "/admin/website/pagina-principal",
        icon: LayoutDashboard,
        permission: "website:view",
      },
      {
        label: "Blog & Notícias",
        href: "/admin/website/blog",
        icon: FileText,
        permission: "website:view",
      },
      {
        label: "Leads do Site",
        href: "/admin/website/leads",
        icon: Users,
        permission: "website:view",
      },
    ],
  },
  {
    title: "Administração",
    items: [
      {
        label: "Relatórios",
        href: "/admin/relatorios",
        icon: FileSpreadsheet,
        permission: "reports:view",
      },
      {
        label: "Configurações",
        href: "/admin/configuracoes",
        icon: Settings,
        permission: "settings:manage",
      },
    ],
  },
];

export function AppShell({
  user,
  school,
  settings,
  children,
}: {
  user: UserProfile;
  school: School;
  settings?: SchoolSettings;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => hasPermission(user.role, item.permission)),
  })).filter((group) => group.items.length > 0);

  const quickNavLinks = visibleGroups.flatMap((group) =>
    group.items.map((item) => ({
      label: item.label,
      href: item.href,
      group: group.title,
    }))
  );

  // Aplica cores configuráveis da escola (school_settings), usando Azul Royal (#1d4ed8) quando legado vinho não foi customizado
  const customPrimary =
    settings?.primary_color && settings.primary_color.toLowerCase() !== "#6d2842"
      ? settings.primary_color
      : undefined;
  const themeStyle: CSSProperties = {
    ...(customPrimary
      ? ({ "--primary": customPrimary, "--ring": customPrimary } as CSSProperties)
      : {}),
  };

  function isItemActive(href: string) {
    if (pathname === href) return true;
    if (href === "/admin/dashboard" || href === "/admin/website") return false;
    // Evita marcar /admin/bilheteria como ativo quando estiver em /admin/bilheteria/financeiro
    if (href === "/admin/bilheteria" && pathname.startsWith("/admin/bilheteria/financeiro")) {
      return false;
    }
    return pathname.startsWith(`${href}/`);
  }

  function renderSidebarContent(isCollapsed: boolean) {
    return (
      <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
        {/* Topo / Marca */}
        <div
          className={cn(
            "flex h-16 items-center border-b border-sidebar-border",
            isCollapsed ? "justify-center px-2" : "justify-between gap-2 px-4"
          )}
        >
          <Link
            href={getDefaultHomeRoute(user.role)}
            className="flex items-center gap-3 min-w-0"
            title={school.system_name || "BalletTicket"}
          >
            <SchoolLogo src={settings?.logo_url} alt={school.name} size={38} priority />
            {!isCollapsed && (
              <div className="min-w-0">
                <p className="truncate font-serif text-base font-semibold leading-tight text-foreground">
                  {school.system_name || "BalletTicket"}
                </p>
                <p className="truncate text-xs text-muted-foreground">{school.name}</p>
              </div>
            )}
          </Link>

          {!isCollapsed && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(true)}
              className="hidden lg:inline-flex h-8 w-8 shrink-0 text-muted-foreground"
              title="Recolher menu"
              aria-label="Recolher menu"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )}
        </div>

        {/* Pesquisa Global */}
        <div className={cn("border-b border-sidebar-border", isCollapsed ? "p-2 flex justify-center" : "p-3")}>
          <GlobalSearchDialog navLinks={quickNavLinks} compact={isCollapsed} />
        </div>

        {/* Navegacao organizada por modulos */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-4">
          {visibleGroups.map((group) => (
            <div key={group.title} className="space-y-1">
              {!isCollapsed && (
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {group.title}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isItemActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    title={isCollapsed ? item.label : undefined}
                    className={cn(
                      "flex items-center rounded-lg text-sm font-medium transition-colors",
                      isCollapsed ? "justify-center p-2.5" : "gap-3 px-3 py-2",
                      active
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Rodape: Expandir (quando recolhido) + Perfil + Sair */}
        <div className="border-t border-sidebar-border p-3 space-y-2.5">
          {isCollapsed && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setCollapsed(false)}
                className="hidden lg:inline-flex h-8 w-8 text-muted-foreground"
                title="Expandir menu"
                aria-label="Expandir menu"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </Button>
            </div>
          )}

          <div
            className={cn(
              "flex items-center",
              isCollapsed ? "justify-center" : "gap-2.5"
            )}
          >
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground"
              title={`${user.full_name} (${USER_ROLE_LABELS[user.role]})`}
            >
              {user.full_name
                .split(" ")
                .slice(0, 2)
                .map((n) => n[0])
                .join("")
                .toUpperCase()}
            </div>
            {!isCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium leading-tight">{user.full_name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {USER_ROLE_LABELS[user.role]}
                </p>
              </div>
            )}
          </div>

          <form action={logoutAction}>
            <Button
              variant="outline"
              size={isCollapsed ? "icon" : "sm"}
              className={cn(
                "text-muted-foreground",
                isCollapsed ? "w-full" : "w-full justify-start"
              )}
              title="Sair do sistema"
            >
              <LogOut className="h-4 w-4" />
              {!isCollapsed && <span>Sair do sistema</span>}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={themeStyle} className="min-h-screen bg-background flex">
      {/* Sidebar Desktop recolhível */}
      <aside
        className={cn(
          "no-print hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:border-r lg:border-sidebar-border transition-all duration-200",
          collapsed ? "lg:w-[72px]" : "lg:w-64"
        )}
      >
        {renderSidebarContent(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-64 shadow-xl">
            <div className="relative h-full">
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="absolute right-3 top-4 rounded-md p-1.5 text-muted-foreground hover:bg-secondary cursor-pointer"
                aria-label="Fechar menu"
              >
                <X className="h-5 w-5" />
              </button>
              {renderSidebarContent(false)}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div
        className={cn(
          "flex flex-1 flex-col min-w-0 transition-all duration-200",
          collapsed ? "lg:pl-[72px]" : "lg:pl-64"
        )}
      >
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-card/95 px-4 backdrop-blur-xs lg:hidden">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <SchoolLogo src={settings?.logo_url} alt={school.name} size={32} />
            <span className="font-serif text-base font-semibold">
              {school.system_name || "BalletTicket"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <GlobalSearchDialog navLinks={quickNavLinks} compact />
            <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
              <BarChart3 className="h-3.5 w-3.5" />
              {USER_ROLE_LABELS[user.role]}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
