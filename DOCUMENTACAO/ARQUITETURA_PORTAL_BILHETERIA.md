# Arquitetura Técnica — Portal do Responsável, Bilheteria Online e Fila Virtual | BalletTicket

> **Data:** 13/12/2026  
> **Princípio Central:** Evolução 100% aditiva e não-destrutiva sobre o BalletTicket V2.0, preservando todas as 15 tabelas da Bilheteria V1, o mapa oficial de **532 assentos** do Teatro Bangu Shopping e a separação financeira entre mensalidades e bilheteria.

---

## 1. Modelo de Dados — Reutilização e Novas Estruturas

### 1.1 Portal do Responsável (Evolução Aditiva)
Reutilizamos integralmente `guardians`, `student_guardians`, `students`, `enrollments`, `classes`, `class_schedules`, `class_students`, `attendance_records`, `student_documents`, `charges`, `billing_payments`, `billing_receipts`, `notifications` e `communication_preferences`.

Nova estrutura leve:
- **`guardian_change_requests`**: solicitações de alteração de dados sensíveis do aluno/responsável enviadas pelo Portal para aprovação da secretaria (`status: pending | approved | rejected`, `requested_fields JSONB`, `reviewed_by`, `reviewed_at`, `review_notes`).

### 1.2 Espetáculos com Múltiplas Apresentações (100% Retrocompatível)
Para suportar múltiplas apresentações sem quebrar nenhuma FK existente (`event_seats`, `sales`, `sale_items`, `complimentary_tickets` e os 45 ingressos já vendidos):
- **`shows`** (novo agrupador opcional): nome do espetáculo, sinopse, imagem de capa, classificação indicativa, informações importantes, políticas de venda.
- **`events`** (existente — representa cada apresentação/sessão): colunas aditivas opcionais:
  - `show_id UUID REFERENCES public.shows(id)`
  - `performance_label TEXT` (ex.: `"Sessão Sábado 16h"`, `"Sessão Domingo 19h"`)
  - `cover_image_url TEXT`, `age_rating TEXT`, `important_info TEXT`
  - `max_tickets_per_order INTEGER NOT NULL DEFAULT 6`
  - `reservation_duration_minutes INTEGER NOT NULL DEFAULT 20`
  - `payment_grace_minutes INTEGER NOT NULL DEFAULT 5`
  - `online_sales_enabled BOOLEAN NOT NULL DEFAULT FALSE`
  - `public_sale_stage TEXT` (`preparing`, `announced`, `awaiting_open`, `waiting_room`, `open`, `sold_out`, `closed`, `cancelled`)

### 1.3 Motor de Reservas de 20 Minutos (Inventário Único)
- **`ticket_reservations`**:
  - `id UUID PRIMARY KEY`, `school_id`, `event_id` (apresentação), `user_id` (opcional se visitante autorizado), `guardian_id` (opcional), `session_token_hash TEXT`, `queue_admission_id UUID`, `idempotency_key TEXT`, `status` (`active`, `in_payment`, `confirmed`, `expired`, `cancelled`, `conflict_refunded`), `created_at`, `expires_at TIMESTAMPTZ` (fixo em `created_at + 20 min`, **nunca reiniciado** ao adicionar novos assentos), `payment_started_at`, `payment_grace_until`, `confirmed_sale_id UUID`, `released_at`, `release_reason`.
- **`ticket_reservation_seats`**:
  - `id UUID PRIMARY KEY`, `reservation_id`, `event_id`, `event_seat_id`, `unit_price_cents`, `holder_name TEXT`, `created_at`.
- **Extensão aditiva em `event_seats`**:
  - `active_reservation_id UUID REFERENCES public.ticket_reservations(id) ON DELETE SET NULL`
  - `hold_kind TEXT` (`online_reservation`, `in_payment`, `admin_hold`, `complimentary`, `blocked`) — permite diferenciar visualmente no mapa todos os 8 estados exigidos.
  - `status` preserva `available | reserved | sold | blocked` (zero quebra na V1).

