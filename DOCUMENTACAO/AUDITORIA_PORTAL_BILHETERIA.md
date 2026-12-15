# Auditoria Técnica — Portal do Responsável, Bilheteria Online e Fila Virtual | BalletTicket

> **Data da auditoria:** 13/12/2026  
> **Escopo:** Fase 0 (somente leitura — nenhuma alteração estrutural ou migration executada).  
> **Escola ativa validada no Supabase:** **Studio Gabriela Souza** (`school_id: 943d0766-c9ac-4662-b4d0-c289dbb6c680`).

---

## 1. Diagnóstico da Arquitetura Atual

- **Stack validada:** Next.js 16.5.0 (App Router + Turbopack), React 19, TypeScript 5.8, Tailwind CSS v4, shadcn/ui + Radix UI, Lucide React, Zod, Recharts, jsPDF, Resend, Vitest (100 testes unitários aprovados) e Playwright (8 testes E2E aprovados).
- **Backend & Banco:** Supabase PostgreSQL com **13 migrations aplicadas** (`0001` a `0013`), Supabase Auth (cookies SSR + `src/proxy.ts` / `src/lib/supabase/middleware.ts`), Supabase Storage (`student-documents` privado, `website-media` público) e RLS ativo em todas as tabelas.
- **Autenticação & RBAC:** Perfis `admin`, `secretary`, `finance`, `teacher`, `communication`, `operator`, `guardian`. Responsáveis (`guardian`) são automaticamente isolados em `/portal` e bloqueados em `/admin/*` via middleware + `canAccessRoute()` + RLS no PostgreSQL.

---

## 2. Inventário Real do Banco de Dados (Conferência em Produção)

### 2.1 Teatro Bangu Shopping (Planta Oficial Conferida)
Conferência direta nas tabelas `venues`, `venue_floors`, `sectors`, `seating_rows`, `seats` e `event_seats` da escola **Studio Gabriela Souza** (`venue_id: bd68595a-a71c-49be-bf5c-24c96692c93a`):

| Piso | `floor_number` | Capacidade Registrada | Assentos Ativos Reais (`seats`) | Status |
| :--- | :---: | :---: | :---: | :--- |
| **1º Piso — Plateia** (Plateia + Camarotes) | 1 | 380 | **380** | 100% conferido |
| **2º Piso — Balcão** | 2 | 152 | **152** | 100% conferido |
| **Total Teatro Bangu Shopping** | — | **532** | **532** | **Intacto — NÃO recriar assentos** |

- **Espetáculo ativo em produção:** `"O Quebra Nozes"` (`id: ee1b22c6-baa8-44e0-b924-7d359f0940ea`, `2026-12-20 19:00`, status `open`).
  - Inventário real em `event_seats`: **532 assentos** (**487 disponíveis**, **45 vendidos**, **0 reservados**, **0 bloqueados**).
  - Vendas presenciais registradas em `sales`: **8 vendas** confirmadas.

### 2.2 Responsáveis e Vínculos Familiares
- Tabelas já existentes (`0007_school_management.sql`):
  - `students` (3 alunos cadastrados)
  - `guardians` (1 responsável cadastrado; `user_id` vinculado a `public.users(id)`, atualmente `0` responsáveis com login ativado)
  - `student_guardians` (2 vínculos ativos; suporta relação N:N com `relationship`, `is_legal_guardian`, `is_financial_guardian`, `is_primary_contact`)
  - `enrollments`, `classes`, `class_schedules`, `class_students`, `attendance_records`, `student_documents`
  - `charges`, `billing_payments`, `billing_receipts`, `notifications`, `communication_preferences`
- Helper RLS já existente e reutilizável: `public.is_guardian_of_student(student_id)` + `public.current_user_school_id()`.

---

## 3. O Que Já Existe vs. O Que Precisa Ser Criado

