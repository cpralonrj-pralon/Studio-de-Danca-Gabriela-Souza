const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Escapa valores para CSV protegendo contra CSV Formula Injection (OWASP)
 * ao abrir o arquivo no Microsoft Excel / LibreOffice.
 */
export function csvEscape(value: string): string {
  const neutralized = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  const safe = neutralized.replace(/"/g, '""');
  return `"${safe}"`;
}
