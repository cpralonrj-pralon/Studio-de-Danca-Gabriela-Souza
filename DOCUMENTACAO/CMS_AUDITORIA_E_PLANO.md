# Auditoria Técnica (FASE 0) e Plano de Evolução — CMS e Autonomia do Website | BalletTicket

> **Data da Auditoria:** 12/12/2026
> **Escopo:** Auditoria exclusiva do ecossistema do Website Institucional, CMS atual, Storage, Autenticação/RBAC e RLS no repositório existente **BalletTicket V2.0**, sem alterações estruturais nem migrations executadas nesta fase.

---

## 1. Diagnóstico do Estado Atual do Website e CMS

### 1.1. Estrutura Pública Atual (`/` e `/site/*`)
O website institucional já está implementado na identidade **Azul e Branco** (modelado na estrutura de conversão da StudioK) com **11 rotas públicas** em `src/app/(public)/site/*` + raiz `src/app/page.tsx`:
- `/` e `/site` — Página Principal (`PublicHomeView` com Hero em Azul e Branco usando `/images/hero-dance-blue.jpg`, Comparativo, Modalidades, Splits Zig-Zag, Professores, Galeria, Grade Interativa `PublicScheduleMatrix`, Notícias, Localização e CTA Final).
- `/site/sobre`, `/site/modalidades`, `/site/turmas`, `/site/professores`, `/site/galeria`, `/site/espetaculos`, `/site/noticias`, `/site/contato`, `/site/aula-experimental`, `/site/pre-matricula`.
- Componentes reutilizáveis: `PublicSiteShell`, `PublicFloatingActions`, `PublicHomeView`, `PublicScheduleMatrix`, `PublicLeadForm`.
- **Carregamento dinâmico:** `force-dynamic` + `getPublicWebsiteData()` já leem do PostgreSQL em tempo real sem depender de novo deploy.

### 1.2. Estrutura Administrativa Atual (`/admin/website`)
- Rota única `/admin/website` (`WebsiteCmsManager`) com 4 abas simples: **Leads**, **Páginas & SEO** (apenas 3 páginas fixas: `home`, `sobre`, `contato`), **Notícias** (textarea simples sem editor rico, sem categorias/tags normalizadas, sem agendamento nem aprovação) e **Galeria** (cadastro por URL sem grade visual nem controle de uso).
- Recém-preparados (ainda não integrados ao editor):
  - Route Handler `src/app/api/website/upload/route.ts` (upload server-side validado para bucket `website-media`).
  - Componente `src/components/website/cms-image-field.tsx` (upload com pré-visualização).

### 1.3. Banco de Dados e Storage Existentes (Reaproveitáveis)
- **Migration `0006_identity_rbac_v2.sql`:** já possui `roles`, `permissions`, `role_permissions`, `user_permissions` (permissões granulares por usuário!), `school_settings` e `audit_logs`.
- **Migration `0011_website_cms_and_leads.sql`:** já possui:
  - `website_pages` (com `slug`, `title`, `subtitle`, `hero_banner_url`, `content_json`, `seo_title`, `seo_description`, `seo_og_image_url`, `is_published`)
  - `website_posts` (com `slug`, `title`, `excerpt`, `content`, `cover_image_url`, `category`, `status` [`draft`, `published`, `archived`], `published_at`, `seo_title`, `seo_description`)
  - `website_galleries` e `website_media` (`gallery_id`, `title`, `alt_text`, `media_type`, `storage_path`, `public_url`, `display_order`)
  - `leads` e `lead_history` (funil completo + RPC `convert_lead_to_student` anti-duplicidade — **preservar 100% intacto!**)
  - Bucket `website-media` no Supabase Storage (`public = TRUE`, 5 MB, JPG/PNG/WebP).

### 1.4. Segurança, Autenticação e RLS Atual
- Autenticação Supabase Auth + `src/lib/auth/session.ts` + `src/lib/auth/permissions.ts` + `src/proxy.ts`.
- Atualmente existem apenas 2 permissões genéricas de website (`website:view` e `website:manage`) vinculadas a `admin`, `communication` e `secretary` (somente leitura para leads).
- `communication` já está isolado de Financeiro (`billing:*`, `finance:*`), Alunos (`students:*`) e Bilheteria (`box_office:sell`, `sales:*`).

---

## 2. Mapeamento de Gaps (O que já existe vs. Requisitos do Prompt Mestre CMS)

