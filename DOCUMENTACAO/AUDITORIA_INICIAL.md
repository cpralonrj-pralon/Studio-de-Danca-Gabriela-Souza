# AUDITORIA INICIAL — BALLETTICKET (FASE 0 → V2.0)

> **Data da auditoria:** 12/12/2026  
> **Escopo:** Fase 0 (somente leitura e diagnóstico — nenhuma alteração destrutiva de código, schema ou dados de produção foi executada).  
> **Repositório:** `c:\Users\Claudio Pralon\Desktop\Projetos App\Bilheteria`

---

## 1. Diagnóstico Técnico Geral

O **BalletTicket V1** é uma aplicação web full-stack funcional e bem organizada para **bilheteria presencial de escolas de balé**, construída sobre **Next.js 16.5.0 (App Router + Turbopack)**, **React 19.3.1**, **TypeScript 5.8.3 (strict)**, **Tailwind CSS 4.3.5**, **Radix UI / shadcn/ui**, **Supabase (PostgreSQL + Auth + RLS)** e **Vitest 3.2.7**.

O núcleo de bilheteria (teatro, planta de 532 assentos do Teatro Bangu Shopping, estoque por espetáculo, venda atômica com lock pessimista, comprovantes web/PDF/e-mail, cancelamento auditado e relatórios CSV) encontra-se **implementado e operacional**.

Contudo, para evoluir com segurança para a **V2.0 (Plataforma Completa de Gestão Escolar + Financeiro de Mensalidades + Portal dos Responsáveis + Website Institucional + Bilheteria Integrada)**, a auditoria identificou:
1. **Vulnerabilidades críticas de segurança nas RPCs PostgreSQL (`SECURITY DEFINER`) e em rotas da aplicação** que precisam ser corrigidas já na Fase 1.
2. **Limitações de escala em consultas Supabase** (limite padrão de 1.000 linhas do PostgREST e filtros em memória) que já afetam indicadores a partir do 2º espetáculo.
3. **Bugs funcionais pontuais** (recuperação de senha PKCE sem troca de código, loop de redirecionamento para usuário inativo, fuso horário UTC vs `America/Sao_Paulo`, script `npm run lint` quebrado no Next 16).
4. **Conflitos arquiteturais a planejar antes de codificar a V2.0** (colisão de nomes de tabelas como `payments`, conflito de rotas `/espetaculos` e `/` entre painel administrativo e website público, e expansão do enum `user_role`).

### Resultado das Verificações Automatizadas (Estado Atual)

| Verificação | Comando | Resultado | Observação |
| :--- | :--- | :---: | :--- |
| TypeScript | `npm run typecheck` | **OK** | 0 erros (`strict: true`) |
| Build de Produção | `npm run build` | **OK** | Compilação Turbopack em ~2,5s; 18 rotas geradas |
| Testes Automatizados | `npm test` | **OK (parcial)** | 20 testes unitários passando; 1 teste de integração PostgreSQL ignorado (`DATABASE_URL` ausente) |
| Lint | `npm run lint` | **FALHA** | `next lint` foi removido no Next.js 16; ESLint não está instalado |
| Versionamento Git | `git status` | **AUSENTE** | Diretório não possui repositório `.git` inicializado |

---

## 2. Arquitetura Atual Identificada

### 2.1. Stack e Dependências (`package.json`)
- **Framework/UI:** `next@^16.1.6` (instalado `16.5.0`), `react@^19.3.1`, `react-dom@^19.3.1`, `tailwindcss@^4.3.5`, `@tailwindcss/postcss@^4.3.5`, `lucide-react@^0.511.0`, `recharts@^2.15.3`, `sonner@^2.0.3`, `class-variance-authority`, `clsx`, `tailwind-merge`, 13 primitivos `@radix-ui/react-*`.
- **Formulários e Validação:** `react-hook-form@^7.56.4`, `@hookform/resolvers@^5.0.1`, `zod@^3.25.28`.
- **Dados e Auth:** `@supabase/supabase-js@^2.49.4`, `@supabase/ssr@^0.6.1`, `pg@^8.16.0` (dev, usado em teste de integração).
- **Documentos e E-mail:** `jspdf@^3.0.1`, `qrcode@^1.5.4`, `nodemailer@^10.6.4` (`@types/nodemailer` está incorretamente em `dependencies` em vez de `devDependencies`).
- **Testes:** `vitest@^3.1.4` (instalado `3.2.7`). **Playwright não está instalado.**
- **Wrapper de execução:** `scripts/run-next.mjs` injeta `NODE_OPTIONS=--use-system-ca` para compatibilidade TLS no Windows.

