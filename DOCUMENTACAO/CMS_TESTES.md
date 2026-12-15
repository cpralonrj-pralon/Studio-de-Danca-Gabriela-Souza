# Plano e Relatório de Testes — CMS BalletTicket

> **Última atualização:** 13/12/2026  
> **Ferramentas:** Vitest (unitários), Playwright Chromium (E2E em servidor de produção Next.js), TypeScript (`tsc --noEmit`) e ESLint (`eslint .`).

---

## 1. Matriz de Cobertura dos 18 Cenários Obrigatórios

| # | Cenário Obrigatório | Cobertura Automatizada | Arquivo de Teste |
| :---: | :--- | :--- | :--- |
| 1 | Alterar o título da página principal | Unitário (validação de bloco Hero e rascunho) | `cms-phase2-home-editor.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 2 | Substituir uma imagem | Unitário (substituição + detecção de referência em uso) | `cms-phase5-media-and-nav.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 3 | Criar uma nova seção | Unitário (12 blocos predefinidos + schema de adição) | `cms-phase2-home-editor.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 4 | Ocultar uma seção | Unitário (flag `is_visible = false` sem perda de rascunho) | `cms-phase7-mandatory-scenarios.test.ts` |
| 5 | Reordenar seções | Unitário (`reorderHomeSectionsSchema` com UUIDs ordenados) | `cms-phase2-home-editor.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 6 | Criar um artigo | Unitário (criação, slug automático e parser rico seguro) | `cms-phase3-blog.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 7 | Editar um artigo existente | Unitário (edição por ID mantendo slug e SEO) | `cms-phase3-blog.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 8 | Publicar um artigo | Unitário (status `published` + visibilidade no sitemap) | `cms-phase6-seo-and-governance.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 9 | Agendar uma publicação | Unitário (status `scheduled`: oculto no futuro, publicado quando vencido) | `cms-phase6-seo-and-governance.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 10 | Salvar um rascunho | Unitário (rascunho isolado da versão pública e excluído do sitemap) | `cms-phase6-seo-and-governance.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 11 | Editar uma página institucional | Unitário (modelos prontos, sanitização de links, `/site/p/[slug]` e `/site/sobre`) | `cms-phase4-pages-and-courses.test.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 12 | Restaurar uma versão anterior | Unitário (nova entrada `restored` sem apagar histórico) | `cms-phase7-mandatory-scenarios.test.ts` |
| 13 | Publicar sem novo deploy | Unitário + E2E (carregamento dinâmico de banco + revalidação imediata) | `cms-flows.spec.ts`, `cms-phase7-mandatory-scenarios.test.ts` |
| 14 | Bloquear usuário sem permissão | Unitário (RBAC + overrides negativos) + E2E (redirecionamento `/admin/website/*` → `/login`) | `cms-phase1-foundation.test.ts`, `cms-phase7-mandatory-scenarios.test.ts`, `cms-flows.spec.ts` |
| 15 | Impedir acesso indevido ao Storage | Unitário (sanitização estrita de SVG) + E2E (`POST /api/website/upload` sem auth → HTTP `403`) | `cms-phase1-foundation.test.ts`, `cms-phase7-mandatory-scenarios.test.ts`, `cms-flows.spec.ts` |
| 16 | Validar funcionamento no celular | E2E Playwright viewport mobile (`390×844`) verificando `scrollWidth <= clientWidth + 2` em `/site`, `/site/modalidades` e `/site/noticias` | `cms-flows.spec.ts` |
| 17 | Validar SEO e URLs públicas | Unitário (`buildPublicSitemapEntries`, `buildPublicRobotsConfig`) + E2E (`/sitemap.xml`, `/robots.txt`, `<title>` nas rotas públicas) | `cms-phase6-seo-and-governance.test.ts`, `cms-flows.spec.ts` |
| 18 | Garantir que alterações não afetem bilheteria, alunos ou financeiro | Unitário (isolamento total de `communication` + suites intactas de Bilheteria, Escolar e Financeiro) + E2E (rotas protegidas) | `cms-phase7-mandatory-scenarios.test.ts`, `cms-flows.spec.ts`, `v2-flows.spec.ts` |

---

## 2. Como Executar a Bateria Completa

```bash
npm run typecheck   # Verificação estrita de tipos TypeScript
npm run lint        # ESLint (0 erros / 0 warnings)
npm test            # Suíte completa Vitest (CMS + Escolar + Financeiro + Bilheteria)
npm run build       # Build de produção Next.js 16 (App Router + /sitemap.xml + /robots.txt)
npm run test:e2e    # Suíte Playwright E2E (v2-flows.spec.ts + cms-flows.spec.ts)
```

---

## 3. Roteiro de Homologação com Colaboradores da Escola

1. Acessar `/admin/website` com usuário **Administrador** ou **Gestor de Conteúdo**.
2. Em `/admin/website/pagina-principal`, editar um título ou imagem do Hero, alternar a prévia **Desktop / Tablet / Celular**, salvar rascunho e clicar em **Publicar Página Principal**; confirmar atualização imediata em `/site` (sem deploy).
3. Em `/admin/website/blog`, criar um artigo com capa da Biblioteca de Mídia, categoria e tag; testar **Salvar Rascunho**, **Agendar** e **Publicar**; verificar exibição em `/site/noticias`.
4. Em `/admin/website/paginas`, criar uma página a partir de um modelo pronto (ex: *Perguntas Frequentes*), publicar e acessar `/site/p/perguntas-frequentes`.
5. Em `/admin/website/midia`, enviar uma imagem, verificar dimensões/tamanho e confirmar que o sistema bloqueia exclusão de imagens em uso.
6. Em `/admin/website/navegacao`, reordenar ou criar um submenu e verificar o menu público no desktop e no celular.
7. Em `/admin/website/historico`, inspecionar o diff de uma alteração e executar **Restaurar versão** confirmando que o histórico anterior permanece preservado.
8. Em `/admin/website/publicacao`, testar a fila de aprovação com um colaborador no preset **Editor** e confirmar que ele não enxerga Alunos, Financeiro ou Bilheteria.
