# Status do Projeto — BalletTicket V2.0

> **Última atualização:** 12/12/2026

## Resumo das Fases

| Fase | Descrição | Status |
| :---: | :--- | :---: |
| **FASE 0** | Auditoria técnica completa do repositório existente | **Concluída** |
| **FASE 1** | Fundação, segurança, auth, RBAC V2, Shell recolhível e Dashboard Central | **Concluída** |
| **FASE 2** | Gestão Escolar (Alunos, Responsáveis, Matrículas, Modalidades, Turmas, Professores, Frequência) | **Concluída** |
| **FASE 3** | Financeiro Escolar e Mensalidades | **Concluída** |
| **FASE 4** | Pagamentos Online (PIX, Cartão e Webhooks) | **Concluída** |
| **FASE 5** | Comunicação Automatizada (E-mail/WhatsApp) e Portal dos Responsáveis | **Concluída** |
| **FASE 6** | Website Institucional, CMS e Leads | **Concluída** |
| **FASE 7** | Integração e Homologação da Bilheteria | **Concluída** |
| **FASE 8** | Testes E2E/Integração, Documentação Final e Implantação | **Concluída** |

---

## Entregas Concluídas na Fase 1

1. **Migrations não-destrutivas criadas (prontas para aplicação no Supabase):**
   - `supabase/migrations/0005_security_hardening_v1.sql`
   - `supabase/migrations/0006_identity_rbac_v2.sql`
2. **Segurança & Auth:**
   - Hardening de RPCs `SECURITY DEFINER` (`REVOKE PUBLIC/anon`, bloqueio de impersonificação, clamp de desconto).
   - Hardening de `audit_logs` RLS (`actor_id = auth.uid()`).
   - Callback PKCE/OTP em `src/app/auth/callback/route.ts` + correção em `/redefinir-senha`.
   - Proteção anti-Open Redirect (`src/lib/auth/safe-redirect.ts`).
   - Correção do loop infinito para usuários inativos/sem perfil.
   - Proteção contra CSV Formula Injection (`src/lib/security/csv.ts`).
   - Rate limiting (`src/lib/security/rate-limit.ts`) em login, recuperação de senha e exportação CSV.
   - `import "server-only"` em `src/lib/supabase/admin.ts` e rollback em `createStaffUserAction`.
3. **Escala e Fuso Horário:**
   - RPC SQL `get_event_seat_stats` + fallback paginado em `analytics.ts`, `venue-and-events.ts` e `sales.ts` (eliminando o truncamento silencioso de 1.000 linhas do PostgREST e o limite de 500 vendas).
   - Padronização completa em `America/Sao_Paulo` (`toSaoPauloDateKey`, `saoPauloDayRangeIso`, `formatDateBR`, `formatDateTimeBR`).
4. **Arquitetura V2, RBAC e UX:**
   - Rotas administrativas migradas para `/admin/*` com redirecionamentos legados preservados e `/admin/bilheteria/financeiro` separado do financeiro escolar.
   - Fundação autenticada e isolada do Portal do Responsável em `/portal`.
   - RBAC V2 com 6 perfis (`admin`, `secretary`, `finance`, `teacher`, `communication`, `guardian`) + `operator` (legado).
   - `AppShell` recolhível organizado por módulos, pesquisa global real (`Ctrl+K` consultando PostgreSQL com RLS) e tema configurável via `school_settings`.
   - Dashboard Central com filtros por período (`7d`, `30d`, `90d`, `all`) e espetáculo.
5. **Engenharia e Qualidade:**
   - Git inicializado, ESLint 9 configurado para Next 16 (`npm run lint` com 0 erros e 0 warnings), PDF unificado (`receipt-pdf-core.ts`) e suíte de testes unitários expandida.

---

## Entregas Concluídas na Fase 2 (Gestão Escolar)

1. **Migration não-destrutiva criada:** `supabase/migrations/0007_school_management.sql`
   - 12 tabelas (`students`, `guardians`, `student_guardians`, `teachers`, `modalities`, `classes`, `class_schedules`, `enrollments`, `enrollment_history`, `class_students`, `attendance_records`, `student_documents`).
   - Trigger transacional `enforce_class_capacity` (`FOR UPDATE` em `classes`) + sincronização automática `active` ↔ `full`.
   - RPC transacional `create_school_enrollment` (cria matrícula, garante vínculo financeiro, ativa aluno, enturma validando capacidade, grava histórico e auditoria).
   - RLS rigoroso com escopo isolado de Professor (`is_teacher_of_class`, `is_teacher_of_student`) e Responsável (`is_guardian_of_student`).
   - Bucket privado LGPD `student-documents` (10 MB, PDF/JPG/PNG/WebP).
