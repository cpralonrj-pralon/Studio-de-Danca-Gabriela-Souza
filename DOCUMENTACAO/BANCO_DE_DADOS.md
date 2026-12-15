# Banco de Dados — BalletTicket V2.0 (PostgreSQL / Supabase)

> **Última atualização:** 12/12/2026
> **Princípios estruturais:** UUID como identificador primário em todas as tabelas, chaves estrangeiras com integridade referencial, timestamps automáticos, valores monetários em **centavos inteiros** (`INTEGER` — nunca ponto flutuante), preparação SaaS via `school_id`, RLS obrigatório e **zero migrations destrutivas**.

---

## 1. Linha do Tempo de Migrations Versionadas (`supabase/migrations/`)

| # | Arquivo | Domínio | Natureza |
| :---: | :--- | :--- | :--- |
| `0001`–`0004` | Base V1 (`schema`, `seed`, `rls`, `rpc`) | Bilheteria Digital V1 (Teatros, Espetáculos, Assentos, Vendas, Pagamentos, Comprovantes, Auditoria) | Preservado 100% |
| `0005` | `0005_security_hardening_v1.sql` | Hardening `SECURITY DEFINER`, `is_trusted_server_context()`, `audit_logs` RLS, `get_event_seat_stats` | Aditiva / Hardening |
| `0006` | `0006_identity_rbac_v2.sql` | Identidade V2, 6 perfis RBAC, `school_settings`, `roles`, `permissions`, `user_permissions`, `consent_records` (LGPD) | Aditiva |
| `0007` | `0007_school_management.sql` | Gestão Escolar (12 tabelas), controle pessimista de capacidade de turma, RLS Professor/Responsável, bucket privado `student-documents` | Aditiva |
| `0008` | `0008_financial_billing.sql` | Financeiro Escolar e Mensalidades (12 tabelas isoladas da bilheteria), 4 RPCs transacionais, índice de idempotência mensal, bucket privado `billing-receipts` | Aditiva |
| `0009` | `0009_online_payments_webhooks.sql` | Pagamentos Online & Webhooks (3 tabelas, 3 RPCs `service_role` exclusivas, `UNIQUE(provider, event_id)`) | Aditiva |
| `0010` | `0010_communications_and_portal.sql` | Comunicação Automatizada & Portal (4 tabelas, seed régua D-5..D+15, trigger de interrupção ao quitar, RPCs do Portal) | Aditiva |
| `0011` | `0011_website_cms_and_leads.sql` | Website Institucional, CMS e Leads (6 tabelas, bucket público `website-media`, RPC `convert_lead_to_student` anti-duplicidade) | Aditiva |
| `0012` | `0012_ticketing_v2_integration.sql` | Vínculo opcional `student_id`/`guardian_id` em `customers` e `sales`, RPC `link_sale_to_school_family` e RLS do Portal para ingressos vinculados | Aditiva |

---

## 2. Catálogo de Tabelas por Domínio

### 2.1. Identidade, Permissões & Auditoria
- `schools`: dados institucionais da escola (tenant raiz).
- `school_settings`: identidade visual configurável (cores, logotipo, domínio, metadados).
- `users`: perfis de acesso vinculados a `auth.users` com enum `user_role` (`admin`, `secretary`, `finance`, `teacher`, `communication`, `guardian`, `operator`).
- `roles`, `permissions`, `role_permissions`, `user_permissions`: catálogo auditável de RBAC.
- `consent_records`: registro LGPD de consentimentos (incluindo menores).
- `audit_logs`: trilha imutável de auditoria (`actor_id = auth.uid()` validado por RLS).

### 2.2. Gestão Escolar
- `students`: alunos (`pre_registered`, `active`, `inactive`, `locked`, `cancelled`).
- `guardians` e `student_guardians`: responsáveis com papéis independentes (`is_legal_guardian`, `is_financial_guardian`) e suporte a múltiplos alunos/irmãos.
- `teachers`: professores com vínculo opcional à conta de login `teacher`.
- `modalities`, `classes`, `class_schedules`: modalidades, turmas com capacidade e grade horária semanal.
- `enrollments` e `enrollment_history`: contratos de matrícula com histórico imutável de alterações contratuais/financeiras.
- `class_students`: enturmação protegida pelo trigger `enforce_class_capacity` (`FOR UPDATE` em `classes`) + `sync_class_full_status`.
- `attendance_records`: chamadas (`present`, `absent`, `excused`, `cancelled_class`).
- `student_documents`: metadados de arquivos privados no bucket `student-documents`.

