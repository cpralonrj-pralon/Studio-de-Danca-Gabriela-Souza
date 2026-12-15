# Plano de Implementação por Fases — Portal do Responsável + Bilheteria Online + Fila Virtual

> **Data:** 13/12/2026  
> **Protocolo:** Execução sequencial fase por fase, com validação (`typecheck`, `lint`, `test`, `build`, `test:e2e`) e aprovação explícita antes de avançar para a fase seguinte.

---

## Visão Geral das Fases

| Fase | Escopo Principal | Migration / Banco | Complexidade | Status |
| :---: | :--- | :--- | :---: | :---: |
| **FASE 0** | Auditoria do projeto, conferência do Teatro Bangu Shopping (532 assentos), arquitetura e plano | Nenhuma (somente leitura) | Baixa | **Concluída** |
| **FASE 1** | **Portal do Responsável Completo:** navegação 11 módulos, dashboard renovado, Minha Família, Ficha individual do aluno (`/portal/alunos/[id]`), Frequência, Meu Perfil, fluxo de solicitação de alteração cadastral p/ secretaria, correção do bug `events(name)` e painel de revisão em `/admin/responsaveis` | `0014_portal_guardian_enhancements.sql` | Média | **Concluída** |
| **FASE 2** | **Bilheteria Online — Catálogo & Mapa Interativo:** agrupador `shows` + múltiplas apresentações (`events`), catálogo público/portal com 8 status, evolução do `InteractiveSeatMap` (8 estados acessíveis + Realtime + reconciliação `/api/ticketing/events/[eventId]/seats`) | `0015_online_ticketing_shows_and_map.sql` | Média-Alta | **Concluída** |
| **FASE 3** | **Motor de Reservas de 20 Minutos & Inventário Único:** `ticket_reservations`, `ticket_reservation_seats`, `ticket_reservation_history`, RPCs atômicas (`reserve_seats`, `remove_seat_from_reservation`, `release_ticket_reservation`, `expire_ticket_reservations`), cronômetro sincronizado com servidor, recuperação pós-refresh, integração com `create_box_office_sale` (balcão presencial) e endpoint cron `/api/cron/expire-reservations` | `0016_ticket_reservation_engine.sql` | **Alta (Crítica)** | **Concluída** |
| **FASE 4** | **Fila Virtual e Sala de Espera:** `virtual_queues`, `virtual_queue_entries`, `virtual_queue_admissions`, `virtual_queue_events`, sala de espera 30 min antes, sorteio auditável na abertura (`sha256`), FIFO pós-abertura, tokens assinados HMAC-SHA256, guard anti-bypass, liberação em lotes e reconexão | `0017_virtual_queue_engine.sql` | **Alta (Crítica)** | **Concluída** |
| **FASE 5** | **Pagamentos Online & Checkout da Bilheteria:** carrinho com cálculo 100% server-side, limite por compra, `ticket_payment_transactions`, `ticket_payment_events`, adaptadores (Asaas/Pagar.me/Mercado Pago/Stripe), extensão técnica curta (`in_payment`), webhook idempotente (`/api/webhooks/ticketing/[provider]` + fallback unificado) e fluxo de compensação/estorno pós-expiração | `0018_ticketing_online_payments.sql` | **Alta (Crítica)** | **Concluída** |
| **FASE 6** | **Ingressos Digitais, QR Code, PDF, E-mail e Portaria:** QR Code assinado HMAC (sem PII), PDF individual por assento, envio por e-mail, tela **Meus Ingressos** com portadores, e validador de portaria (`/admin/bilheteria/validar`) com `ticket_validation_logs` | `0019_digital_tickets_and_validation.sql` | Média-Alta | **Concluída** |
| **FASE 7** | **Painel Administrativo Operacional da Bilheteria & Fila:** dashboard ao vivo (reservas, fila, admissões, tempo médio, ocupação por setor), controles auditados de fila (ativar, abrir sala, pausar, liberar lote, capacidade) e controle de assentos (bloqueios, reserva admin, cortesias, cancelamentos) | Reutiliza `0015`–`0017` | Média-Alta | **Concluída** |
| **FASE 8** | **Testes Obrigatórios, Concorrência (100+ usuários paralelos), Carga e Homologação:** suíte completa cobrindo Portal, Reservas, Concorrência real (100+ requisições simultâneas no mesmo assento), Fila, Pagamentos/Webhooks, Bilheteria integrada Online + Presencial e documentação final | Nenhuma | Alta | **Concluída** |

---

## Detalhamento das Entregas Iniciais — FASE 1 (Próxima Etapa)

Caso aprovada, a **FASE 1** entregará:
1. Migration não-destrutiva `0014_portal_guardian_enhancements.sql`:
   - Tabela `guardian_change_requests` com RLS (responsável cria/visualiza apenas as próprias; admin/secretaria aprova/rejeita com auditoria).
   - Política RLS de leitura de `attendance_records` para responsáveis vinculados (`is_guardian_of_student(student_id)`), garantindo visualização segura de frequência.
2. Navegação completa no `PortalShell` (responsiva desktop + mobile):
   - Início (`/portal`), Minha Família (`/portal/familia`), Meus Alunos (`/portal/alunos`), Turmas e Horários (`/portal/turmas`), Frequência (`/portal/frequencia`), Financeiro (`/portal/financeiro`), Comunicados (`/portal/comunicados`), Espetáculos (`/portal/espetaculos`), Comprar Ingressos (`/portal/comprar-ingressos`), Meus Ingressos (`/portal/meus-ingressos`), Meu Perfil (`/portal/perfil`).
3. Dashboard do Responsável renovado com dados reais (próximas aulas, frequência recente, resumo financeiro, comunicados, próximos espetáculos e últimos ingressos).
4. Tela **Minha Família** + **Detalhes do Aluno (`/portal/alunos/[id]`)** com validação estrita de vínculo no backend e no RLS + formulário de atualização de campos autorizados e solicitação de alteração sensível à secretaria.
5. Correção do bug em `src/lib/queries/portal.ts` (`events(name)`).
6. Fluxo no painel administrativo (`/admin/responsaveis`) para convidar/vincular conta de login ao responsável e aprovar solicitações cadastrais pendentes.

---

## Decisões que Precisam de Aprovação Antes das Fases Seguintes

1. **Aprovação para iniciar a FASE 1 (Portal do Responsável)?**
2. **Provedor de Pagamento para Bilheteria Online (para a Fase 5):** Qual gateway a escola pretende adotar em produção (**Asaas**, **Pagar.me/Stone**, **Mercado Pago** ou **Stripe**)? *(Todas as interfaces de adaptadores suportam troca sem retrabalho, mas a homologação real em sandbox/produção dependerá das credenciais do escolhido.)*
3. **Política de compra na Bilheteria Online (para Fases 2–4):**
   - Compradores externos (avós, amigos sem login de responsável) também poderão comprar ingressos online ou a venda online inicial será exclusiva para responsáveis autenticados? *(Podemos deixar configurável por espetáculo, com padrão configurável pelo administrador.)*
   - Limite padrão de ingressos por compra (sugestão inicial: **6 ingressos por pedido**).