### 2.2. Estrutura de Diretórios Existente

```text
src/
├── proxy.ts                         # Middleware Next.js 16 (sessão Supabase e proteção de rotas)
├── actions/                         # 6 arquivos de Server Actions (auth, customers, events, sales, settings, venue)
├── app/
│   ├── layout.tsx                   # Fontes Inter + Playfair Display + Toaster (sonner)
│   ├── page.tsx                     # Redirect fixo para /dashboard
│   ├── (auth)/                      # /login, /esqueci-senha, /redefinir-senha
│   ├── (dashboard)/                 # Layout autenticado (AppShell) + 12 rotas do painel
│   ├── comprovantes/[saleId]/       # Página de visualização/impressão/PDF de comprovante
│   └── api/reports/export/route.ts  # Route Handler GET para exportação CSV
├── components/
│   ├── ui/                          # 13 componentes shadcn/ui (Radix)
│   ├── layout/                      # AppShell (sidebar fixa + drawer mobile), PageHeader
│   ├── box-office/                  # BoxOfficeWorkspace (PDV 2 colunas)
│   ├── seat-map/                    # InteractiveSeatMap, SeatMapExplorer
│   ├── venue/                       # VenueConfigurator (editor completo da planta)
│   ├── events/                      # EventForm, EventPricingPanel, EventStatusBadge
│   ├── sales/                       # SalesManager, CancelSaleDialog
│   ├── receipts/                    # ReceiptDocument, SendReceiptEmailDialog
│   ├── customers/                   # CustomersManager
│   ├── dashboard/                   # DashboardCharts (Recharts)
│   ├── reports/                     # ReportsView
│   └── settings/                    # SettingsPanel
├── lib/
│   ├── auth/                        # session.ts, permissions.ts
│   ├── supabase/                    # server.ts, client.ts, middleware.ts, admin.ts
│   ├── queries/                     # analytics.ts, analytics-calculations.ts, sales.ts, sales-types.ts, venue-and-events.ts
│   ├── validations/                 # schemas.ts (Zod)
│   ├── email/                       # mailer.ts (SMTP + Resend), receipt-template.ts
│   ├── pdf/                         # receipt-pdf.ts (client), receipt-pdf-server.ts (server)
│   ├── venue-presets/               # teatro-bangu-shopping.ts (532 assentos)
│   ├── formatters.ts                # Moeda BRL (centavos), datas e labels de enums
│   ├── qrcode.ts                    # Geração de QR DataURL no cliente
│   └── utils.ts                     # Helper cn()
└── types/domain.ts                  # Tipagens TypeScript de todo o domínio V1

supabase/
├── config.toml                      # Configuração local (PG 15)
├── apply_all_migrations.sql         # Consolidado das migrations
└── migrations/
    ├── 0001_initial_schema.sql      # 15 tabelas, 12 enums, índices e triggers updated_at
    ├── 0002_rls_policies.sql        # RLS nas 15 tabelas + funções auxiliares SECURITY DEFINER
    ├── 0003_transactional_rpcs.sql  # 4 RPCs transacionais
    └── 0004_seed_teatro_bangu_helper.sql # Preset Teatro Bangu + bootstrap_school_admin
```

### 2.3. Inventário de Rotas Existentes (18 rotas)
- **Públicas / Auth:** `/` (redirect `/dashboard`), `/login`, `/esqueci-senha`, `/redefinir-senha`.
- **Painel (`(dashboard)`):** `/dashboard`, `/espetaculos`, `/espetaculos/novo`, `/espetaculos/[id]`, `/mapa-assentos`, `/mapa-assentos/configurar`, `/bilheteria`, `/vendas`, `/vendas/[id]`, `/clientes`, `/clientes/[id]`, `/financeiro`, `/relatorios`, `/configuracoes`.
- **Comprovante autenticado:** `/comprovantes/[saleId]`.
- **API:** `GET /api/reports/export`.

### 2.4. Banco de Dados Atual (15 Tabelas + 4 RPCs)
- **Identidade & Auditoria (3):** `schools`, `users`, `audit_logs`.
- **Teatro & Planta (5):** `venues`, `venue_floors`, `sectors`, `seating_rows`, `seats`.
- **Espetáculos & Inventário (2):** `events`, `event_seats`.
- **Clientes & Bilheteria (5):** `customers`, `sales`, `sale_items`, `payments`, `complimentary_tickets`.
- **RPCs:** `sync_event_seats`, `create_box_office_sale`, `cancel_sale`, `toggle_event_seat_block`, `create_default_teatro_bangu_venue`, `bootstrap_school_admin`.
- **Supabase Storage:** Não há buckets nem políticas de Storage configurados ainda.