2. **Telas e Fluxos Reais Implementados:**
   - `/admin/alunos` (pesquisa por nome/CPF, filtros por situação/modalidade/turma, ordenação, paginação, exportação CSV `/api/school/students/export`).
   - `/admin/alunos/[id]` (ficha completa em **8 abas**: Dados pessoais, Responsáveis, Matrículas, Turmas, Frequência, Financeiro contratual, Documentos privados com URL assinada de 60s e Histórico).
   - `/admin/responsaveis` (CRUD + múltiplos alunos vinculados com papéis Legal/Financeiro).
   - `/admin/turmas` (Turmas com grade horária + capacidade ao vivo e Modalidades com carga das 8 modalidades padrão).
   - `/admin/professores` (CRUD + vínculo opcional com conta de login `teacher` para isolamento RLS).
   - `/admin/matriculas` (Nova matrícula, Renovar, Transferir turma, Atualizar valores futuros sem alterar cobranças antigas, Suspender/Trancar/Cancelar e Histórico contratual).
   - `/admin/frequencia` (Chamada diária em lote — Presente/Ausente/Justificada/Aula cancelada — e relatórios por aluno/turma/professor, sem alterar cobranças).
   - Integração real no `AppShell`, Pesquisa Global (`Ctrl+K` buscando alunos e responsáveis) e Dashboard Central.

---

## Entregas Concluídas na Fase 3 (Financeiro Escolar e Mensalidades)

1. **Migration não-destrutiva criada:** `supabase/migrations/0008_financial_billing.sql`
   - 12 tabelas isoladas da bilheteria (`charge_types`, `billing_settings`, `discount_rules`, `scholarships`, `billing_generation_runs`, `charges`, `charge_items`, `billing_payments`, `payment_allocations`, `billing_refunds`, `billing_receipts`, `billing_receipt_deliveries`).
   - Índice único de idempotência `uq_charges_idempotent_monthly` e 4 RPCs transacionais protegidas (`generate_monthly_tuition_charges`, `register_manual_billing_payment`, `refund_billing_payment`, `refresh_overdue_charges`).
   - Bucket privado `billing-receipts` e RLS completo (incluindo isolamento para `guardian` no Portal).
2. **Motor financeiro e recibos:**
   - Cálculos 100% em centavos inteiros (`src/lib/financial/engine.ts`): bolsas, descontos fixo/%/irmãos/pontualidade, multa/juros pro-rata e contagem distinta de alunos (Ativo / Pagante / Inadimplente / Pendente) separada da contagem de cobranças.
   - Recibos PDF imutáveis (`REC-...` e `EST-...` vinculados) + envio por e-mail com log em `billing_receipt_deliveries`.
3. **Telas implementadas:**
   - `/admin/financeiro` (Dashboard Financeiro Escolar com gráficos Recharts e drill-down clicável por pessoa).
   - `/admin/cobrancas` (Geração mensal idempotente, cobranças avulsas, regras financeiras, quitação parcial ou múltipla e logs de lotes).
   - `/admin/pagamentos` (Extrato de recebimentos, alocações e estorno auditado).
   - `/admin/inadimplencia` (Painel de inadimplentes únicos separado de títulos vencidos).
   - `/admin/recibos` e `/admin/recibos/[id]` (Visualização, impressão, PDF e envio por e-mail).
   - Aba **Financeiro** da ficha do aluno (`/admin/alunos/[id]`) e bloco **Financeiro Escolar** no Dashboard Central.

---

## Entregas Concluídas na Fase 4 (Pagamentos Online e Webhooks)

1. **Migration não-destrutiva criada:** `supabase/migrations/0009_online_payments_webhooks.sql`
   - 3 tabelas (`payment_provider_configs` sem credenciais, `payment_transactions` com `idempotency_key` e índice único `(provider, external_id)`, e `payment_webhook_events` com `UNIQUE(provider, event_id)`).
   - 3 RPCs estritamente server-only (`REVOKE PUBLIC, anon, authenticated; GRANT service_role`): `confirm_online_payment_transaction`, `mark_online_payment_refunded` e `reconcile_online_payment_status`.
   - RLS protegendo consultas de transações e webhooks (nenhum cliente pode alterar status de pagamento diretamente).
2. **Camada Independente de Provedor (`src/lib/payments/`):**
   - Catálogo comparativo completo (**Asaas**, **Pagar.me**, **Mercado Pago** e **Stripe Brasil**) com requisitos, custos, limitações e variáveis de ambiente (`DOCUMENTACAO/INTEGRACOES.md`).
   - Adaptadores reais com validação criptográfica em tempo constante (`crypto.ts`), normalização canônica de eventos e bloqueio honesto (`ProviderNotConfiguredError`) quando credenciais não existem — nunca simulando sucesso em produção.
