# Banco de Dados e Storage — CMS BalletTicket

> **Última atualização:** 13/12/2026  
> **Migration principal:** `supabase/migrations/0013_website_cms_enterprise.sql` (100% aditiva e não-destrutiva, aplicada em produção).

---

## 1. Estratégia de Evolução (Zero Duplicação)

A modelagem do CMS estendeu as tabelas já existentes do BalletTicket V2.0 (`website_pages`, `website_posts`, `website_media`, `permissions`, `role_permissions`, `user_permissions`) e adicionou somente as tabelas novas estritamente necessárias, mantendo `school_id` em todas as entidades para compatibilidade futura com SaaS multi-escola.

Nenhuma tabela de Bilheteria, Gestão Escolar, Financeiro ou Portal foi alterada ou removida.

---

## 2. Tabelas e Relacionamentos do Domínio CMS

### 2.1 Tabelas Estendidas (Aditivas)

| Tabela | Colunas Adicionadas na Migration `0013` | Finalidade |
| :--- | :--- | :--- |
| `website_pages` | `status` (`website_page_status`), `template_key`, `draft_content_json`, `allow_indexing`, `published_at`, `approved_by`, `approved_at` | Workflow de rascunho/aprovação/publicação, modelos prontos e controle de indexação SEO |
| `website_posts` | `subtitle`, `category_id` (FK), `author_name`, `featured_image_alt`, `draft_content`, `scheduled_for`, `allow_indexing`, `approved_by`, `approved_at` | Blog completo com agendamento, categorias estruturadas, autor e SEO |
| `website_media` | `category`, `mime_type`, `file_size_bytes`, `width`, `height`, `is_active` | Metadados visuais, filtros por categoria e controle da Biblioteca de Mídia |

### 2.2 Novas Tabelas Criadas na Migration `0013`

| Tabela | Chave / Índices Principais | Finalidade |
| :--- | :--- | :--- |
| `website_home_sections` | `id` (UUID), `idx_website_home_sections_school_order (school_id, display_order)` | Blocos configuráveis da Página Principal com `draft_config` e `published_config` separados |
| `website_blog_categories` | `UNIQUE (school_id, slug)` | Categorias do Blog com cor e descrição |
| `website_blog_tags` | `UNIQUE (school_id, slug)` | Tags reutilizáveis do Blog |
| `website_blog_post_tags` | `PRIMARY KEY (post_id, tag_id)` | Relação N:N entre artigos e tags |
| `website_navigation_items` | `idx_website_nav_school_loc_order (school_id, location, display_order)`, `parent_id` (self-FK) | Itens de menu (`header` e `footer`), submenus, ordem e visibilidade |
| `website_content_versions` | `idx_website_versions_entity (school_id, entity_type, entity_id, version_number DESC)` | Histórico imutável de versões (`previous_data`, `new_data`, `change_type`, `actor_id`) |
| `website_publication_logs` | `idx_website_pub_logs_school_created (school_id, created_at DESC)` | Auditoria de submissões, aprovações, publicações, agendamentos e restaurações |
| `website_cms_settings` | `PRIMARY KEY (school_id)` | Política de aprovação (`require_approval_to_publish`), SEO padrão, Open Graph e `robots_allow_indexing` |

---

## 3. Enums Criados / Estendidos

- `website_post_status`: `draft`, `pending_approval`, `scheduled`, `published`, `archived`.
- `website_page_status`: `draft`, `pending_approval`, `published`, `archived`.
- `website_home_section_type`: `hero`, `comparison`, `modalities`, `about_split`, `courses`, `teachers`, `testimonials`, `events`, `gallery`, `schedule`, `contact`, `cta_final`.

---

## 4. Segurança no Banco (RLS e Função Auxiliar)

- Função SQL `public.user_has_cms_permission(p_school_id UUID, p_permission_code TEXT)`:
  1. Concede acesso total para perfil `admin` da mesma escola.
  2. Avalia override explícito em `public.user_permissions` (se existir, prevalece sobre o default do perfil).
  3. Caso contrário, consulta `public.role_permissions` para o `role` do usuário autenticado.
- Todas as tabelas do CMS possuem **RLS habilitado**:
  - Visitantes anônimos (`anon`) têm acesso `SELECT` **exclusivamente** a registros publicados/visíveis (`status = 'published'`, `is_published = true`, `is_visible = true`, ou posts agendados com `scheduled_for <= NOW()`).
  - Rascunhos, versões anteriores (`website_content_versions`), logs (`website_publication_logs`) e escrita (`INSERT` / `UPDATE` / `DELETE`) são bloqueados para visitantes e permitidos apenas a colaboradores autenticados com a permissão granular correspondente.

---

## 5. Supabase Storage (`website-media`)

- Bucket público para leitura de ativos publicados (`website-media`), organizado por `${school_id}/${folder}/${timestamp}-${uuid}.${ext}`.
- Todo upload e substituição de arquivo ocorre exclusivamente no servidor via `POST /api/website/upload`, exigindo sessão válida + permissão `website.manage_media`, validação de MIME (`image/jpeg`, `image/png`, `image/webp`, `image/svg+xml`), limite de 5 MB, sanitização de SVG e registro em `audit_logs`.
- Nenhum documento privado de alunos ou comprovantes financeiros compartilha este bucket.