### 1.4 Fila Virtual e Sala de Espera
- **`virtual_queues`**: 1:1 com `event_id` (`is_enabled`, `waiting_room_opens_at`, `sales_open_at`, `sales_close_at`, `batch_size`, `max_concurrent_buyers`, `admission_ttl_minutes`, `require_auth`, `is_paused`, `lottery_executed_at`, `lottery_seed_hash`, `max_tickets_per_purchase`).
- **`virtual_queue_entries`**: uma entrada única por `(queue_id, identity_key)` (`user_id` ou fingerprint/sessão assinada), `entered_at`, `entered_before_open BOOLEAN`, `assigned_position INTEGER`, `status` (`waiting_room`, `queued`, `admitted`, `completed`, `expired`, `left`), `signed_token_jti UUID UNIQUE`, `last_heartbeat_at`.
- **`virtual_queue_admissions`**: registro da janela de compra liberada (`entry_id`, `admitted_at`, `expires_at`, `released_at`, `release_reason`, `batch_number`).
- **`virtual_queue_events`**: trilha imutável de auditoria (abertura de sala, execução do sorteio com seed, liberação de lotes, pausas, expirações e ações administrativas).

### 1.5 Pagamentos Online da Bilheteria e Ingressos Digitais
Para manter **separação estrita de receitas** entre Mensalidades (`charges`/`billing_payments`) e Bilheteria (`sales`/`payments`):
- **`ticket_payment_transactions`**: vinculada a `reservation_id`, `event_id`, `sale_id` (após confirmação), `provider` (`asaas`, `pagarme`, `mercado_pago`, `stripe`), `method` (`pix`, `credit_card`, `debit_card`), `idempotency_key` UNIQUE, `external_id` UNIQUE por provedor, `amount_cents`, `status`, `pix_qr_code_base64`, `pix_copy_paste`, `checkout_url`, `confirmed_at`, `refund_required BOOLEAN`, `refunded_at`.
- **`ticket_payment_events`**: log idempotente de webhooks recebidos (`UNIQUE (provider, event_id)`), assinatura validada, payload bruto e resultado.
- **`sale_items` (estendida aditivamente)** + **`ticket_validation_logs`**:
  - `sale_items` já possui `ticket_code UUID UNIQUE`, `qr_payload TEXT`, `checked_in_at TIMESTAMPTZ`. Adicionamos `holder_name TEXT`, `holder_document TEXT`, `checked_in_by UUID`, `validation_version INTEGER`.
  - `ticket_validation_logs`: histórico completo de leituras na portaria (`valid`, `already_used`, `cancelled`, `invalid_signature`, `admin_override`).

---

## 2. Estratégia de Concorrência (Zero Venda Duplicada)

```mermaid
sequenceDiagram
  participant U1 as Comprador Online A
  participant U2 as Balcão Presencial / Comprador B
  participant PG as PostgreSQL (RPC Transacional)

  par Solicitação simultânea no assento A12
    U1->>PG: reserve_seats(event_id, [A12], session_A)
    U2->>PG: reserve_seats / create_box_office_sale(event_id, [A12])
  end

  Note over PG: 1. Ordena event_seat_ids (evita deadlock)<br/>2. SELECT ... FOR UPDATE OF es (lock pessimista)<br/>3. Expira reservas vencidas (expires_at <= NOW())<br/>4. Valida 100% dos assentos solicitados (tudo ou nada)

  PG-->>U1: Reserva confirmada (expires_at = NOW() + 20 min)
  PG-->>U2: SEAT_UNAVAILABLE ("Este assento acabou de ser reservado por outra pessoa")
```

**Regras invioláveis no PostgreSQL:**
1. **Atomicidade total (All-or-Nothing):** Se o usuário pede 5 assentos e 1 não está disponível, a transação faz rollback integral e devolve os IDs indisponíveis sem criar reserva parcial involuntária.
2. **Sem índices parciais com `NOW()`:** Exclusividade garantida por estado persistido (`event_seats.status` + `active_reservation_id`) protegido por `SELECT ... FOR UPDATE` ordenado por `es.id`, mais o índice único `uq_sale_items_active_event_seat (event_seat_id) WHERE status = 'active'`.
3. **Cronômetro imutável no servidor:** Ao adicionar assentos à mesma reserva ativa, o RPC reutiliza o `expires_at` original da reserva — nunca reinicia os 20 minutos.
4. **Inventário único Online + Presencial:** `create_box_office_sale` passa a chamar a mesma lógica de limpeza de reservas expiradas + checagem de `status <> 'available'`, impedindo o balcão de vender qualquer assento com reserva online ativa ou em pagamento.

---

## 3. Estratégia da Fila Virtual (Anti-Fraude e Escalabilidade)