3. **Webhooks, Reconciliação e UI:**
   - Route Handler `/api/webhooks/payments/[provider]` liberado no middleware de sessão (autenticado exclusivamente por assinatura criptográfica + rate limit).
   - Pipeline `webhook-processor.ts` com validação de assinatura, idempotência anti-duplicidade, confirmação transacional + emissão de recibo/e-mail e reprocessamento de falhas.
   - Serviço `reconciliation.ts` (individual e em lote) e estorno online preservando recibo original e emitindo `EST-...`.
   - Tela administrativa `/admin/pagamentos-online` + atalho **Online** na listagem de `/admin/cobrancas`.

---

## Entregas Concluídas na Fase 5 (Comunicação Automatizada & Portal dos Responsáveis)

1. **Migration não-destrutiva criada:** `supabase/migrations/0010_communications_and_portal.sql`
   - 4 tabelas (`notification_templates` com seed automático da régua D-5/D0/D+3/D+7/D+15/pós-pagamento/matrícula, `communication_preferences` LGPD, `notifications` com índice único `dedup_key`, e `notification_logs`).
   - Trigger automático `trg_cancel_queued_notifications_on_charge_settle` interrompendo cobranças na fila assim que o pagamento é confirmado ou cancelado.
   - RPCs do Portal (`update_guardian_self_profile` restringindo atualização aos dados de contato permitidos, e `mark_portal_notification_read`).
2. **Motor de Comunicação (`src/lib/notifications/`):**
   - Interpolação segura de templates, motor de régua com deduplicação e respeito às preferências LGPD (`template-renderer.ts`, `billing-rule-runner.ts`).
   - E-mail via Resend/SMTP (`email-dispatcher.ts`) e **API oficial WhatsApp Business Platform / Meta Cloud API** (`whatsapp-provider.ts`) — nunca usa automações não oficiais e nunca simula envio sem credenciais.
   - Painel administrativo `/admin/comunicacao` com gestão da régua, execução manual, publicação de comunicados e logs de entrega.
3. **Portal Completo dos Responsáveis (`/portal/*`):**
   - Layout externo independente (`PortalShell`) e todas as 7 rotas com RLS estrito:
     - `/portal` (Início, alertas de atraso, resumo e atualização de dados permitidos + preferências LGPD)
     - `/portal/alunos` (Alunos vinculados, turmas, salas, professores, horários e matrículas)
     - `/portal/financeiro` (Resumo financeiro, inadimplência e demonstrativo por tipo)
     - `/portal/cobrancas` (Mensalidades, eventos, figurinos e matrículas + pagamento online PIX/Cartão)
     - `/portal/recibos` (Visualização e download imediato de recibos PDF)
     - `/portal/documentos` (Documentos privados LGPD com link assinado de 60s)
     - `/portal/comunicados` (Comunicados gerais e avisos pessoais com marcar como lido)

---

## Entregas Concluídas na Fase 6 (Website Institucional, CMS e Leads)

1. **Migration não-destrutiva criada:** `supabase/migrations/0011_website_cms_and_leads.sql`
   - 6 tabelas (`website_pages` com seed inicial de Home/Sobre/Contato, `website_posts`, `website_galleries`, `website_media`, `leads` e `lead_history`) + bucket público `website-media`.
   - RLS: conteúdo publicado legível publicamente; `leads` e `lead_history` estritamente privados para equipe autorizada (LGPD).
   - RPC transacional `convert_lead_to_student`: converte lead em aluno + responsável reutilizando cadastros existentes para evitar duplicidade.
2. **Website Institucional Público (`/` e `/site/*`):**
   - 11 páginas públicas com identidade editorial própria integradas aos dados reais da escola: Início (`/` e `/site`), Sobre (`/site/sobre`), Modalidades (`/site/modalidades`), Turmas (`/site/turmas`), Professores (`/site/professores`), Galeria (`/site/galeria`), Espetáculos (`/site/espetaculos`), Notícias (`/site/noticias`), Contato (`/site/contato`), Aula Experimental (`/site/aula-experimental`) e Pré-matrícula (`/site/pre-matricula`).
   - Formulário de captação com rate limiting e prevenção de duplicidade recente.
3. **CMS Administrativo, Leads e Dashboard Central:**
   - Painel `/admin/website` para gestão de Leads (6 status + histórico + conversão sem duplicidade), edição de Páginas/Banners/SEO, Notícias e Galerias.
   - Novo bloco **Website & Captação de Leads** no Dashboard Central (`/admin/dashboard`).

