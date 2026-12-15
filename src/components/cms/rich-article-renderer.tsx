import Image from "next/image";
import Link from "next/link";
import {
  parseInlineRichTokens,
  parseRichArticleBlocks,
  type InlineToken,
} from "@/lib/cms/rich-content";

function renderInlineTokens(tokens: InlineToken[]) {
  return tokens.map((tok, idx) => {
    switch (tok.type) {
      case "bold":
        return (
          <strong key={idx} className="font-semibold text-[#0b2454]">
            {tok.text}
          </strong>
        );
      case "italic":
        return (
          <em key={idx} className="italic">
            {tok.text}
          </em>
        );
      case "link": {
        const isExternal = tok.href.startsWith("http://") || tok.href.startsWith("https://");
        if (isExternal) {
          return (
            <a
              key={idx}
              href={tok.href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900"
            >
              {tok.text}
            </a>
          );
        }
        return (
          <Link
            key={idx}
            href={tok.href}
            className="font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900"
          >
            {tok.text}
          </Link>
        );
      }
      default:
        return <span key={idx}>{tok.text}</span>;
    }
  });
}

/**
 * Renderiza conteúdo rico estruturado em React puro (zero dangerouslySetInnerHTML / zero XSS).
 */
export function RichArticleRenderer({ content }: { content: string }) {
  const blocks = parseRichArticleBlocks(content);

  if (blocks.length === 0) {
    return (
      <p className="text-sm italic text-slate-400">
        Comece a escrever para visualizar a formatação do artigo aqui.
      </p>
    );
  }

  return (
    <div className="space-y-5 text-[15px] leading-relaxed text-slate-700">
      {blocks.map((blk, idx) => {
        switch (blk.type) {
          case "h2":
            return (
              <h2
                key={idx}
                className="pt-2 font-serif text-2xl font-bold tracking-tight text-[#0b2454]"
              >
                {renderInlineTokens(parseInlineRichTokens(blk.text))}
              </h2>
            );
          case "h3":
            return (
              <h3 key={idx} className="pt-1 font-serif text-xl font-bold text-[#0b2454]">
                {renderInlineTokens(parseInlineRichTokens(blk.text))}
              </h3>
            );
          case "blockquote":
            return (
              <blockquote
                key={idx}
                className="rounded-r-xl border-l-4 border-blue-600 bg-blue-50/70 px-5 py-3.5 text-sm italic text-[#0b2454]"
              >
                {renderInlineTokens(parseInlineRichTokens(blk.text))}
              </blockquote>
            );
          case "ul":
            return (
              <ul key={idx} className="list-disc space-y-1.5 pl-6">
                {blk.items.map((item, i) => (
                  <li key={i}>{renderInlineTokens(parseInlineRichTokens(item))}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={idx} className="list-decimal space-y-1.5 pl-6">
                {blk.items.map((item, i) => (
                  <li key={i}>{renderInlineTokens(parseInlineRichTokens(item))}</li>
                ))}
              </ol>
            );
          case "image":
            return (
              <figure
                key={idx}
                className="overflow-hidden rounded-xl border border-blue-100 bg-slate-50"
              >
                <div className="relative aspect-[16/9] w-full">
                  <Image
                    src={blk.url}
                    alt={blk.alt || "Imagem do artigo"}
                    fill
                    unoptimized
                    className="object-cover"
                  />
                </div>
                {blk.alt && (
                  <figcaption className="px-4 py-2 text-center text-xs text-slate-500">
                    {blk.alt}
                  </figcaption>
                )}
              </figure>
            );
          case "video":
            return (
              <div
                key={idx}
                className="overflow-hidden rounded-xl border border-blue-100 bg-black shadow-sm"
              >
                <div className="relative aspect-video w-full">
                  <iframe
                    src={blk.embedUrl}
                    title="Vídeo incorporado"
                    className="h-full w-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
              </div>
            );
          default:
            return (
              <p key={idx}>{renderInlineTokens(parseInlineRichTokens(blk.text))}</p>
            );
        }
      })}
    </div>
  );
}
