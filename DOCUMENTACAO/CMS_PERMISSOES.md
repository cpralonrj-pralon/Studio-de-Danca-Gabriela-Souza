# Permissões e Controle de Acesso — CMS BalletTicket

> **Última atualização:** 13/12/2026

---

## 1. Modelo de Defesa em Profundidade (3 Camadas)

Nenhuma permissão do CMS depende apenas da ocultação de botões na interface:

1. **Interface (UI):** menus, abas, botões de edição, publicação, aprovação e restauração são habilitados somente conforme o conjunto efetivo de permissões do usuário.
2. **Backend (Server Components, Server Actions e Route Handlers):** toda leitura de páginas do CMS executa `requireCmsPermission(...)`, toda mutação executa `assertCmsActionPermission(...)`, e `POST /api/website/upload` valida `ctx.can("website.manage_media")` (retornando HTTP `403` para não autorizados).
3. **Banco de Dados (PostgreSQL RLS):** a função `public.user_has_cms_permission(school_id, permission_code)` impõe as mesmas 10 permissões em todas as tabelas do CMS diretamente no PostgreSQL.

---

## 2. Catálogo das 10 Permissões Granulares

| Permissão | Finalidade |
| :--- | :--- |
| `website.view` | Consultar conteúdos, dashboard do CMS, histórico e prévias |
| `website.edit_home` | Editar blocos, ordem, visibilidade, textos e imagens da Página Principal |
| `website.edit_pages` | Criar e editar páginas institucionais e Vitrine de Cursos |
| `website.manage_blog` | Gerenciar artigos, categorias e tags do Blog |
| `website.manage_media` | Enviar, organizar, substituir e excluir imagens não utilizadas no Storage (`website-media`) |
| `website.manage_navigation` | Editar menu principal, rodapé e submenus |
| `website.manage_seo` | Configurar títulos SEO, meta descriptions, Open Graph, robots e sitemap |
| `website.publish` | Publicar, agendar e despublicar alterações no site público |
| `website.approve` | Aprovar conteúdos enviados por editores e configurar a política de aprovação |
| `website.restore_versions` | Restaurar versões anteriores a partir do histórico |

---

## 3. Perfis e Presets de Colaboradores

Em `/admin/website/publicacao`, o **Administrador** pode configurar qualquer colaborador com 1 clique via presets ou ajustar cada uma das 10 permissões individualmente (`public.user_permissions`):

| Preset / Perfil | Permissões Concedidas | Pode Publicar Direto? |
| :--- | :--- | :---: |
| **Administrador (`admin`)** | Todas as 10 permissões (fixo) | Sim |
| **Gestor de Conteúdo** | Todas as 10 permissões (`website.*`) | Sim + Aprova |
| **Editor** | `website.view`, `website.edit_home`, `website.edit_pages`, `website.manage_blog`, `website.manage_media`, `website.manage_seo` | Não (salva rascunho e solicita aprovação) |
| **Visualizador** | Apenas `website.view` | Não (somente leitura e prévias) |
| **Financeiro / Professor / Operador / Responsável** | Nenhuma permissão CMS por padrão | Não (bloqueado) |

---

## 4. Isolamento Rigoroso de Módulos

Colaboradores do perfil `communication` (equipe de conteúdo/website) **não têm acesso automático** a:
- Dados pessoais e fichas de alunos (`/admin/alunos`, `students:*`)
- Responsáveis e matrículas (`/admin/responsaveis`, `/admin/matriculas`)
- Financeiro escolar, cobranças, pagamentos e inadimplência (`/admin/financeiro`, `/admin/cobrancas`, `/admin/pagamentos`, `/admin/inadimplencia`, `/admin/recibos`, `billing:*`)
- Bilheteria digital e caixa (`/admin/bilheteria`, `/admin/vendas`, `box_office:sell`, `finance:view`)
- Configurações gerais do sistema (`/admin/configuracoes`, `settings:manage`)
- Portal dos Responsáveis (`/portal`)
