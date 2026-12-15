import type { UserRole } from "@/types/domain";

export type Permission =
  // Core
  | "dashboard:view"
  // Gestao Escolar (Fase 2)
  | "students:view"
  | "students:manage"
  | "guardians:view"
  | "guardians:manage"
  | "enrollments:view"
  | "enrollments:manage"
  | "classes:view"
  | "classes:manage"
  | "attendance:view"
  | "attendance:manage"
  | "notices:view"
  | "notices:manage"
  // Financeiro Escolar (Fase 3/4)
  | "billing:view"
  | "billing:manage"
  // Bilheteria Digital (V1 preservada)
  | "events:view"
  | "events:manage"
  | "venue:view"
  | "venue:manage"
  | "box_office:sell"
  | "sales:view"
  | "sales:cancel"
  | "customers:view"
  | "customers:manage"
  | "finance:view"
  // Relatorios
  | "reports:view"
  // Website & Leads (Fase 6)
  | "website:view"
  | "website:manage"
  // Portal dos Responsaveis (Fase 5)
  | "portal:view"
  // Sistema
  | "settings:manage";

const ALL_PERMISSIONS: Permission[] = [
  "dashboard:view",
  "students:view",
  "students:manage",
  "guardians:view",
  "guardians:manage",
  "enrollments:view",
  "enrollments:manage",
  "classes:view",
  "classes:manage",
  "attendance:view",
  "attendance:manage",
  "notices:view",
  "notices:manage",
  "billing:view",
  "billing:manage",
  "events:view",
  "events:manage",
  "venue:view",
  "venue:manage",
  "box_office:sell",
  "sales:view",
  "sales:cancel",
  "customers:view",
  "customers:manage",
  "finance:view",
  "reports:view",
  "website:view",
  "website:manage",
  "portal:view",
  "settings:manage",
];

const ROLE_PERMISSIONS: Record<UserRole, Set<Permission>> = {
  admin: new Set<Permission>(ALL_PERMISSIONS),
  secretary: new Set<Permission>([
    "dashboard:view",
    "students:view",
    "students:manage",
    "guardians:view",
    "guardians:manage",
    "enrollments:view",
    "enrollments:manage",
    "classes:view",
    "classes:manage",
    "attendance:view",
    "attendance:manage",
    "notices:view",
    "notices:manage",
    "events:view",
    "venue:view",
    "box_office:sell",
    "sales:view",
    "customers:view",
    "customers:manage",
    "website:view",
  ]),
  operator: new Set<Permission>([
    "dashboard:view",
    "events:view",
    "venue:view",
    "box_office:sell",
    "sales:view",
    "customers:view",
    "customers:manage",
  ]),
  finance: new Set<Permission>([
    "dashboard:view",
    "students:view",
    "guardians:view",
    "enrollments:view",
    "billing:view",
    "billing:manage",
    "events:view",
    "venue:view",
    "sales:view",
    "customers:view",
    "finance:view",
    "reports:view",
  ]),
  teacher: new Set<Permission>([
    "students:view",
    "classes:view",
    "attendance:view",
    "attendance:manage",
    "notices:view",
    "notices:manage",
  ]),
  communication: new Set<Permission>([
    "dashboard:view",
    "events:view",
    "notices:view",
    "notices:manage",
    "website:view",
    "website:manage",
  ]),
  guardian: new Set<Permission>(["portal:view"]),
};

export function hasPermission(role: UserRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function isStaffRole(role: UserRole | null | undefined): boolean {
  if (!role) return false;
  return role !== "guardian";
}

export function getDefaultHomeRoute(role: UserRole | null | undefined): string {
  if (role === "guardian") return "/portal";
  if (role === "teacher") return "/admin/frequencia";
  return "/admin/dashboard";
}

function stripAdminPrefix(pathname: string): string {
  if (pathname === "/admin") return "/dashboard";
  if (pathname.startsWith("/admin/")) return pathname.slice("/admin".length);
  return pathname;
}

export function canAccessRoute(role: UserRole | null | undefined, pathname: string): boolean {
  if (!role) return false;

  if (pathname.startsWith("/portal")) {
    return hasPermission(role, "portal:view");
  }

  // Responsaveis nao podem acessar rotas administrativas
  if (role === "guardian") {
    return false;
  }

  const normalized = stripAdminPrefix(pathname);

  if (normalized.startsWith("/configuracoes")) return hasPermission(role, "settings:manage");
  if (normalized.startsWith("/bilheteria/financeiro") || normalized.startsWith("/financeiro")) {
    return hasPermission(role, "finance:view") || hasPermission(role, "billing:view");
  }
  if (normalized.startsWith("/relatorios")) return hasPermission(role, "reports:view");
  if (normalized.startsWith("/bilheteria")) return hasPermission(role, "box_office:sell");
  if (normalized.startsWith("/mapa-assentos/configurar")) return hasPermission(role, "venue:manage");
  if (normalized.startsWith("/mapa-assentos")) return hasPermission(role, "venue:view");
  if (normalized.startsWith("/espetaculos/novo")) return hasPermission(role, "events:manage");
  if (normalized.startsWith("/espetaculos")) return hasPermission(role, "events:view");
  if (normalized.startsWith("/vendas")) return hasPermission(role, "sales:view");
  if (normalized.startsWith("/clientes")) return hasPermission(role, "customers:view");
  if (normalized.startsWith("/alunos")) return hasPermission(role, "students:view");
  if (normalized.startsWith("/responsaveis")) return hasPermission(role, "guardians:view");
  if (normalized.startsWith("/matriculas")) return hasPermission(role, "enrollments:view");
  if (normalized.startsWith("/turmas") || normalized.startsWith("/professores")) {
    return hasPermission(role, "classes:view");
  }
  if (normalized.startsWith("/frequencia")) return hasPermission(role, "attendance:view");
  if (normalized.startsWith("/avisos")) return hasPermission(role, "notices:view");
  if (
    normalized.startsWith("/cobrancas") ||
    normalized.startsWith("/pagamentos") ||
    normalized.startsWith("/inadimplencia") ||
    normalized.startsWith("/recibos")
  ) {
    return hasPermission(role, "billing:view");
  }
  if (normalized.startsWith("/comunicacao")) {
    return (
      hasPermission(role, "billing:view") ||
      hasPermission(role, "website:view") ||
      hasPermission(role, "students:manage")
    );
  }
  if (normalized.startsWith("/website")) return hasPermission(role, "website:view");

  return hasPermission(role, "dashboard:view");
}