1. **Separação de domínios:** A fila controla exclusivamente a **admissão** à página do mapa; o motor de reservas controla os **assentos**.
2. **Sala de Espera (T-30 min até T0):**
   - Usuários entram e recebem `entry_id` + cookie `httpOnly` assinado HMAC-SHA256 (`BT_QUEUE_TOKEN`).
   - Cada usuário autenticado (ou sessão) possui no máximo **1 entrada ativa** por fila (`UNIQUE (queue_id, identity_key)`).
   - Na abertura (`T0`), a RPC `assign_queue_positions` gera uma semente criptográfica auditável (`gen_random_bytes(16)`), ordena todos os presentes com `entered_before_open = TRUE` por `sha256(seed || entry_id)` (sorteio determinístico e auditável em `virtual_queue_events`) e atribui posições `1..N`.
   - Quem chega após `T0` recebe `MAX(assigned_position) + 1` (FIFO estrito, sem alterar quem já tem posição).
3. **Liberação progressiva controlada:**
   - Capacidade simultânea (`max_concurrent_buyers`) controla quantas `virtual_queue_admissions` ativas podem coexistir.
   - À medida que compradores concluem, cancelam ou expiram, novos lotes são admitidos automaticamente.
   - O endpoint do mapa/reserva exige token de admissão válido e não expirado quando a fila está ativa.
4. **Escalabilidade em picos:**
   - Sala de espera e posição na fila usam leitura leve em polling com intervalo controlado + jitter (`5s`–`10s`) e rate limiting por IP/usuário.
   - Canal **Supabase Realtime** (`postgres_changes` em `event_seats`) é aberto **somente** para compradores admitidos na bilheteria, protegendo os limites de conexões simultâneas do Supabase.

---

## 4. Estratégia de Pagamentos Online (Recomendação Técnica)

O BalletTicket já possui 4 adaptadores prontos em `src/lib/payments/adapters/`:

| Provedor | PIX QR Code + Copia e Cola | Cartão de Crédito | Cartão de Débito | Validação de Webhook | Recomendação para Bilheteria |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **Asaas** | Sim | Sim | Não | Header `asaas-access-token` (tempo constante) | **Recomendado #1** se a escola já usar para mensalidades (taxa PIX fixa baixa e sandbox imediato) |
| **Pagar.me (Stone)** | Sim | Sim | Sim (3DS) | HMAC-SHA256 (`x-hub-signature-256`) | **Recomendado #1 para Bilheteria** em alto volume (PIX + Crédito + Débito + HMAC forte) |
| **Mercado Pago** | Sim | Sim | Sim | HMAC-SHA256 (`x-signature`) | Boa alternativa de rápida aprovação (taxas de cartão ligeiramente maiores) |
| **Stripe Brasil** | Restrito | Sim | Não | HMAC-SHA256 (`stripe-signature`) | Indicado somente se o foco for cartão sem PIX obrigatório |

**Proteções obrigatórias no fluxo de pagamento de ingressos:**
1. Preço calculado 100% no servidor a partir de `ticket_reservation_seats` (nunca do frontend).
2. Ao clicar em pagar, a reserva entra em `in_payment` com janela técnica curta e configurável (`payment_grace_minutes`, padrão 5 min) — sem extensão infinita.
3. Confirmação de venda **exclusivamente** via webhook assinado ou reconciliação server-side (`confirm_online_ticket_order` RPC `SECURITY DEFINER` com `is_trusted_server_context()`).
4. **Compensação pós-expiração:** se um pagamento for confirmado após a reserva expirar e algum assento já estiver `sold` para outro comprador, o sistema **não emite ingresso duplicado**; marca a transação com `refund_required = true`, registra evento crítico de auditoria e aciona estorno automático no adaptador (ou fila administrativa de estorno).

---

## 5. Estratégia de Ingressos Digitais e QR Code

- Payload do QR Code: `BT1.<ticket_code>.<hmac_sha256_truncado>` — **zero dados pessoais** (sem nome, CPF, telefone ou e-mail no QR Code).
- Gerado e liberado **somente** quando `sales.status = 'confirmed'` e `sale_items.status = 'active'`.
- Validação na portaria consulta `sale_items` + verifica assinatura HMAC + marca `checked_in_at` atomicamente (`FOR UPDATE`), rejeitando segunda leitura e registrando cada tentativa em `ticket_validation_logs`.