| Área | Situação Atual | O que falta implementar |
| :--- | :--- | :--- |
| **Submódulos de Navegação** | 1 tela `/admin/website` com 4 abas | Módulo **Gestão do Website** com 10 submódulos estruturados (`/admin/website/*`: Visão Geral, Página Principal, Páginas Institucionais, Blog, Cursos/Modalidades, Biblioteca de Mídia, Menu e Navegação, SEO, Histórico de Versões, Publicação e Aprovação) + preservação da aba de Leads |
| **Editor Visual da Home** | Textos da Home majoritariamente fixos em código (`PublicHomeView`) | Editor visual por **blocos predefinidos** (`website_home_sections`) com arrastar-e-soltar, ocultar/duplicar/adicionar/remover blocos, rascunho vs publicado, e pré-visualização **Desktop / Tablet / Celular** |
| **Blog Completo** | Textarea simples, sem `/site/noticias/[slug]` | Editor de texto rico seguro (negrito, itálico, títulos, listas, citações, links, imagens da biblioteca, vídeos YouTube/Vimeo permitidos), categorias e tags normalizadas, 5 status (`draft`, `pending_approval`, `scheduled`, `published`, `archived`), salvamento automático, prévia, agendamento e página pública `/site/noticias/[slug]` |
| **Páginas Institucionais** | 3 slugs fixos (`home`, `sobre`, `contato`) | CRUD completo com criação a partir de **modelos predefinidos** (Quem Somos, Nossa História, Estrutura, FAQ, Eventos, etc.), URL amigável dinâmica (`/site/p/[slug]` + páginas existentes), rascunho/publicado e SEO individual |
| **Biblioteca de Mídia** | Cadastro por URL sem dimensões/categorias/proteção | Grade visual pesquisável, categorias, upload JPG/PNG/WebP/SVG sanitizado, registro de dimensões/formato/tamanho/alt-text, **seletor reutilizável direto dos editores** e **bloqueio de exclusão se a imagem estiver em uso** |
| **Menu e Navegação** | Array fixo `SITE_LINKS` em `public-site-shell.tsx` | Tabela `website_navigation_items` com CRUD, reordenação, submenus (`parent_id`), ocultar/mostrar, links internos e externos sincronizados com o menu desktop e mobile |
| **SEO & Cache** | Apenas `generateMetadata` na raiz | `src/app/sitemap.ts` (`sitemap.xml`), `src/app/robots.ts` (`robots.txt`), Open Graph completo, `noindex` por página, e revalidação automática (`revalidatePath` / `revalidateTag`) sem novo deploy |
| **Fluxo de Aprovação & Versões** | Publicação direta sem histórico nem rollback | Fluxo configurável (`Rascunho → Prévia → Aguardando aprovação → Aprovado → Publicado`), tabela `website_content_versions`, `website_publication_logs` e **restauração auditada de versões anteriores** |
| **Permissões Granulares** | Apenas `website:view` e `website:manage` | 10 permissões granulares (`website.view`, `website.edit_home`, `website.edit_pages`, `website.manage_blog`, `website.manage_media`, `website.manage_navigation`, `website.manage_seo`, `website.publish`, `website.approve`, `website.restore_versions`) integradas a `user_permissions` (overrides por colaborador) e RLS |

---

## 3. Estratégia de Banco de Dados (Zero Duplicação / Não Destrutiva)

Reutilizaremos integralmente as tabelas de `0011` (`website_pages`, `website_posts`, `website_galleries`, `website_media`, `leads`, `lead_history`) e de `0006` (`permissions`, `role_permissions`, `user_permissions`, `audit_logs`), aplicando uma única migration aditiva **`supabase/migrations/0013_website_cms_enterprise.sql`**:

1. **Extensão aditiva de tabelas existentes:**
   - `website_post_status`: adicionar valores `'pending_approval'` e `'scheduled'`.
   - `website_pages`: adicionar `status` (`draft`/`pending_approval`/`published`/`archived`), `template_key`, `draft_content_json`, `allow_indexing`, `published_at`, `approved_by`, `approved_at`.
   - `website_posts`: adicionar `subtitle`, `category_id`, `author_name`, `featured_image_alt`, `draft_content`, `scheduled_for`, `allow_indexing`, `approved_by`, `approved_at`.
   - `website_media`: adicionar `category`, `mime_type`, `file_size_bytes`, `width`, `height`, `is_active`.
2. **Novas tabelas estritamente necessárias:**
   - `website_home_sections` (blocos ordenáveis com `draft_config` e `published_config`, `section_type`, `is_visible`, `display_order`, `status`)
   - `website_blog_categories`, `website_blog_tags`, `website_blog_post_tags`
   - `website_navigation_items` (com `parent_id` para submenus)
   - `website_content_versions` (snapshot anterior/novo + restaurar versão)
   - `website_publication_logs` (auditoria de publicações/aprovações)
   - `website_cms_settings` (workflow de aprovação, SEO global, `robots_allow_indexing`)
