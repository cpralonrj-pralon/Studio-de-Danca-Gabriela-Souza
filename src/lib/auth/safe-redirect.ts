export function sanitizeRedirectPath(
  raw: string | null | undefined,
  fallback = "/admin/dashboard"
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  // Permite apenas caminhos relativos internos iniciando com "/" e nunca "//" ou "/\"
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /[\r\n\t\0]/.test(trimmed) ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return fallback;
  }
  return trimmed;
}
