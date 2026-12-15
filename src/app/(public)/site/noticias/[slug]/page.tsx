import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarDays, Tag, User } from "lucide-react";
import { RichArticleRenderer } from "@/components/cms/rich-article-renderer";
import { formatDateBR } from "@/lib/formatters";
import { getPublicPostBySlug } from "@/lib/queries/website";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const result = await getPublicPostBySlug(slug);
  if (!result) {
    return { title: "Artigo não encontrado" };
  }

  const { post, school } = result;
  const title = post.seo_title || `${post.title} | ${school.name}`;
  const description =
    post.seo_description || post.subtitle || post.excerpt || post.content.slice(0, 155);

  return {
    title,
    description,
    robots: post.allow_indexing === false ? { index: false, follow: false } : undefined,
    openGraph: {
      title,
      description,
      type: "article",
      publishedTime: post.published_at ?? undefined,
      images: post.cover_image_url ? [{ url: post.cover_image_url, alt: post.title }] : undefined,
    },
  };
}

export default async function SiteNoticiaDetalhePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await getPublicPostBySlug(slug);
  if (!result) notFound();

  const { post, school, relatedPosts } = result;

  return (
    <div className="bg-white">
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-10 md:py-14">
        <Link
          href="/site/noticias"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar para o Blog
        </Link>

        <header className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
            <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">
              {post.category}
            </Badge>
            {post.published_at && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5 text-blue-600" />
                {formatDateBR(post.published_at.slice(0, 10))}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <User className="h-3.5 w-3.5 text-blue-600" />
              {post.author_name || school.name}
            </span>
          </div>

          <h1 className="font-serif text-3xl font-bold leading-tight tracking-tight text-[#0b2454] md:text-5xl">
            {post.title}
          </h1>

          {post.subtitle && (
            <p className="text-base leading-relaxed text-slate-600 md:text-lg">{post.subtitle}</p>
          )}
        </header>

        {post.cover_image_url && (
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl border border-blue-100 bg-slate-100 shadow-sm">
            <Image
              src={post.cover_image_url}
              alt={post.featured_image_alt || post.title}
              fill
              priority
              unoptimized
              className="object-cover"
            />
          </div>
        )}

        <article className="prose-container">
          <RichArticleRenderer content={post.content} />
        </article>

        {post.tags && post.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-blue-100 pt-6">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
              <Tag className="h-3.5 w-3.5" />
              Tags:
            </span>
            {post.tags.map((t) => (
              <Badge key={t.id} variant="secondary" className="bg-blue-50 text-blue-800">
                #{t.name}
              </Badge>
            ))}
          </div>
        )}

        {/* CTA institucional */}
        <Card className="border-blue-200 bg-gradient-to-r from-[#0b2454] to-[#1d4ed8] text-white">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div className="space-y-1">
              <p className="font-serif text-xl font-bold">
                Quer viver a dança de perto na {school.name}?
              </p>
              <p className="text-xs text-blue-100/90">
                Agende uma aula experimental gratuita e conheça nossos professores e turmas.
              </p>
            </div>
            <Button
              asChild
              className="rounded-full bg-white text-xs font-bold text-[#0b2454] hover:bg-blue-50"
            >
              <Link href="/site/aula-experimental">
                Agendar aula experimental
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        {/* Artigos relacionados */}
        {relatedPosts.length > 0 && (
          <section className="space-y-4 border-t border-blue-100 pt-8">
            <h2 className="font-serif text-2xl font-bold text-[#0b2454]">Leia também</h2>
            <div className="grid gap-4 md:grid-cols-3">
              {relatedPosts.map((rel) => (
                <Link key={rel.id} href={`/site/noticias/${rel.slug}`} className="group block">
                  <Card className="h-full border-blue-100 bg-white transition group-hover:border-blue-300">
                    <CardHeader>
                      <Badge
                        variant="outline"
                        className="w-fit border-blue-200 text-[10px] text-blue-700"
                      >
                        {rel.category}
                      </Badge>
                      <CardTitle className="mt-1 font-serif text-base text-[#0b2454] group-hover:text-blue-700">
                        {rel.title}
                      </CardTitle>
                      <CardDescription className="line-clamp-2 text-xs">
                        {rel.subtitle || rel.excerpt || rel.content.slice(0, 100)}
                      </CardDescription>
                    </CardHeader>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
