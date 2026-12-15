import { describe, expect, it } from "vitest";
import { hasPermission } from "@/lib/auth/permissions";
import {
  CMS_COLLABORATOR_PRESETS,
  CMS_PERMISSIONS,
  hasCmsPermissionInSet,
  resolveEffectiveCmsPermissions,
} from "@/lib/cms/permissions";
import { sanitizeSvgContent } from "@/lib/cms/svg-sanitizer";

describe("CMS Fase 1 — Fundação, Permissões Granulares e Sanitização SVG", () => {
  it("resolve corretamente as 10 permissões granulares CMS por perfil e overrides individuais", () => {
    expect(CMS_PERMISSIONS).toHaveLength(10);

    // Admin sempre possui todas as 10 permissões
    const adminPerms = resolveEffectiveCmsPermissions("admin");
    expect(adminPerms.size).toBe(10);

    // Comunicação possui edição e publicação por padrão, mas não aprovação
    const commPerms = resolveEffectiveCmsPermissions("communication");
    expect(hasCmsPermissionInSet(commPerms, "website.edit_home")).toBe(true);
    expect(hasCmsPermissionInSet(commPerms, "website.manage_blog")).toBe(true);
    expect(hasCmsPermissionInSet(commPerms, "website.approve")).toBe(false);

    // Override revogando publicação (Editor restrito a rascunho) e concedendo aprovação
    const restrictedEditor = resolveEffectiveCmsPermissions("communication", [
      { permission_code: "website.publish", granted: false },
    ]);
    expect(hasCmsPermissionInSet(restrictedEditor, "website.publish")).toBe(false);
    expect(hasCmsPermissionInSet(restrictedEditor, "website.edit_home")).toBe(true);

    // Override concedendo aprovação a um Gestor de Conteúdo
    const manager = resolveEffectiveCmsPermissions("communication", [
      { permission_code: "website.approve", granted: true },
    ]);
    expect(hasCmsPermissionInSet(manager, "website.approve")).toBe(true);

    // Financeiro, professor, operador e responsável não acessam CMS sem permissão
    expect(resolveEffectiveCmsPermissions("finance").size).toBe(0);
    expect(resolveEffectiveCmsPermissions("teacher").size).toBe(0);
    expect(resolveEffectiveCmsPermissions("guardian").size).toBe(0);
  });

  it("mantém isolamento estrito do colaborador de website frente a financeiro, alunos e bilheteria", () => {
    expect(hasPermission("communication", "billing:view")).toBe(false);
    expect(hasPermission("communication", "billing:manage")).toBe(false);
    expect(hasPermission("communication", "students:view")).toBe(false);
    expect(hasPermission("communication", "students:manage")).toBe(false);
    expect(hasPermission("communication", "box_office:sell")).toBe(false);
    expect(hasPermission("communication", "finance:view")).toBe(false);

    // Presets oficiais
    expect(CMS_COLLABORATOR_PRESETS.content_manager.permissions).toContain("website.approve");
    expect(CMS_COLLABORATOR_PRESETS.editor.permissions).not.toContain("website.publish");
    expect(CMS_COLLABORATOR_PRESETS.viewer.permissions).toEqual(["website.view"]);
  });

  it("sanitiza SVG removendo scripts, foreignObject, handlers on* e javascript: URIs", () => {
    const malicious = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert('xss')</script><foreignObject><div>bad</div></foreignObject><a href="javascript:alert(2)"><path d="M0 0 L10 10" onclick="steal()" /></a></svg>`;
    const result = sanitizeSvgContent(malicious);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.sanitized).not.toMatch(/<script/i);
      expect(result.sanitized).not.toMatch(/<foreignObject/i);
      expect(result.sanitized).not.toMatch(/onload=/i);
      expect(result.sanitized).not.toMatch(/onclick=/i);
      expect(result.sanitized).not.toMatch(/javascript:/i);
      expect(result.sanitized).toContain("<path");
    }

    const invalid = sanitizeSvgContent("<html><body>not an svg</body></html>");
    expect(invalid.ok).toBe(false);
  });
});
