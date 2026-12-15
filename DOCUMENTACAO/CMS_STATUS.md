# Status da Evolução — CMS e Autonomia do Website | BalletTicket

> **Última atualização:** 13/12/2026  
> **Status Geral:** **100% Concluído e Homologado (Fases 0 a 7)**

| Fase | Descrição | Status |
| :---: | :--- | :---: |
| **FASE 0** | Auditoria técnica do website, banco, Storage, auth e RLS | **Concluída** |
| **FASE 1** | Fundação do CMS (migration `0013`, 10 permissões granulares, SVG sanitizado, 10 submódulos + Dashboard) | **Concluída** |
| **FASE 2** | Editor Visual da Página Principal por blocos (Drag & Drop + Prévia Desktop/Tablet/Celular + Biblioteca de Mídia + Publicação sem deploy) | **Concluída** |
| **FASE 3** | Gerenciador Completo de Blog (Editor rico seguro, categorias, tags, autosave, 5 status com agendamento, versões e `/site/noticias/[slug]` com SEO) | **Concluída** |
| **FASE 4** | Páginas Institucionais (6 modelos prontos, rascunho/publicação, versões, `/site/p/[slug]`, `/site/sobre`) e Vitrine de Cursos (`/admin/website/cursos` → `/site/modalidades`) | **Concluída** |
| **FASE 5** | Biblioteca de Mídia completa (dimensões, categorias, substituição, proteção contra exclusão em uso) e Editor de Menu/Submenus conectado ao site público | **Concluída** |
| **FASE 6** | Publicação, Aprovação, Histórico/Restauração Global de Versões, Matriz de Permissões, SEO, `sitemap.xml` e `robots.txt` | **Concluída** |
| **FASE 7** | Testes dos 18 cenários obrigatórios (Unit + E2E Playwright), homologação mobile/segurança e documentação final | **Concluída** |

---

## Documentação Completa do CMS
- `DOCUMENTACAO/CMS_AUDITORIA_E_PLANO.md`
- `DOCUMENTACAO/CMS_ARQUITETURA.md`
- `DOCUMENTACAO/CMS_REGRAS_DE_NEGOCIO.md`
- `DOCUMENTACAO/CMS_BANCO_DE_DADOS.md`
- `DOCUMENTACAO/CMS_PERMISSOES.md`
- `DOCUMENTACAO/CMS_TESTES.md`
- `DOCUMENTACAO/CMS_STATUS.md`

## Migração de Banco (Supabase)
- `supabase/migrations/0013_website_cms_enterprise.sql` — **Aplicada e validada**
