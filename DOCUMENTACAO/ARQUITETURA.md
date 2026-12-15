# Arquitetura — BalletTicket V2.0 (Final)

> **Última atualização:** 12/12/2026

## 1. Visão Geral

O **BalletTicket V2.0** é uma **plataforma integrada de gestão para escolas de dança** que reúne, sobre a mesma infraestrutura de autenticação, banco PostgreSQL/Supabase, auditoria e segurança:
1. **Gestão Escolar Completa** (alunos, responsáveis, matrículas, modalidades, turmas, professores, documentos privados e frequência);
2. **Financeiro Escolar, Mensalidades e Pagamentos Online** (geração idempotente, descontos/bolsas/irmãos, multa/juros em centavos, pagamentos manuais/online independentes de provedor, webhooks assinados, reconciliação, inadimplência e recibos PDF);
3. **Comunicação Automatizada & Portal dos Responsáveis** (régua D-5/D0/D+3/D+7/D+15/pós-pagamento via E-mail e API oficial WhatsApp Business + 7 rotas isoladas em `/portal/*`);
4. **Website Institucional, CMS & Leads** (11 páginas públicas em `/` e `/site/*`, CMS `/admin/website` e conversão de leads sem duplicidade);
5. **Bilheteria Digital Integrada** (100% preservada da V1, com vínculo opcional de aluno/família sem misturar receitas com mensalidades).

Todas as entidades utilizam `school_id` + RLS, preparando futura operação SaaS multi-escola sem refatoração estrutural.

---

## 2. Stack Tecnológica

| Camada | Tecnologia |
| :--- | :--- |
| **Framework** | Next.js 16.5 (App Router + Turbopack + `src/proxy.ts`) |
| **Interface** | React 19, TypeScript 5.8 (`strict`), Tailwind CSS v4, shadcn/ui (Radix UI), Lucide React, Recharts |
| **Validação** | React Hook Form + Zod (validação obrigatória no servidor) |
| **Banco / Auth / Storage** | PostgreSQL (Supabase), Supabase Auth (`@supabase/ssr`), RLS em todas as tabelas, Storage privado e público |
| **Pagamentos & Webhooks** | Camada Adapter independente (`Asaas`, `Pagar.me`, `Mercado Pago`, `Stripe`), HMAC-SHA256 + `timingSafeEqual` |
| **Documentos & Mensageria** | `jsPDF`, `qrcode`, Nodemailer (SMTP), Resend API, Meta WhatsApp Cloud API oficial |
| **Qualidade & Testes** | ESLint 9 (flat config Next 16), TypeScript `--noEmit`, Vitest (unitário + integração PG), Playwright (E2E) |

---

## 3. Arquitetura de Rotas (65 Rotas Compiladas)

