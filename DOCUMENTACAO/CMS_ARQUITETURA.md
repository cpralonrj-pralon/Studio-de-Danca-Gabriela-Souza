# Arquitetura do CMS — Gestão do Website | BalletTicket

> **Última atualização:** 13/12/2026  
> **Stack:** Next.js 16 (App Router + Turbopack), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, Zod, Supabase (PostgreSQL + Auth + Storage + RLS).

---

## 1. Visão Geral

O módulo **Gestão do Website (CMS)** foi construído nativamente dentro do BalletTicket V2.0, compartilhando autenticação, identidade visual (**Azul e Branco**), banco PostgreSQL, Storage e auditoria, sem interferir na Bilheteria Digital, Gestão Escolar, Financeiro Escolar ou Portal dos Responsáveis.

**Princípio Arquitetural Central:** todo o conteúdo público do website (blocos da Página Principal, artigos do Blog, páginas institucionais, vitrine de cursos, menu/submenus, mídias, SEO, `sitemap.xml` e `robots.txt`) é lido dinamicamente do PostgreSQL com revalidação imediata de cache (`revalidatePath`), garantindo **publicação instantânea sem necessidade de novo deploy**.

---

## 2. Mapa de Camadas e Diretórios

```text
src/
├── app/
│   ├── sitemap.ts                             # /sitemap.xml dinâmico (respeita robots_allow_indexing e noindex)
│   ├── robots.ts                              # /robots.txt dinâmico (protege /admin, /portal, /api, /comprovantes)
│   ├── api/website/upload/route.ts            # Upload seguro para Storage (JPG/PNG/WebP/SVG sanitizado, <= 5 MB)
│   ├── (admin)/admin/website/
│   │   ├── page.tsx                           # 1. Visão Geral (Dashboard CMS)
│   │   ├── pagina-principal/page.tsx          # 2. Editor Visual da Página Principal por blocos
│   │   ├── paginas/page.tsx                   # 3. Gerenciador de Páginas Institucionais
│   │   ├── blog/page.tsx                      # 4. Gerenciador Completo de Blog (categorias, tags, agendamento)
│   │   ├── cursos/page.tsx                    # 5. Vitrine de Cursos e Modalidades
│   │   ├── midia/page.tsx                     # 6. Biblioteca de Imagens e Mídia
│   │   ├── navegacao/page.tsx                 # 7. Editor de Menu Principal, Submenus e Rodapé
│   │   ├── seo/page.tsx                       # 8. Central de SEO e Indexação
│   │   ├── historico/page.tsx                 # 9. Histórico Global de Versões (diff e restauração)
│   │   ├── publicacao/page.tsx                # 10. Aprovação, Revalidação de Cache e Matriz de Permissões
│   │   └── leads/page.tsx                     # Leads, Agenda de Aulas Experimentais e WhatsApp
│   └── (public)/site/
│       ├── page.tsx                           # Home pública (blocos publicados do banco)
│       ├── noticias/page.tsx                  # Listagem do Blog com busca, categorias e tags
│       ├── noticias/[slug]/page.tsx           # Artigo público com SEO, Open Graph e texto rico seguro
│       ├── p/[slug]/page.tsx                  # Páginas institucionais dinâmicas
│       ├── sobre/page.tsx                     # Quem Somos / Sobre a Escola (conectada ao CMS)
│       ├── modalidades/page.tsx               # Vitrine de Cursos/Modalidades (conectada ao CMS)
│       └── ...                                # Turmas, Professores, Espetáculos, Galeria, Contato, Experimental, Pré-matrícula
├── actions/
│   ├── cms-home.actions.ts                    # CRUD, reordenação, visibilidade, duplicação, publicação e restauração da Home
│   ├── cms-blog.actions.ts                    # CRUD, autosave, categorias, tags, agendamento, publicação e versões do Blog
│   ├── cms-pages.actions.ts                   # Páginas institucionais, modelos prontos e Vitrine de Cursos
│   ├── cms-media.actions.ts                   # Metadados, proteção contra exclusão em uso e gerenciamento de mídia
│   ├── cms-navigation.actions.ts              # Menu, submenus, rodapé, reordenação e visibilidade
│   └── cms-governance.actions.ts              # SEO global, fila de aprovação, restauração global, cache e permissões
├── lib/cms/
│   ├── permissions.ts                         # 10 permissões granulares, 3 presets e resolução de overrides
│   ├── server-permissions.ts                  # Enforcement no servidor (requireCmsPermission / assertCmsActionPermission)
│   ├── versioning.ts                          # Versionamento imutável, logs de publicação e revalidação de cache
│   ├── home-blocks.ts                         # 12 blocos predefinidos, defaults seguros e sanitização de links
│   ├── rich-content.ts                        # Parser estruturado livre de HTML bruto/XSS e embeds YouTube/Vimeo
│   ├── page-templates.ts                      # 6 modelos institucionais prontos e resolução de URLs canônicas
│   ├── media-and-nav.ts                       # Varredura de referências em uso e árvore de navegação 2 níveis
│   ├── seo-and-governance.ts                  # Geradores de sitemap/robots e schemas Zod de governança
│   └── svg-sanitizer.ts                       # Sanitizador estrito de SVG (remove scripts, handlers on*, URIs perigosos)
└── components/cms/                            # Editores visuais, prévia responsiva (@container) e painéis administrativos
```

---

## 3. Fluxo de Publicação Sem Deploy

```mermaid
flowchart LR
  A["Colaborador edita conteúdo no Painel CMS"] --> B["Salva em rascunho (draft_config / draft_content)"]
  B --> C{"Exige aprovação ou usuário sem website.publish?"}
  C -- Sim --> D["Status: pending_approval (Fila de Aprovação)"]
  D --> E["Gestor/Admin aprova em /admin/website/publicacao"]
  C -- Não --> F["Publica diretamente (website.publish)"]
  E --> F
  F --> G["Grava snapshot em website_content_versions + website_publication_logs"]
  G --> H["revalidateAllWebsiteCmsPaths() atualiza / e /site imediatamente"]
  H --> I["Site público renderiza conteúdo novo sem novo deploy"]
```

---

## 4. Segurança e Isolamento Técnico

1. **Zero HTML/CSS arbitrário:** Colaboradores operam exclusivamente sobre blocos predefinidos e Markdown seguro (`parseRichArticleBlocks`), impossibilitando injeção de código ou quebra estrutural do site.
2. **Responsividade via Container Queries (`@container`):** Todos os blocos da Home e páginas institucionais usam Tailwind v4 `@container` (`@xl:`, `@2xl:`, `@4xl:`, `@5xl:`), garantindo fidelidade tanto em smartphones reais quanto na pré-visualização Desktop/Tablet/Celular (`390px`) dentro do editor.
3. **Resolução Segura da Escola Pública:** `resolvePublicSchool()` em `src/lib/queries/website.ts` garante que todas as rotas públicas e SEO (`sitemap.xml`, `robots.txt`, Blog, Páginas, Home) consultem a escola ativa oficial da operação.
4. **Isolamento de Build:** `next.config.ts` separa `.next-dev` (desenvolvimento) de `.next` (build de produção), evitando corrupção de chunks durante desenvolvimento paralelo.