### 3.1 Portal do Responsável (`/portal/*`)
| Funcionalidade | Estado Atual | Lacunas / Evolução Necessária |
| :--- | :--- | :--- |
| Autenticação + isolamento `/portal` | **Concluído** | Criar fluxo assistido (admin/secretaria) para gerar/vincular acesso de login (`user_id`) ao responsável |
| Navegação atual (7 abas) | **Parcial** | Expandir para as **11 áreas** pedidas: Início, Minha Família, Meus Alunos, Turmas e Horários, Frequência, Financeiro, Comunicados, Espetáculos, Comprar Ingressos, Meus Ingressos, Meu Perfil |
| Dashboard do responsável | **Parcial** | Adicionar próximas aulas da semana, frequência recente, próximos espetáculos, atalho para comprar ingressos e últimos ingressos adquiridos |
| Minha Família & Detalhes do Aluno (`/portal/alunos/[id]`) | **Não implementado** | Criar visão familiar consolidada (irmãos, papéis legal/financeiro) + ficha individual do aluno com abas (dados autorizados, matrículas, horários, frequência, documentos, financeiro, espetáculos) e **solicitação de alteração cadastral sujeita à aprovação da secretaria** |
| Frequência no Portal (`/portal/frequencia`) | **Não implementado** | Exibir histórico real de `attendance_records` por aluno (respeitando vínculo RLS) |
| Financeiro do Responsável | **Concluído (integrado)** | Manter 100% sobre `charges`, `billing_payments` e `billing_receipts`, respeitando permissão de `is_financial_guardian` |
| Meus Ingressos (`/portal/meus-ingressos`) | **Parcial (bug menor)** | Corrigir bug em `portal.ts` linha 239 (`events(title)` → `events(name)`), exibir ingressos individuais com QR Code assinado, portadores, download em PDF e histórico de compras online + presenciais vinculadas |
| Meu Perfil (`/portal/perfil`) | **Não implementado** | Dados do responsável, preferências LGPD de comunicação e solicitação de alterações sensíveis |

### 3.2 Bilheteria Online, Mapa, Reservas e Fila Virtual
| Funcionalidade | Estado Atual | Lacunas / Evolução Necessária |
| :--- | :--- | :--- |
| Planta do teatro e `InteractiveSeatMap` | **Concluído (base reutilizável)** | Estender estados visuais acessíveis: Disponível, Selecionado por mim, Reservado por outro, Em pagamento, Vendido, Bloqueado, Cortesia, Reserva administrativa + **Supabase Realtime + reconciliação periódica** |
| Catálogo de Espetáculos & Múltiplas Apresentações | **Parcial** | Agrupar múltiplas sessões/apresentações sob um mesmo espetáculo (reutilizando `events` como cada apresentação com seu próprio `event_seats` — 100% retrocompatível com os 45 ingressos já vendidos!) e suportar os 8 status de venda |
| Motor de Reservas de 20 Minutos | **Não implementado** | Criar `ticket_reservations` + `ticket_reservation_seats` + RPCs atômicas (`reserve_seats`, `release_reservation`, `expire_reservations`, `start_payment_for_reservation`, `confirm_online_ticket_order`, `cancel_ticket_order`) usando hora oficial do PostgreSQL (`NOW() + interval '20 minutes'`) sem reiniciar cronômetro ao adicionar assentos |
| Inventário Único Online + Presencial | **Parcial** | Evoluir `create_box_office_sale` para expirar reservas vencidas antes do `FOR UPDATE` e impedir venda presencial de assento com reserva online ativa ou em pagamento |
| Fila Virtual e Sala de Espera | **Não implementado** | Criar `virtual_queues`, `virtual_queue_entries`, `virtual_queue_admissions`, `virtual_queue_events`, sala de espera 30 min antes, sorteio auditável na abertura, FIFO pós-abertura, tokens assinados HMAC-SHA256, liberação em lotes e reconexão |
| Pagamentos Online da Bilheteria | **Adaptadores prontos (4 gateways)** | Criar camada de transações online de bilheteria (`ticket_payment_transactions` + `ticket_payment_webhook_events`) reutilizando os 4 adaptadores (`asaas`, `pagarme`, `mercado_pago`, `stripe`), com extensão técnica curta durante processamento e **fluxo de compensação/estorno** para confirmação tardia após expiração |
| Ingressos Digitais + QR Code + Portaria | **Parcial (`sale_items.ticket_code`)** | Gerar QR Code assinado HMAC (sem dados pessoais em texto claro), PDF individual, envio por e-mail e módulo de check-in/portaria com `ticket_validation_logs` e bloqueio de dupla leitura |
| Painel Administrativo da Bilheteria Online & Fila | **Parcial (V1 presencial)** | Adicionar dashboard de operação ao vivo (reservas ativas/expiradas, sala de espera, fila, admissões, tempo médio, ocupação por setor) + controles auditados da fila e bloqueios/reservas administrativas |

---