```text
/                                   → Website Institucional — Início (público)
/site                               → Website Institucional — Início
/site/{sobre,modalidades,turmas,professores,galeria,espetaculos,noticias,contato,aula-experimental,pre-matricula}

/login | /esqueci-senha | /redefinir-senha | /auth/callback

/admin/*                            → Painel Administrativo (AppShell recolhível + Busca Global Ctrl+K)
  /admin/dashboard                  → Dashboard Central (Escolar + Financeiro + Website/Leads + Bilheteria)
  /admin/alunos | /admin/alunos/[id]→ Alunos + Ficha em 8 abas + Documentos privados LGPD
  /admin/responsaveis               → Responsáveis (Legal/Financeiro, múltiplos alunos)
  /admin/matriculas                 → Matrículas, renovações, transferências e histórico
  /admin/turmas | /admin/professores→ Modalidades, turmas (capacidade transacional) e professores
  /admin/frequencia                 → Chamada em lote e relatórios
  /admin/financeiro                 → Dashboard Financeiro Escolar (Recharts + drill-down de pessoas)
  /admin/cobrancas                  → Cobranças, geração mensal idempotente, regras e baixas manuais
  /admin/pagamentos                 → Extrato de recebimentos e estornos auditados
  /admin/pagamentos-online          → Provedores (comparativo), transações PIX/Cartão, reconciliação e webhooks
  /admin/inadimplencia              → Painel de inadimplentes únicos separado de títulos vencidos
  /admin/recibos | /admin/recibos/[id] → Recibos PDF imutáveis (REC- e EST-) e reenvio por e-mail
  /admin/comunicacao                → Régua automática (D-5..D+15), comunicados e logs de envio
  /admin/espetaculos | /admin/mapa-assentos | /admin/bilheteria | /admin/vendas | /admin/clientes | /admin/bilheteria/financeiro
  /admin/website                    → CMS (Páginas/SEO, Notícias, Galerias) e Funil de Leads
  /admin/relatorios | /admin/configuracoes

/portal/*                           → Portal Externo dos Responsáveis (RLS estrito)
  /portal                           → Visão geral, alertas e dados de contato/preferências LGPD
  /portal/alunos                    → Alunos vinculados, turmas, horários e ingressos de espetáculos
  /portal/financeiro                → Resumo financeiro e demonstrativo por tipo
  /portal/cobrancas                 → Mensalidades, eventos, figurinos e pagamento online PIX/Cartão
  /portal/recibos                   → Visualização e download de recibos PDF
  /portal/documentos                → Documentos privados LGPD (URL assinada 60s)
  /portal/comunicados               → Comunicados gerais e avisos pessoais

/comprovantes/[saleId]              → Comprovante/PDF/QR Code de bilheteria (equipe ou família vinculada)
/api/reports/export                 → Exportação CSV Bilheteria (anti-CSV Injection, rate-limited)
/api/school/students/export         → Exportação CSV Alunos (anti-CSV Injection, rate-limited)
/api/webhooks/payments/[provider]   → Endpoint público autenticado por assinatura criptográfica + idempotência
```

> **Retrocompatibilidade V1:** Todas as rotas legadas (`/dashboard`, `/bilheteria`, `/financeiro`, `/vendas`, `/clientes`, `/espetaculos`, `/mapa-assentos`, `/relatorios`, `/configuracoes`) redirecionam preservando `query params` e `[id]`.

---

## 4. Organização do Código (`src/`)

```text
src/
├── proxy.ts                        # Middleware Next.js 16 (sessão, rotas públicas /site e /api/webhooks, isolamento /portal vs /admin)
├── actions/                        # Server Actions por domínio (auth, school, financial, online-payments, communications, portal, website, sales, events, venue, settings)
├── app/                            # Rotas App Router: (public)/site, (auth), (admin)/admin, (portal)/portal, (dashboard) legado, comprovantes, api
├── components/                     # UI organizada por domínio (layout, dashboard, students, guardians, enrollments, classes, attendance, financial, billing, communications, portal, website, box-office, seat-map, venue, events, sales, receipts, customers, settings)
├── lib/
│   ├── auth/                       # session.ts, permissions.ts, safe-redirect.ts
│   ├── security/                   # rate-limit.ts, csv.ts
│   ├── supabase/                   # server.ts, client.ts, middleware.ts, admin.ts (server-only)
│   ├── financial/                  # engine.ts (centavos inteiros + contagem distinta de pessoas)
│   ├── payments/                   # catalog.ts, crypto.ts, registry.ts, webhook-processor.ts, reconciliation.ts, adapters/{asaas,pagarme,mercado-pago,stripe}.ts
│   ├── notifications/              # template-renderer.ts, email-dispatcher.ts, whatsapp-provider.ts, billing-rule-runner.ts
│   ├── queries/                    # Consultas por domínio (analytics, school, financial, online-payments, communications, portal, website, sales, venue-and-events)
│   ├── pdf/ & email/               # Recibos PDF (bilheteria e financeiro escolar) + mailers SMTP/Resend
│   └── validations/                # Schemas Zod por domínio
└── types/                          # Contratos TypeScript (domain, school, financial, online-payments, communications, website)
```
