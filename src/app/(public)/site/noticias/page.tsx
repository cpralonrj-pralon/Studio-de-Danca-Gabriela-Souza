import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarDays, User } from "lucide-react";
import { formatDateBR } from "@/lib/formatters";
import { getPublicWebsiteData } from "@/lib/queries/website";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function SiteNoticiasPage({
  searchParams,
}: {
  searchParams: Promise<{ categoria?: string }>;
}) {
  const data = await getPublicWebsiteData();
  if (!data) return null;

  const params = await searchParams;
  const activeCategory = params.categoria?.trim() || "";

  const categories = Array.from(new Set(data.posts.map((p) => p.category).filter(Boolean)));
  const filteredPosts = activeCategory
    ? data.posts.filter((p) => p.category.toLowerCase() === activeCategory.toLowerCase())
    : data.posts;

  return (
    <div className="bg-white">
      <section className="border-b border-blue-100 bg-gradient-to-br from-[#061333] via-[#0e2a66] to-[#1d4ed8] py-16 text-white">
        <div className="mx-auto max-w-6xl space-y-3 px-4">
          <span className="inline-flex rounded-full border border-sky-300/35 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-100">
            Blog &amp; Novidades
          </span>
          <h1 className="font-serif text-4xl font-bold tracking-tight">
            Blog da {data.school.name}
          </h1>
          <p className="max-w-2xl text-sm text-blue-100/90 md:text-base">
            Artigos, dicas de dança, bastidores de espetáculos e comunicados oficiais da nossa
            escola.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-6xl space-y-8 px-4 py-12">
        {categories.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/site/noticias"
              className={`rounded-full border px-3.5 py-1 text-xs font-semibold transition ${
                !activeCategory
                  ? "border-blue-700 bg-blue-700 text-white"
                  : "border-blue-200 bg-white text-blue-800 hover:bg-blue-50"
              }`}
            >
              Todos ({data.posts.length})
            </Link>
            {categories.map((cat) => (
              <Link
                key={cat}
                href={`/site/noticias?categoria=${encodeURIComponent(cat)}`}
                className={`rounded-full border px-3.5 py-1 text-xs font-semibold transition ${
                  activeCategory.toLowerCase() === cat.toLowerCase()
                    ? "border-blue-700 bg-blue-700 text-white"
                    : "border-blue-200 bg-white text-blue-800 hover:bg-blue-50"
                }`}
              >
                {cat}
              </Link>
            ))}
          </div>
        )}

        {filteredPosts.length === 0 ? (
          <Card className="border-blue-100 bg-white">
            <CardContent className="py-16 text-center text-sm text-slate-500">
              Nenhum artigo publicado nesta categoria ainda.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {filteredPosts.map((post) => (
              <Link
                key={post.id}
                href={`/site/noticias/${post.slug}`}
                className="group block h-full"
              >
                <Card className="flex h-full flex-col overflow-hidden border-blue-100 bg-white shadow-xs transition group-hover:-translate-y-0.5 group-hover:border-blue-300 group-hover:shadow-md">
                  {post.cover_image_url ? (
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
                      <Image
                        src={post.cover_image_url}
                        alt={post.featured_image_alt || post.title}
                        fill
                        unoptimized
                        className="object-cover transition duration-500 group-hover:scale-105"
                      />
                    </div>
                  ) : (
                    <div className="flex h-40 items-center justify-center bg-gradient-to-br from-[#0b2454] to-[#1d4ed8] px-4 text-center font-serif text-lg font-bold text-white/90">
                      {post.category}
                    </div>
                  )}

                  <CardHeader className="flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <Badge
                        variant="outline"
                        className="border-blue-200 text-[10px] text-blue-700"
                      >
                        {post.category}
                      </Badge>
                      {post.published_at && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3 w-3" />
                          {formatDateBR(post.published_at.slice(0, 10))}
                        </span>
                      )}
                    </div>
                    <CardTitle className="font-serif text-xl text-[#0b2454] transition group-hover:text-blue-700">
                      {post.title}
                    </CardTitle>
                    <CardDescription className="line-clamp-3 text-xs leading-relaxed text-slate-600">
                      {post.subtitle || post.excerpt || post.content.slice(0, 150)}
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="flex items-center justify-between border-t border-blue-50 pt-3 text-xs">
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <User className="h-3 w-3" />
                      {post.author_name || data.school.name}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-blue-700">
                      Ler artigo
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