3. **Permissões granulares & RLS:**
   - Seed das 10 permissões `website.*` em `public.permissions` e `public.role_permissions`.
   - Função SQL `public.user_has_permission(p_permission TEXT)` consultando `role_permissions` + `user_permissions` (permitindo ao Admin definir exatamente quem pode apenas criar rascunhos vs. aprovar e publicar!).
   - Políticas RLS impedindo edição/publicação sem a permissão granular correspondente e mantendo isolamento total de Financeiro, Alunos e Bilheteria.

---

## 4. Plano de Execução por Fases (Aguardando Aprovação)

| Fase | Entregas Principais | Complexidade |
| :---: | :--- | :---: |
| **FASE 1 — Fundação do CMS** | Migration `0013_website_cms_enterprise.sql` (tabelas, permissões `website.*`, `user_has_permission`, RLS), Storage JPG/PNG/WebP/SVG sanitizado, layout do módulo **Gestão do Website** com os 10 submódulos e Dashboard do CMS (`/admin/website`). | Alta |
| **FASE 2 — Editor Visual da Página Principal** | Editor por blocos predefinidos (`/admin/website/pagina-principal`) com Drag & Drop, ocultar/duplicar/adicionar/remover (Hero, Sobre, Diferenciação, Cursos/Modalidades, Professores, Depoimentos, Eventos, Galeria, Grade, Contato, CTA), rascunho vs publicado, pré-visualização Desktop/Tablet/Mobile e renderização dinâmica em `/` e `/site`. | Alta |
| **FASE 3 — Gerenciador Completo de Blog** | `/admin/website/blog` com pesquisa/filtros, editor rico seguro (formatação, listas, citações, links, imagens da biblioteca e vídeos permitidos), categorias/tags, autosave, prévia, 5 status (incluindo agendamento e aprovação) e página pública `/site/noticias/[slug]`. | Alta |
| **FASE 4 — Páginas Institucionais & Cursos** | `/admin/website/paginas` (CRUD completo + modelos predefinidos + rota dinâmica `/site/p/[slug]`) e `/admin/website/cursos` (curadoria de cursos/modalidades exibidos no site sem duplicar a Gestão Escolar). | Média |
| **FASE 5 — Biblioteca de Mídia & Menu** | `/admin/website/midia` (grade visual, busca, categorias, dimensões/tamanho, alt-text, seletor reutilizável nos editores e proteção contra exclusão de imagem em uso) + `/admin/website/navegacao` (editor de menu/submenus sincronizado com desktop e mobile). | Média |
| **FASE 6 — Publicação, Aprovação, Versões & SEO** | `/admin/website/historico` (diff/versões + restauração auditada), `/admin/website/publicacao` (regras de aprovação e permissões por colaborador), `/admin/website/seo` + `sitemap.xml` + `robots.txt` + revalidação automática de cache sem deploy. | Alta |
| **FASE 7 — Testes, Homologação & Documentação Final** | Cobertura dos 18 cenários obrigatórios da Seção 15 (unitários + E2E Playwright incluindo responsividade mobile e bloqueio de permissões) + criação dos 6 documentos finais (`CMS_ARQUITETURA.md`, `CMS_REGRAS_DE_NEGOCIO.md`, `CMS_BANCO_DE_DADOS.md`, `CMS_PERMISSOES.md`, `CMS_TESTES.md`, `CMS_STATUS.md`). | Média |

---

## 5. Decisões Técnicas Recomendadas (Para Validação)

1. **Editor Rico do Blog sem dependências pesadas desnecessárias:** construir um editor de texto rico limpo em React/TypeScript estruturado em **blocos/Markdown seguro** (com barra visual de negrito, itálico, H2/H3, listas, citações, links, seletor de imagens da Biblioteca e embed validado de YouTube/Vimeo — zero HTML arbitrário, imune a XSS e sem inflar o bundle!).
2. **Reutilização de `website_posts`:** evoluir a tabela já existente `public.website_posts` (em vez de criar uma tabela paralela `website_blog_posts`) preservando todas as notícias já criadas e mantendo integridade com o restante do projeto.
3. **Permissões granulares via `user_permissions` (já existente em `0006`):** usar o perfil `communication` + overrides individuais em `user_permissions` (editáveis em `/admin/website/publicacao`) para distinguir facilmente **Gestor de Conteúdo** (publica/aprova), **Editor** (rascunho/envia para aprovação) e **Visualizador** (apenas leitura/prévia) sem quebrar o enum `user_role` nem os módulos existentes.
