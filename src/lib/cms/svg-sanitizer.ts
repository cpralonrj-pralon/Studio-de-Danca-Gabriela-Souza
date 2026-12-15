/**
 * Sanitizador estrito de arquivos SVG para a Biblioteca de Mídia do CMS.
 * Remove scripts, foreignObject, iframes, objetos embutidos, atributos on* e URIs javascript:/data:text/html.
 */
export function sanitizeSvgContent(rawSvg: string): { ok: true; sanitized: string } | { ok: false; error: string } {
  const trimmed = rawSvg.trim();
  if (!trimmed || !/<svg[\s>]/i.test(trimmed) || !/<\/svg>/i.test(trimmed)) {
    return { ok: false, error: "Arquivo SVG inválido ou malformado." };
  }

  let cleaned = trimmed;

  // Remove comentários XML, CDATA perigoso e tags executáveis/embutidas
  cleaned = cleaned.replace(/<\?xml[\s\S]*?\?>/gi, "");
  cleaned = cleaned.replace(/<!DOCTYPE[\s\S]*?>/gi, "");
  cleaned = cleaned.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "");
  cleaned = cleaned.replace(/<script[^>]*\/?>/gi, "");
  cleaned = cleaned.replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, "");
  cleaned = cleaned.replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "");
  cleaned = cleaned.replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, "");
  cleaned = cleaned.replace(/<embed[^>]*\/?>/gi, "");

  // Remove handlers inline (onload, onclick, onerror, etc.)
  cleaned = cleaned.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  // Remove URIs javascript: ou data:text/html em href/xlink:href/src
  cleaned = cleaned.replace(
    /\s+(?:xlink:)?(?:href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi,
    ""
  );

  if (!/<svg[\s>]/i.test(cleaned)) {
    return { ok: false, error: "SVG rejeitado após sanitização de segurança." };
  }

  return { ok: true, sanitized: cleaned };
}