### 2.5. Variáveis de Ambiente Identificadas no `.env.local`
- **Configuradas:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`.
- **Ausentes:** `DATABASE_URL` (para testes de integração), `RESEND_API_KEY`, credenciais de gateway de pagamento (PIX/Cartão), credenciais WhatsApp Business API e chaves de CRON/webhooks.

---

## 3. Matriz de Maturidade das Funcionalidades

### 3.1. Concluídas e Testadas (V1)
- Modelagem relacional de bilheteria (15 tabelas, enums, triggers `updated_at`, índice anti-duplicidade `uq_sale_items_active_event_seat`).
- Validações Zod (`eventSchema`, `floorSchema`, `rowSchema`, `generateSeatsSchema`, `createSaleSchema`, `cancelSaleSchema`, etc.) com testes unitários.
- Regras de permissão RBAC V1 (`admin`, `operator`, `finance`) com testes unitários.
- Cálculos financeiros de bilheteria em centavos (`computeFinancialSummary`, `parseCurrencyInputToCents`, `formatCents`) com testes unitários.
- Montagem de e-mail HTML/texto com escape seguro, geração de QR Code PNG e geração de PDF binário no servidor (`tests/unit/receipt-email.test.ts`).
- Preset estrutural de 532 assentos do Teatro Bangu Shopping (`teatro-bangu-shopping.ts`).

### 3.2. Implementadas e Funcionais, porém com Ressalvas Técnicas / Sem Cobertura E2E
- **Login e sessão Supabase** (funcional, mas com open redirect no parâmetro `redirect` e loop para usuários desativados).
- **Dashboard e Financeiro de Bilheteria** (funcionais para 1 espetáculo, porém vulneráveis ao limite de 1.000 linhas do PostgREST e cálculo de dia em UTC).
- **Gestão de Espetáculos e Preços por Setor** (funcional; `getEventsWithStats` também sofre com o limite de 1.000 linhas).
- **Configurador de Planta e Mapa Interativo** (muito completo e responsivo; `VenueConfigurator` é um componente monolítico de 1.533 linhas que se beneficiará de modularização).
- **Bilheteria Presencial / PDV** (presencial, histórico e cortesia funcionando via RPC atômica; campo de desconto existe no backend, mas está fixo em `0` na UI).
- **Comprovante Web/PDF/Impressão e Envio de E-mail** (funcionais; PDF cliente e servidor possuem código duplicado; comprovante exibe QR apenas do 1º assento do pedido).
- **Vendas, Cancelamentos e Clientes** (funcionais; `getSalesList` tem `.limit(500)` aplicado antes dos filtros em memória).
- **Relatórios e Exportação CSV** (funcionais; sujeitos a CSV Formula Injection e limite de 500 registros).
- **Configurações, Equipe e Auditoria** (funcionais; criação de usuário sem rollback caso falhe o insert em `public.users`).

### 3.3. Parcialmente Implementadas ou com Problemas Técnicos
- **Recuperação / Redefinição de Senha (`/esqueci-senha` → `/redefinir-senha`)**: falta rota `/auth/callback` ou `exchangeCodeForSession` para o fluxo PKCE do `@supabase/ssr`.
- **Teste real de concorrência PostgreSQL (`tests/integration/postgres-concurrency.test.ts`)**: implementado, mas ignorado por falta de `DATABASE_URL`.
- **Linter (`npm run lint`)**: quebrado por incompatibilidade com Next.js 16.
- **Campos preparados no banco sem UI/fluxo**: `sale_type = 'online'`, `seat_status = 'reserved'` + `reserved_until`, `convenience_fee_cents`, `payments.external_reference`, `sale_items.checked_in_at` (check-in QR).

### 3.4. Não Implementadas (Escopo Novo da V2.0)
- **Gestão Escolar:** Alunos, Responsáveis (legais/financeiros, N:N), Matrículas (com histórico contratual), Modalidades, Turmas (com capacidade e horários), Professores e Frequência.
- **Financeiro Escolar / Mensalidades:** Tipos de cobrança (Matrícula, Mensalidade, Eventos, Figurinos), geração automática idempotente de mensalidades, descontos/bolsas/irmãos/pontualidade, multa/juros, pagamentos parciais e quitação múltipla, inadimplência (contagem distinta de pessoas vs cobranças), recibos PDF versionados com Storage e estorno vinculado.
- **Pagamentos Online:** Camada agnóstica de provedor (PIX QR/Copia-e-Cola, Cartão, Webhooks com validação de assinatura e idempotência, reconciliação).
- **Comunicação Automatizada:** Régua de cobrança configurável (D-5, D0, D+3, D+7, D+15, pós-pagamento), templates, preferências, histórico anti-duplicidade e integração oficial WhatsApp Business Platform.
- **Portal dos Responsáveis (`/portal/*`):** Área isolada com RLS estrito por vínculo `student_guardians`.
- **Website Institucional + CMS + Leads:** Páginas públicas, gestão de conteúdo/mídia no painel, formulário de aula experimental/pré-matrícula e funil de leads com conversão sem duplicidade.
- **Dashboard Central Unificado:** Consolidação real dos 4 pilares (Escolar, Financeiro de Mensalidades, Bilheteria separada e Website/Leads).
- **RBAC V2.0 (6 perfis):** Administrador, Secretaria, Financeiro, Professor, Comunicação e Responsável.
- **LGPD & Segurança Avançada:** Rate limiting, gestão de consentimentos, proteção de dados de menores e arquivos privados no Supabase Storage.
- **Testes E2E (Playwright) e CI.**

---

## 4. Componentes e Ativos Reaproveitáveis

| Ativo Atual | Localização | Como Reaproveitar na V2.0 |
| :--- | :--- | :--- |
| Primitivos UI (`Button`, `Card`, `Dialog`, `AlertDialog`, `Table`, `Tabs`, `Badge`, `Input`, `Select`, `Switch`, `Checkbox`, `Tooltip`, etc.) | `src/components/ui/` | Base visual de todos os novos módulos (adicionar apenas componentes faltantes como `Sheet`, `Popover`, `DropdownMenu` ou `DataTable` sob demanda). |
| Layout e Navegação (`AppShell`, `PageHeader`) | `src/components/layout/` | Evoluir `AppShell` para suportar **menu recolhível**, **grupos por módulo** (Escolar, Financeiro, Bilheteria, Website, Sistema) e **pesquisa global**. |
| Design System (Tailwind v4 + Paleta vinho/creme + Inter/Playfair) | `src/app/globals.css`, `src/app/layout.tsx` | Manter e parametrizar cores primárias configuráveis pela escola (`school_settings`). |
| Clientes Supabase (`server.ts`, `client.ts`, `admin.ts`, `middleware.ts`) | `src/lib/supabase/` | Reutilizar integralmente após corrigir fluxo PKCE, loop de usuário inativo e adicionar `server-only` em `admin.ts`. |
| Sessão e RBAC (`session.ts`, `permissions.ts`) | `src/lib/auth/` | Expandir para suportar os 6 perfis, escopo de professor (turmas) e escopo de responsável (alunos vinculados). |
| Utilitários de formatação (`formatCents`, `parseCurrencyInputToCents`, datas) | `src/lib/formatters.ts` | Corrigir `timeZone: "America/Sao_Paulo"` e reutilizar em todo o financeiro escolar e recibos. |
| Serviço de E-mail (SMTP + Resend) | `src/lib/email/mailer.ts` | Evoluir para `lib/notifications/email.ts` como adaptador oficial de e-mail para cobranças, recibos e avisos. |
| Geração de PDF e QR Code | `src/lib/pdf/`, `src/lib/qrcode.ts` | Unificar o builder de PDF da bilheteria e reutilizar `jsPDF` para os Recibos Financeiros V2.0. |
| Módulo Completo de Bilheteria | `src/components/{box-office,seat-map,venue,events,sales,receipts}/` | Preservar integralmente; apenas aplicar hardening de segurança, corrigir queries >1.000 linhas e integrar vínculo opcional com `students`/`guardians`. |

---

## 5. Problemas Encontrados e Riscos Técnicos

### 5.1. Críticos (Segurança — Bloqueantes para Produção)

| # | Problema | Evidência no Código | Impacto | Correção Recomendada |
| :---: | :--- | :--- | :--- | :--- |
| **S1** | **Bypass de autenticação em RPCs `SECURITY DEFINER`** | `0003_transactional_rpcs.sql` (L17-31, L98, L370) e `0004_seed_teatro_bangu_helper.sql` (L6-124); ausência total de `REVOKE/GRANT` | Usuário `anon` (com a chave pública do frontend) pode chamar `/rest/v1/rpc/create_box_office_sale`, `cancel_sale`, `sync_event_seats`, `bootstrap_school_admin` e `create_default_teatro_bangu_venue`, forjando `p_operator_id`/`p_actor_id` ou criando escolas/teatros sem autenticação. | Migration corretiva: `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated`; conceder `EXECUTE` apenas a `authenticated` (ou `service_role` em helpers); remover fallback inseguro para `auth.uid() IS NULL` exceto quando `auth.role() = 'service_role'`. |
| **S2** | **Open Redirect no login** | `src/app/(auth)/login/login-form.tsx` (L38-39) | Phishing redirecionando usuário autenticado para domínios externos via `?redirect=https://...` ou `//...`. | Validar que `redirect` começa com `/` e não com `//`, sem protocolo. |
| **S3** | **CSV Formula Injection** | `src/app/api/reports/export/route.ts` (L12-15) | Nomes/notas iniciados por `=`, `+`, `-`, `@` podem executar fórmulas maliciosas no Excel. | Neutralizar células iniciadas com `[=+\-@\t\r]` prefixando `'`. |
| **S4** | **Falsificação de `actor_id` em `audit_logs`** | `0002_rls_policies.sql` (L322-324) | Qualquer usuário autenticado da escola pode inserir logs atribuindo ações a outro usuário. | Exigir `actor_id = auth.uid()` na policy `WITH CHECK` (ou gravar somente via funções/server). |

### 5.2. Altos (Bugs Funcionais e Escala)

| # | Problema | Evidência no Código | Impacto | Correção Recomendada |
| :---: | :--- | :--- | :--- | :--- |
| **A1** | **Truncamento silencioso (1.000 linhas PostgREST)** | `venue-and-events.ts` (L121-125) e `analytics.ts` (L41-45, L56-78) | Com 532 assentos no Teatro Bangu, a partir do **2º espetáculo** (`1.064 > 1.000`) as contagens de assentos e KPIs do Dashboard ficam silenciosamente erradas. | Substituir contagem em JS por RPCs/Views SQL com `COUNT`/`SUM`/`GROUP BY`. |
| **A2** | **Paginação e filtros quebrados em Vendas e CSV** | `sales.ts` (L44, L104-120) | `.limit(500)` aplicado antes de filtrar `paymentMethod`, `floorName` e `search` em memória; exportações CSV e buscas perdem registros acima de 500 vendas. | Mover todos os filtros para SQL e implementar paginação server-side. |
| **A3** | **Recuperação de senha quebrada (PKCE)** | `auth.actions.ts` (L69-71) e `(auth)/redefinir-senha/page.tsx` | Link de recuperação chega com `?code=...`, mas não há `/auth/callback` nem `exchangeCodeForSession`, fazendo `updateUser` falhar. | Criar `src/app/auth/callback/route.ts` trocando `code` por sessão e redirecionando com segurança. |
| **A4** | **Loop infinito de redirect para usuário inativo/órfão** | `middleware.ts` (L54-58) + `session.ts` (L31-55) | Usuário com sessão Auth válida e `is_active = false` fica em loop `/login` ↔ `/dashboard`. | Verificar perfil ativo ou encerrar sessão / exibir mensagem explícita em `/login?error=conta_inativa`. |
| **A5** | **Fuso horário UTC vs Brasília (`America/Sao_Paulo`)** | `analytics.ts` (L143), `analytics-calculations.ts` (L93), `sales.ts` (L48-49), `formatters.ts` (L36-53) | Vendas após 21h (BRT) caem no dia seguinte nos gráficos e "Vendas Hoje"; horários em PDFs/e-mails server-side podem sair em UTC. | Padronizar timezone `America/Sao_Paulo` em formatação, filtros de data e agregações SQL (`AT TIME ZONE 'America/Sao_Paulo'`). |

### 5.3. Médios (Qualidade, Manutenibilidade e Arquitetura V2.0)

| # | Problema / Risco | Detalhe |
| :---: | :--- | :--- |
| **M1** | **Script `npm run lint` quebrado** | `next lint` não existe no Next 16; configurar ESLint 9 flat config + `eslint-config-next`. |
| **M2** | **Duplicação de PDF** | `receipt-pdf.ts` e `receipt-pdf-server.ts` duplicam ~180 linhas com divergências (`Operador:` vs `Atendimento:`, ausência de desconto). |
| **M3** | **Rollback ausente ao criar usuário** | Em `settings.actions.ts` (L71-93), falha ao inserir em `public.users` deixa conta órfã em `auth.users`. |
| **M4** | **Colisão de nomes no banco para V2.0** | `public.payments` já existe e referencia `sales(id)` (`NOT NULL`). O financeiro escolar da V2.0 **não pode** reutilizar ou sobrescrever `public.payments`; deve usar tabelas próprias (ex.: `billing_payments`, `payment_allocations`, `payment_transactions`, `billing_refunds`, `billing_receipts`). |
| **M5** | **Conflito de rotas Next.js App Router na V2.0** | Atualmente `/` redireciona para `/dashboard` e `/espetaculos` é rota administrativa. No Next.js App Router, `(admin)/espetaculos` e `(public)/espetaculos` não podem coexistir na mesma URL. É preciso definir prefixo claro (`/admin/*` vs público, ou manter admin atual e usar `/site/*` para público). |
| **M6** | **Separação financeira Bilheteria vs Mensalidades** | Hoje `/financeiro` é o financeiro da bilheteria. Na V2.0, receitas de mensalidades/eventos/figurinos devem ser totalmente isoladas das receitas de bilheteria. |
| **M7** | **QR Code único por pedido vs múltiplos ingressos** | `sale_items` gera `ticket_code` por assento, mas o comprovante exibe apenas o QR do item `[0]`. Relevante ao implementar check-in na Fase 7. |
| **M8** | **Ausência de Git e Testes E2E** | Sem repositório Git para controle de versões/rollback; sem Playwright e sem execução ativa do teste real de concorrência PostgreSQL. |

---

## 6. Plano de Migrations (Não-Destrutivo e Versionado)

Todas as migrations seguirão a numeração sequencial a partir da `0004` existente, **sem excluir nem alterar destrutivamente nenhuma tabela da bilheteria**:

| Migration | Fase | Conteúdo Principal |
| :--- | :---: | :--- |
| `0005_security_hardening_v1.sql` | Fase 1 | `REVOKE/GRANT` nas RPCs `0003`/`0004`, correção de auth em `sync_event_seats`/`create_box_office_sale`/`cancel_sale`/`bootstrap_school_admin`, ajuste RLS de `audit_logs`, views/RPCs agregadoras para Dashboard/Eventos/Vendas (eliminando limite de 1.000 linhas). |
| `0006_identity_rbac_v2.sql` | Fase 1 | `school_settings` (cores, logo, timezone, regras gerais), expansão do enum `user_role` (`secretary`, `teacher`, `communication`, `guardian` mantendo `operator` compatível), tabelas `roles`, `permissions`, `user_permissions`, tabela `consent_records` (LGPD). |
| `0007_school_management.sql` | Fase 2 | `students`, `guardians`, `student_guardians`, `teachers`, `modalities`, `classes`, `class_schedules`, `enrollments`, `enrollment_history`, `class_students`, `attendance_records`, `student_documents` + índices, constraints de capacidade e RLS (incluindo escopo de professor e responsável) + bucket privado `student-documents` no Storage. |
| `0008_financial_billing.sql` | Fase 3 | `charge_types`, `billing_settings`, `discount_rules`, `scholarships`, `charges`, `charge_items`, `billing_payment_methods`, `billing_payments`, `payment_allocations`, `billing_refunds`, `billing_receipts`, `billing_receipt_deliveries`, `billing_generation_runs` + índice único de idempotência `(enrollment_id, charge_type_id, competence_month)` para mensalidades + RPCs transacionais (geração mensal, baixa manual/parcial/múltipla, estorno, atualização de atrasos) + views de contagem exata de alunos (ativo/pagante/inadimplente/pendente). |
| `0009_online_payments_webhooks.sql` | Fase 4 | `payment_transactions`, `payment_webhook_events` (com chave de idempotência por provedor + `external_event_id`), RPCs de reconciliação e confirmação server-side. |
| `0010_communications_and_portal.sql` | Fase 5 | `notification_templates`, `notification_rules` (régua D-5, D0, D+3, D+7, D+15, pós-pagamento), `notifications`, `notification_logs`, `communication_preferences` + chave de idempotência anti-duplicidade + policies RLS dedicadas do Portal dos Responsáveis. |
| `0011_website_cms_and_leads.sql` | Fase 6 | `website_pages`, `website_posts`, `website_galleries`, `website_media`, `leads`, `lead_history` + bucket público controlado `website-media` + RLS (leitura pública apenas de conteúdo publicado; escrita restrita a `admin`/`communication`). |
| `0012_ticketing_v2_integration.sql` | Fase 7 | Colunas opcionais (nullable) `student_id` e `guardian_id` em `customers`/`sales` para vincular compradores da bilheteria a alunos/responsáveis sem torná-lo obrigatório; suporte a check-in QR individual. |

---

## 7. Plano Técnico de Evolução por Fases e Estimativa de Complexidade

| Fase | Escopo | Entregáveis Principais | Complexidade |
| :--- | :--- | :--- | :---: |
| **FASE 0** | **Auditoria (Concluída)** | Auditoria completa do repositório, diagnóstico, riscos e plano V2.0 (`DOCUMENTACAO/AUDITORIA_INICIAL.md`). | Baixa |
| **FASE 1** | **Fundação, Segurança, Auth, Permissões e Shell V2** | Inicializar Git; corrigir S1–S4 e A1–A5; configurar ESLint Next 16; migration `0005` + `0006`; RBAC de 6 perfis; `AppShell` recolhível por módulos + pesquisa global; `/auth/callback`; unificar PDF V1; Dashboard Central estruturado com dados reais da bilheteria + slots reais para os próximos módulos; `DOCUMENTACAO/ARQUITETURA.md` e `SEGURANCA.md`. | **Alta** |
| **FASE 2** | **Gestão Escolar** | Migration `0007`; CRUD completo e integrado de Alunos (com ficha em 8 abas, foto e documentos privados no Storage), Responsáveis (N:N legal/financeiro), Modalidades, Turmas (capacidade automática e grade horária), Professores (escopo restrito), Matrículas (renovar, transferir, trancar, cancelar + histórico) e Frequência com relatórios. | **Alta** |
| **FASE 3** | **Financeiro e Mensalidades** | Migration `0008`; 4 tipos de cobrança; motor idempotente de geração automática de mensalidades; descontos (fixo, %, bolsa parcial/integral, irmãos, pontualidade); multa e juros no servidor; pagamento manual, parcial e quitação de múltiplas cobranças; estornos sem exclusão; atualização de atrasos; recibos PDF versionados; Dashboard Financeiro com contagem exata de alunos (pagantes/inadimplentes/pendentes). | **Muito Alta** |
| **FASE 4** | **Pagamentos Online (Agnóstico de Provedor)** | Migration `0009`; interfaces/adaptadores (`PaymentProvider`), PIX QR/Copia-e-Cola, Cartão, endpoint de Webhook com validação de assinatura + idempotência + reconciliação, estorno online e comparativo técnico de provedores para aprovação antes de ativar credenciais reais. | **Alta** |
| **FASE 5** | **Comunicação Automatizada e Portal dos Responsáveis** | Migration `0010`; motor da régua de cobrança (D-5, D0, D+3, D+7, D+15, confirmação), interrupção automática ao pagar, adaptador E-mail (Resend/SMTP) + adaptador WhatsApp Business API oficial; Portal externo `/portal/*` com RLS rigoroso por vínculo `student_guardians`. | **Alta** |
| **FASE 6** | **Website Institucional, CMS e Leads** | Migration `0011`; website público responsivo (Início, Sobre, Modalidades, Turmas, Professores, Galeria, Espetáculos, Notícias, Contato, Aula Experimental, Pré-matrícula), CMS administrativo, SEO dinâmico e módulo de Leads com conversão em aluno sem duplicidade. | **Média-Alta** |
| **FASE 7** | **Integração e Homologação da Bilheteria** | Migration `0012`; vínculo opcional de alunos/responsáveis na bilheteria; separação formal entre Financeiro Escolar e Financeiro da Bilheteria; melhorias de UX/QR por ingresso; regressão completa de todo o fluxo de bilheteria. | **Média** |
| **FASE 8** | **Testes, Documentação Final e Implantação** | Instalação e suíte Playwright E2E + testes de integração PostgreSQL/RLS (20 cenários prioritários); rate limiting e checklist LGPD; documentação completa (`REGRAS_DE_NEGOCIO.md`, `BANCO_DE_DADOS.md`, `INTEGRACOES.md`, `PLANO_DE_TESTES.md`, `STATUS_DO_PROJETO.md`); guia de deploy e backup. | **Alta** |

---

## 8. Dependências e Credenciais Externas Necessárias

| Serviço / Dependência | Fase Necessária | Estado Atual | O que precisa ser definido / fornecido |
| :--- | :---: | :---: | :--- |
| **Supabase (PostgreSQL + Auth + Storage)** | Fase 1 | Configurado no `.env.local` | Confirmar ambiente de **Staging/Desenvolvimento** separado de produção + `DATABASE_URL` para rodar testes de integração reais e criar buckets privados/públicos no Storage. |
| **Serviço de E-mail (SMTP / Resend)** | Fase 1 / 5 | SMTP configurado no `.env.local`; Resend ausente | Decidir se mantém SMTP ou ativa **Resend** (`RESEND_API_KEY` + domínio verificado SPF/DKIM/DMARC para alta entregabilidade de cobranças). |
| **Provedor de Pagamentos Online (PIX + Cartão)** | Fase 4 | Não configurado | Escolher provedor após comparativo (ex.: **Asaas**, **Pagar.me**, **Mercado Pago** ou **Stripe + PIX**); fornecer chaves de Sandbox e segredo de Webhook. |
| **WhatsApp Business Platform (API Oficial)** | Fase 5 | Não configurado | Conta Meta Business verificada + número dedicado + provedor oficial (Cloud API direta da Meta ou BSP homologado como Twilio/360dialog/Zenvia) + aprovação de templates de cobrança. |
| **Agendador de Tarefas (CRON)** | Fase 3 / 5 | Não configurado | Definir infraestrutura de deploy (Vercel Cron, Supabase `pg_cron` + Edge Functions ou GitHub Actions) + `CRON_SECRET` para geração mensal de cobranças, virada de atraso e régua de comunicação. |
| **Rate Limiting (opcional distribuído)** | Fase 1 / 8 | Não configurado | Para produção serverless (Vercel), recomenda-se Upstash Redis (`UPSTASH_REDIS_REST_URL/TOKEN`) ou controle equivalente nas rotas de login, webhooks e leads. |
| **Ferramentas de Engenharia (dev)** | Fase 1 / 8 | Ausentes | Instalar ESLint (`eslint`, `eslint-config-next`), `server-only` e Playwright (`@playwright/test`) no `package.json`. |

---

## 9. Decisões que Precisam de Aprovação Antes de Iniciar a Fase 1

Para evitar retrabalho estrutural e respeitar todas as regras de negócio da escola, seguem as decisões-chave que precisam de sua validação:

1. **Estratégia de Rotas (Website Público vs Painel Administrativo)**
   - **Opção A (Recomendada):** Website institucional na raiz (`/`, `/modalidades`, `/professores`, `/espetaculos`, `/contato`, `/aula-experimental`), Painel Administrativo sob `/admin/*` (ex.: `/admin/dashboard`, `/admin/bilheteria`, `/admin/espetaculos`, mantendo redirects das URLs antigas da V1 para `/admin/*`) e Portal dos Responsáveis em `/portal/*`.
   - **Opção B:** Manter o painel administrativo nas URLs atuais (`/dashboard`, `/bilheteria`, `/espetaculos`) e hospedar o Website Institucional em `/site/*` (com `/` redirecionando para `/site`).

2. **Separação do Menu Financeiro (Escolar vs Bilheteria)**
   - **Recomendação:** Criar o módulo **Financeiro Escolar** (Mensalidades, Cobranças, Pagamentos, Inadimplência, Recibos) em `/admin/financeiro` (e subrotas) e manter o **Financeiro da Bilheteria** dentro do grupo **Bilheteria** (`/admin/bilheteria/financeiro`), garantindo zero mistura contábil entre mensalidades e ingressos.

3. **Mapeamento do Perfil `operator` (V1) para os 6 Perfis (V2)**
   - **Recomendação:** Manter `operator` no banco por compatibilidade com usuários já criados, tratando-o como equivalente operacional de bilheteria ou migrando-o explicitamente para `secretary` (Secretaria) quando autorizado.

4. **Ambiente de Banco para Desenvolvimento e Testes**
   - **Recomendação:** Confirmar se você já possui um projeto Supabase de **homologação/dev** (ou Supabase local via Docker) para aplicarmos e testarmos as migrations `0005+` sem tocar no banco de produção.

5. **Regras Financeiras Padrão da Escola (para a Fase 3, mas úteis já confirmar)**
   - Percentual padrão de **multa** por atraso (ex.: 2%) e **juros** mensais pro-rata (ex.: 1% a.m., respeitando CDC).
   - Dia padrão de vencimento e política de **desconto para irmãos** / **pontualidade** (percentual ou valor fixo).
   - Se a cobrança de **taxa de matrícula** deve ser gerada automaticamente no ato da matrícula.

6. **Hospedagem alvo da V2.0**
   - Confirmar se o deploy será na **Vercel + Supabase** (define a melhor escolha para CRON jobs, Storage e Rate Limiting).
