"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  CalendarClock,
  CheckSquare,
  GraduationCap,
  Home,
  LogOut,
  ShoppingCart,
  Sparkles,
  Ticket,
  UserCircle2,
  Users,
  Wallet,
} from "lucide-react";
import { logoutAction } from "@/actions/auth.actions";
import { cn } from "@/lib/utils";
import type { School, UserProfile } from "@/types/domain";
import { SchoolLogo } from "@/components/brand/school-logo";
import { Button } from "@/components/ui/button";

const PORTAL_NAV = [
  { href: "/portal", label: "Início", icon: Home },
  { href: "/portal/familia", label: "Minha Família", icon: Users },
  { href: "/portal/alunos", label: "Meus Alunos", icon: GraduationCap },
  { href: "/portal/turmas", label: "Turmas e Horários", icon: CalendarClock },
  { href: "/portal/frequencia", label: "Frequência", icon: CheckSquare },
  { href: "/portal/financeiro", label: "Financeiro", icon: Wallet },
  { href: "/portal/comunicados", label: "Comunicados", icon: Bell },
  { href: "/portal/espetaculos", label: "Espetáculos", icon: Sparkles },
  { href: "/portal/comprar-ingressos", label: "Comprar Ingressos", icon: ShoppingCart },
  { href: "/portal/meus-ingressos", label: "Meus Ingressos", icon: Ticket },
  { href: "/portal/perfil", label: "Meu Perfil", icon: UserCircle2 },
];

export function PortalShell({
  user,
  school,
  children,
}: {
  user: UserProfile;
  school: School;
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  function isActive(href: string) {
    if (href === "/portal") return pathname === "/portal";
    if (href === "/portal/financeiro") {
      return (
        pathname === "/portal/financeiro" ||
        pathname.startsWith("/portal/cobrancas") ||
        pathname.startsWith("/portal/recibos")
      );
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <div className="min-h-screen bg-[#f8fbff]">
      <header className="sticky top-0 z-30 border-b border-blue-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4">
          <Link href="/portal" className="flex min-w-0 items-center gap-3">
            <SchoolLogo alt={school.name} size={40} priority />
            <div className="min-w-0">
              <p className="truncate font-serif text-base font-bold leading-tight text-[#0b2454]">
                Portal do Responsável
              </p>
              <p className="truncate text-xs text-blue-700/80">{school.name}</p>
            </div>
          </Link>

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium leading-tight text-slate-900">{user.full_name}</p>
              <p className="text-xs text-muted-foreground">{user.email}</p>
            </div>
            <form action={logoutAction}>
              <Button variant="outline" size="sm">
                <LogOut className="h-4 w-4" />
                Sair
              </Button>
            </form>
          </div>
        </div>

        {/* Navegação dos 11 módulos do Portal do Responsável */}
        <nav
          aria-label="Navegação do Portal do Responsável"
          className="border-t border-blue-100/80 bg-blue-50/40"
        >
          <div className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-4 py-2">
            {PORTAL_NAV.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-[#1d4ed8] text-white shadow-sm"
                      : "text-slate-600 hover:bg-blue-100/70 hover:text-[#0b2454]"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">{children}</main>
    </div>
  );
}