### 2.3. Financeiro Escolar (Separado da Bilheteria)
- `charge_types`: tipos de cobrança (seed: `enrollment`, `tuition`, `event`, `costume`).
- `billing_settings`: parâmetros de multa, juros, carência, desconto de irmãos e pontualidade.
- `discount_rules` e `scholarships`: regras de descontos e bolsas (parcial/integral).
- `billing_generation_runs`: histórico e auditoria de lotes de geração mensal.
- `charges` e `charge_items`: títulos com índice parcial único `uq_charges_idempotent_monthly` impedindo duplicidade por `(enrollment_id, competence_month)`.
- `billing_payments` e `payment_allocations`: pagamentos escolares (parciais, antecipados ou quitação de múltiplas cobranças).
- `billing_refunds`: registros auditáveis de estorno.
- `billing_receipts` e `billing_receipt_deliveries`: recibos imutáveis (`REC-...`) e documentos de estorno vinculados (`EST-...`) com histórico de envio.

### 2.4. Pagamentos Online & Webhooks
- `payment_provider_configs`: configuração não-sensível por provedor (`asaas`, `pagarme`, `mercado_pago`, `stripe`) — **zero credenciais no banco**.
- `payment_transactions`: transações online PIX/Cartão (`idempotency_key`, `external_id`, QR Code, PIX Copia e Cola, `checkout_url`).
- `payment_webhook_events`: log idempotente (`UNIQUE (provider, event_id)`) com status de assinatura e reprocessamento.

### 2.5. Comunicação Automatizada
- `notification_templates`: régua configurável (padrão: D-5, D0, D+3, D+7, D+15, pós-pagamento, matrícula).
- `communication_preferences`: opt-in/opt-out LGPD por canal e categoria gerenciado pelo responsável.
- `notifications`: fila/histórico de notificações e comunicados com índice único `uq_notifications_school_dedup`.
- `notification_logs`: log técnico por tentativa (SMTP, Resend, Meta WhatsApp Cloud API).

### 2.6. Website Institucional & Leads
- `website_pages`, `website_posts`, `website_galleries`, `website_media`: CMS completo e SEO.
- `leads` e `lead_history`: funil de captação (`new`, `in_progress`, `trial_scheduled`, `trial_completed`, `converted`, `not_converted`) estritamente privado para equipe.

### 2.7. Bilheteria Digital (V1 Preservada + Vínculo Opcional V2)
- `venues`, `venue_floors`, `sectors`, `seating_rows`, `seats`: planta estrutural configurável.
- `events`, `event_sector_prices`, `event_seats`: eventos e inventário de assentos.
- `customers`, `sales`, `sale_items`, `payments`: operação de bilheteria (com `student_id` e `guardian_id` opcionais em `customers`/`sales`, preservando receitas 100% isoladas do financeiro escolar).

---

## 3. Buckets no Supabase Storage

| Bucket | Visibilidade | Uso | Controle de Acesso |
| :--- | :---: | :--- | :--- |
| `student-documents` | **Privado** | Documentos de alunos e menores (LGPD) | URL assinada temporária (60s) após verificação RLS |
| `billing-receipts` | **Privado** | Recibos financeiros escolares em PDF | URL assinada / acesso autenticado com RLS |
| `website-media` | **Público** | Banners, capas de notícias e galeria do site | Leitura pública; escrita restrita a `admin`/`communication` |

---

## 4. Separação Contábil Garantida por Schema
- **Receita Escolar:** `charges` → `payment_allocations` → `billing_payments` → `billing_receipts` (+ `payment_transactions` online).
- **Receita de Bilheteria:** `events` → `sales` → `sale_items` → `payments`.
- Nenhuma consulta financeira soma ou mistura as duas origens.