## 4. Componentes e Tabelas Reutilizáveis

### 4.1 Tabelas a Reutilizar (SEM duplicação)
- **Identidade & Escolar:** `schools`, `users`, `students`, `guardians`, `student_guardians`, `enrollments`, `classes`, `class_schedules`, `class_students`, `attendance_records`, `student_documents`, `audit_logs`.
- **Financeiro Escolar:** `charges`, `billing_payments`, `billing_receipts`, `payment_provider_configs`, `notifications`, `communication_preferences`.
- **Bilheteria V1/V2:** `venues`, `venue_floors`, `sectors`, `seating_rows`, `seats`, `events`, `event_seats`, `customers`, `sales`, `sale_items`, `payments`, `complimentary_tickets`.

### 4.2 Componentes UI e Serviços Reutilizáveis
- `src/components/seat-map/interactive-seat-map.tsx` (planta fiel com 1º/2º pisos, zoom, PCD/acompanhante/obeso/visão parcial).
- `src/components/portal/portal-shell.tsx` e `src/lib/queries/portal.ts`.
- `src/lib/payments/adapters/*` (`asaas`, `pagarme`, `mercado_pago`, `stripe`), `src/lib/payments/crypto.ts`, `src/lib/payments/registry.ts` e `src/lib/security/rate-limit.ts`.
- `src/lib/pdf/` (geração de PDF com `jsPDF`) e `src/lib/email/` (Resend).

---

## 5. Riscos Técnicos Identificados

1. **Bug existente em `src/lib/queries/portal.ts` (linha 239):** A consulta faz `event:events(title, event_date)`, porém a coluna real da tabela `events` é `name` (não `title`), causando erro silencioso e retornando lista vazia em `ticketOrders`. Será corrigido já na Fase 1.
2. **Ausência de provedor de pagamento configurado em `.env.local`:** Hoje `ASAAS_API_KEY`, `PAGARME_SECRET_KEY`, `MERCADO_PAGO_ACCESS_TOKEN` e `STRIPE_SECRET_KEY` não estão definidos no ambiente local. Precisaremos da definição/aprovação da escola para homologar o provedor escolhido em Sandbox/Produção (enquanto toda a arquitetura de adaptadores, webhooks, idempotência e compensação será 100% implementada e testada).
3. **Concorrência de 100+ compradores no mesmo assento:** Sem `SELECT ... ORDER BY es.id FOR UPDATE` unificado entre reserva online e venda presencial (`create_box_office_sale`), dois processos concorrentes poderiam gerar conflito ou deadlock. A ordenação determinística de IDs + lock pessimista + índice único `uq_sale_items_active_event_seat` elimina essa possibilidade.
4. **Expiração confiável de reservas (20 min) e admissões de fila:** Não pode depender de `setTimeout` no navegador. A expiração precisa ser **híbrida**: (a) verificação preguiçosa atômica dentro das próprias RPCs (`reserve_seats`, `create_box_office_sale`, `admit_queue_user`) usando `NOW()` do PostgreSQL + (b) job periódico (`pg_cron` no Supabase ou endpoint protegido `/api/cron/ticketing-maintenance` com secret) para liberar assentos ociosos e atualizar o Realtime automaticamente.
5. **Pagamento tardio (Race Condition Pós-Expiração):** Se um webhook de PIX/cartão confirmar pagamento minutos depois de a reserva ter expirado e o assento ter sido vendido a outro comprador, o banco JAMAIS pode sobrescrever o assento nem emitir segundo ingresso — deve marcar a transação como `late_conflict_refund_required`, acionar estorno automático (quando suportado pelo adaptador) ou abrir alerta administrativo auditado.
6. **Sobrecarga no Supabase Realtime em abertura de vendas:** Conexões simultâneas em picos podem atingir limites do plano Supabase. A **Fila Virtual** absorverá o pico antes de abrir o canal Realtime do mapa (somente usuários admitidos acessam o mapa com Realtime; usuários na sala de espera/fila usam polling controlado com jitter/backoff sobre leitura leve).
7. **Proteção de Dados de Menores (LGPD):** Dados sensíveis de alunos menores (`cpf`, `birth_date`, `address`, `student_documents`) nunca podem vazar para outros responsáveis nem para payloads de QR Code; alterações cadastrais feitas pelo responsável passarão por fluxo de solicitação e aprovação pela secretaria (`guardian_profile_change_requests`).