---

## Entregas Concluídas na Fase 7 (Integração e Homologação da Bilheteria)

1. **Migration não-destrutiva criada:** `supabase/migrations/0012_ticketing_v2_integration.sql`
   - Colunas opcionais `student_id` e `guardian_id` em `customers` e `sales` (preservando 100% da bilheteria V1, `create_box_office_sale`, `cancel_sale` e `public.payments` intactos).
   - RPC aditiva `link_sale_to_school_family` e políticas RLS adicionais permitindo ao responsável consultar no Portal somente pedidos de espetáculos vinculados à sua família.
2. **PDV, Pedidos, Comprovantes & Portal:**
   - Seletor **opcional** de Aluno/Família no PDV (`/admin/bilheteria`) que preenche automaticamente os dados do comprador mantendo compradores externos 100% livres de vínculo escolar.
   - Exibição do aluno/responsável vinculado no detalhe do pedido (`/admin/vendas/[id]`) e seção **Ingressos de Espetáculos Vinculados** no Portal (`/portal/alunos`) com acesso protegido por RLS ao comprovante (`/comprovantes/[saleId]`).
   - Separação contábil preservada (receitas de bilheteria nunca se misturam às mensalidades).
   - Suíte regressiva dedicada em `tests/unit/phase7-ticketing-integration.test.ts`.

---

## Entregas Concluídas na Fase 8 (Testes Finais, Documentação e Implantação)

1. **Testes Automatizados Completos:**
   - `tests/unit/phase8-real-scenarios.test.ts` cobrindo todos os **10 cenários reais obrigatórios da Seção 17** com validação exata de saldos em centavos e estados finais.
   - `tests/integration/postgres-v2-rls-and-billing.test.ts` validando schema, RLS e índices de idempotência contra PostgreSQL real quando `DATABASE_URL` é fornecida.
   - `playwright.config.ts` + `tests/e2e/v2-flows.spec.ts` + script `"test:e2e"` para validação E2E em navegador (website público, proteção de rotas `/admin` e `/portal`, rejeição 401 de webhooks sem assinatura).
2. **Documentação Completa V2.0 (`DOCUMENTACAO/`):**
   - `AUDITORIA_INICIAL.md`, `ARQUITETURA.md`, `REGRAS_DE_NEGOCIO.md`, `BANCO_DE_DADOS.md`, `SEGURANCA.md`, `INTEGRACOES.md`, `PLANO_DE_TESTES.md`, `STATUS_DO_PROJETO.md` e `VISAO_GERAL_E_FUNCIONALIDADES.md`.

---

## Checklist de Implantação em Produção (Go-Live)

1. **Banco de Dados (Supabase):** confirmar aplicação em ordem de `0001` até `0012` (`0005_security_hardening_v1.sql` → `0012_ticketing_v2_integration.sql`) e ativar backup automático / PITR no painel Supabase.
2. **Variáveis de Ambiente Obrigatórias (Servidor):**
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`.
   - E-mail: `RESEND_API_KEY` (recomendado em produção) ou `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS` + `EMAIL_FROM`.
3. **Variáveis Opcionais conforme Provedores Aprovados:**
   - Pagamentos Online (escolha 1 provedor em `DOCUMENTACAO/INTEGRACOES.md`): `ASAAS_API_KEY` + `ASAAS_WEBHOOK_TOKEN` **ou** `PAGARME_SECRET_KEY` + `PAGARME_WEBHOOK_SECRET` **ou** `MERCADOPAGO_ACCESS_TOKEN` + `MERCADOPAGO_WEBHOOK_SECRET` **ou** `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET`.
   - WhatsApp Business Oficial: `WHATSAPP_CLOUD_API_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`.
   - Rate Limit Distribuído: `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`.
4. **Configuração Inicial na Interface:**
   - Ajustar nome, CNPJ, cores, contatos e e-mail DPO LGPD em `/admin/configuracoes`.
   - Cadastrar/verificar modalidades, turmas e professores em `/admin/turmas` e `/admin/professores`.
   - Revisar textos institucionais, SEO e endereço em `/admin/website`.
   - Cadastrar a URL de webhook no provedor de pagamento escolhido (`/api/webhooks/payments/<provedor>`).
   - Validar build, typecheck, lint e testes (`npm run build && npm run typecheck && npm run lint && npm test`).

> A aplicação foi construída com **fallbacks seguros** para continuar funcionando sem falhas mesmo antes da aplicação de `0005`/`0006` no banco remoto.
