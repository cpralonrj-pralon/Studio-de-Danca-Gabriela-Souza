import type { UserRole } from "@/types/domain";

export const CMS_PERMISSIONS = [
  "website.view",
  "website.edit_home",
  "website.edit_pages",
  "website.manage_blog",
  "website.manage_media",
  "website.manage_navigation",
  "website.manage_seo",
  "website.publish",
  "website.approve",
  "website.restore_versions",
] as const;

export type CmsPermission = (typeof CMS_PERMISSIONS)[number];

export const CMS_PERMISSION_LABELS: Record<CmsPermission, { label: string; description: string }> = {
  "website.view": {
    label: "Visualizar CMS",
    description: "Consultar conteúdos, métricas e prévias do website",
  },
  "website.edit_home": {
    label: "Editar Página Principal",
    description: "Alterar blocos, textos, ordem e imagens da Home",
  },
  "website.edit_pages": {
    label: "Editar Páginas Institucionais",
    description: "Criar e editar páginas institucionais e modelos",
  },
  "website.manage_blog": {
    label: "Gerenciar Blog",
    description: "Criar e editar artigos, categorias e tags do Blog",
  },
  "website.manage_media": {
    label: "Biblioteca de Mídia",
    description: "Enviar, organizar e substituir imagens no Storage",
  },
  "website.manage_navigation": {
    label: "Menu e Navegação",
    description: "Editar itens, links e submenus do website",
  },
  "website.manage_seo": {
    label: "SEO e Indexação",
    description: "Configurar títulos SEO, meta tags, Open Graph e robots",
  },
  "website.publish": {
    label: "Publicar Conteúdo",
    description: "Publicar, agendar e despublicar alterações no site público",
  },
  "website.approve": {
    label: "Aprovar Publicações",
    description: "Aprovar conteúdos enviados por editores e configurar workflow",
  },
  "website.restore_versions": {
    label: "Restaurar Versões",
    description: "Consultar histórico e restaurar versões anteriores",
  },
};

export type CmsCollaboratorPresetKey = "content_manager" | "editor" | "viewer";

export const CMS_COLLABORATOR_PRESETS: Record<
  CmsCollaboratorPresetKey,
  { name: string; description: string; permissions: CmsPermission[] }
> = {
  content_manager: {
    name: "Gestor de Conteúdo",
    description: "Edita todos os módulos, aprova conteúdos de editores e publica alterações.",
    permissions: [...CMS_PERMISSIONS],
  },
  editor: {
    name: "Editor",
    description: "Cria e edita textos, páginas, blog e mídia, salva rascunhos e solicita aprovação.",
    permissions: [
      "website.view",
      "website.edit_home",
      "website.edit_pages",
      "website.manage_blog",
      "website.manage_media",
      "website.manage_seo",
    ],
  },
  viewer: {
    name: "Visualizador",
    description: "Consulta conteúdos, histórico e prévias sem permissão para editar ou publicar.",
    permissions: ["website.view"],
  },
};

const DEFAULT_ROLE_CMS_PERMISSIONS: Record<UserRole, Set<CmsPermission>> = {
  admin: new Set<CmsPermission>(CMS_PERMISSIONS),
  communication: new Set<CmsPermission>([
    "website.view",
    "website.edit_home",
    "website.edit_pages",
    "website.manage_blog",
    "website.manage_media",
    "website.manage_navigation",
    "website.manage_seo",
    "website.publish",
    "website.restore_versions",
  ]),
  secretary: new Set<CmsPermission>(["website.view"]),
  finance: new Set<CmsPermission>([]),
  teacher: new Set<CmsPermission>([]),
  operator: new Set<CmsPermission>([]),
  guardian: new Set<CmsPermission>([]),
};

export interface UserPermissionOverride {
  permission_code: string;
  granted: boolean;
}

/**
 * Resolve o conjunto efetivo de permissões CMS combinando:
 * 1) Admin sempre tem todas as 10 permissões.
 * 2) Defaults do perfil (role).
 * 3) Overrides individuais explícitos em user_permissions (granted: true/false).
 */
export function resolveEffectiveCmsPermissions(
  role: UserRole | null | undefined,
  overrides: UserPermissionOverride[] = []
): Set<CmsPermission> {
  if (!role) return new Set<CmsPermission>();
  if (role === "admin") return new Set<CmsPermission>(CMS_PERMISSIONS);

  const effective = new Set<CmsPermission>(DEFAULT_ROLE_CMS_PERMISSIONS[role] ?? []);

  for (const ov of overrides) {
    if (!(CMS_PERMISSIONS as readonly string[]).includes(ov.permission_code)) continue;
    const perm = ov.permission_code as CmsPermission;
    if (ov.granted) effective.add(perm);
    else effective.delete(perm);
  }

  return effective;
}

export function hasCmsPermissionInSet(
  permissions: Set<CmsPermission> | CmsPermission[],
  required: CmsPermission
): boolean {
  if (Array.isArray(permissions)) {
    return permissions.includes(required);
  }
  return permissions.has(required);
}
