# Relatório de Testes, Concorrência e Homologação — Portal do Responsável + Bilheteria Online + Fila Virtual

> **Projeto:** BalletTicket — Studio Gabriela Souza  
> **Data de Homologação:** 13/12/2026  
> **Escopo:** Fases 0 a 8 concluídas e validadas (`typecheck`, `lint`, `Vitest`, `next build`, `Playwright E2E`).

---

## 1. Cobertura dos Testes Obrigatórios (Parte 16)

| Bloco | Cenários Validados | Arquivo de Teste |
| :--- | :--- | :--- |
| **16.1 Portal do Responsável** | 1 aluno, 2+ irmãos, 2 responsáveis (legal vs financeiro), bloqueio de aluno sem vínculo, permissões cadastrais, consulta financeira autorizada, estatísticas de frequência | `tests/unit/portal-phase1-family-and-security.test.ts` + `tests/unit/ticketing-phase8-mandatory-scenarios.test.ts` |
| **16.2 Motor de Reservas (20 min)** | Reserva 1 assento, múltiplos assentos atômicos, 2 usuários simultâneos, expiração após 20 min, reconexão sincronizada com relógio do servidor, cancelamento voluntário, inclusão de novos assentos **sem reiniciar os 20 min**, rejeição all-or-nothing, bloqueio de assento vendido | `tests/unit/ticketing-phase3-reservations.test.ts` + `tests/unit/ticketing-phase8-mandatory-scenarios.test.ts` |
| **16.3 Concorrência (100+ Paralelos)** | **120 usuários paralelos** disputando o mesmo assento A12 (estritamente 1 vencedor, 119 recusas, 0 duplicidades); **150 usuários paralelos** disputando grupos de 2–4 assentos sobrepostos (0 reservas parciais, 0 sobreposições); + suíte real PostgreSQL com 100 RPCs `reserve_seats` paralelas | `tests/unit/ticketing-phase8-mandatory-scenarios.test.ts` + `tests/integration/postgres-ticketing-concurrency-100.test.ts` |
| **16.4 Fila Virtual** | Sala de espera pré-abertura, sorteio inicial determinístico/auditável (`sha256`), FIFO pós-abertura, reconexão preservando posição sem duplicidade (`UNIQUE (queue_id, identity_key)`), pausa, expiração, encerramento, backoff e tokens HMAC anti-replay | `tests/unit/ticketing-phase4-virtual-queue.test.ts` + `tests/unit/ticketing-phase8-mandatory-scenarios.test.ts` |
| **16.5 Pagamentos & Webhooks** | Cálculo 100% server-side, limite por pedido, PIX/Cartão, webhook duplicado idempotente, assinatura inválida bloqueada com HTTP 401, confirmação atrasada pós-expiração gerando `conflict_refund_required` sem duplicar ingresso, validação HMAC do QR Code na portaria | `tests/unit/ticketing-phase5-online-payments.test.ts` + `tests/unit/ticketing-phase6-digital-tickets.test.ts` + `tests/unit/ticketing-phase8-mandatory-scenarios.test.ts` |
| **16.6 Bilheteria Integrada** | Venda presencial, venda online, reserva online bloqueia balcão presencial, venda presencial bloqueia compra online, bloqueio administrativo, `admin_hold`, cortesia e cancelamento devolvendo assento ao mapa | `tests/unit/ticketing-phase7-admin-ops.test.ts` + `tests/unit/ticketing-phase8-mandatory-scenarios.test.ts` |
| **E2E (Navegador Real)** | Catálogo público `/site/espetaculos` responsivo mobile (390×844), bloqueio de `/portal/*`, `/admin/bilheteria/validar` e `/admin/bilheteria/operacao` p/ visitantes, HTTP 401 em `/api/webhooks/ticketing/asaas` e `/api/cron/expire-reservations`, validação UUID em `/api/ticketing/events/[id]/seats` | `tests/e2e/ticketing-portal-flows.spec.ts` + `tests/e2e/v2-flows.spec.ts` + `tests/e2e/cms-flows.spec.ts` |

---

## 2. Arquitetura de Escalabilidade & Capacidade Validada (Parte 14)

- **Proteção contra pico de abertura:** a **Fila Virtual** mantém visitantes em polling controlado com backoff (≥ 8s na sala de espera), mantendo conexões **Supabase Realtime fechadas** até a admissão efetiva (`admitted`).
- **Capacidade simultânea recomendada (Supabase Free/Pro):**
  - Plano **Supabase Free** (até 200 conexões Realtime simultâneas): configurar `max_concurrent_buyers = 40–60` e `batch_size = 20–25`.
  - Plano **Supabase Pro** (500+ conexões Realtime simultâneas): configurar `max_concurrent_buyers = 120–200` e `batch_size = 40–50`.
- **Proteção contra deadlocks:** todas as RPCs críticas (`reserve_seats`, `create_box_office_sale`, `confirm_online_ticket_order`) ordenam os `event_seat_id` antes de aplicar `SELECT ... FOR UPDATE`.
- **Expiração independente do navegador:** endpoint protegido `POST /api/cron/expire-reservations` (autenticado por `CRON_SECRET`) + varredura preguiçosa dentro das próprias RPCs + botão manual no Painel Operacional (`/admin/bilheteria/operacao`).

---

## 3. Como Executar o Teste de Estresse Real (100 Paralelos no PostgreSQL)

Para validar 100 conexões concorrentes diretamente contra um banco PostgreSQL/Supabase com as migrations `0001`–`0019` aplicadas:

```powershell
$env:DATABASE_URL="postgresql://..."
$env:RUN_DB_CONCURRENCY_TESTS="1"
npx vitest run tests/integration/postgres-ticketing-concurrency-100.test.ts
```

---

## 4. Checklist dos 20 Critérios Finais de Aceitação (Parte 18)

- [x] 1. O responsável acessa o Portal (`/portal`) com autenticação segura.
- [x] 2. Visualiza todos os alunos vinculados (incluindo irmãos em `/portal/familia`).
- [x] 3. Consulta informações escolares autorizadas (turmas, horários, frequência e ficha individual).
- [x] 4. Consulta informações financeiras autorizadas (somente se `is_financial_guardian = true`).
- [x] 5. Visualiza espetáculos disponíveis (`/site/espetaculos` e `/portal/espetaculos`).
- [x] 6. Entra na Sala de Espera configurada para abertura.
- [x] 7. Recebe posição na fila por sorteio auditável (pré-abertura) ou FIFO (pós-abertura).
- [x] 8. Acessa a bilheteria somente após liberação verificada por token HMAC + banco.
- [x] 9. Visualiza o mapa interativo de assentos do Teatro Bangu Shopping (532 lugares intactos, 8 estados acessíveis).
- [x] 10. Reserva assentos atomicamente por 20 minutos via RPC `reserve_seats`.
- [x] 11. Visualiza cronômetro regressivo sincronizado com o relógio oficial do servidor.
- [x] 12. Recupera posição na fila e reserva ativa após atualizar a página ou reconectar.
- [x] 13. É impedido no banco de dados de reservar assento já ocupado/bloqueado/vendido.
- [x] 14. Realiza pagamento online via camada de adaptadores (PIX/Cartão) com confirmação exclusiva via webhook autenticado.
- [x] 15. Recebe ingressos digitais com QR Code assinado HMAC (zero PII), PDF individual e envio por e-mail.
- [x] 16. Consulta ingressos adquiridos e define portadores em `/portal/meus-ingressos`.
- [x] 17. A escola continua realizando vendas presenciais em `/admin/bilheteria`.
- [x] 18. Vendas online e presenciais compartilham exatamente o mesmo inventário (`event_seats`) e motor de trava.
- [x] 19. A fila virtual controla admissões em lotes evitando sobrecarga no motor de reservas e no Realtime.
- [x] 20. Não existe possibilidade de venda duplicada do mesmo assento (garantia transacional `FOR UPDATE` + compensação `conflict_refund_required`).

---

## 5. Checklist de Implantação em Produção

1. **Migrations SQL a aplicar no Supabase (em ordem, não-destrutivas):**
   - `0014_portal_guardian_enhancements.sql`
   - `0015_online_ticketing_shows_and_map.sql`
   - `0016_ticket_reservation_engine.sql`
   - `0017_virtual_queue_engine.sql`
   - `0018_ticketing_online_payments.sql`
   - `0019_digital_tickets_and_validation.sql`
2. **Variáveis de ambiente recomendadas em produção:**
   - `QUEUE_TOKEN_SECRET` e `TICKET_QR_SECRET` (segredos aleatórios 32+ bytes).
   - `CRON_SECRET` (para agendar `POST /api/cron/expire-reservations` a cada 1 minuto via Vercel Cron ou Supabase pg_cron).
   - Credenciais do provedor de pagamento escolhido (**Asaas**, **Pagar.me**, **Mercado Pago** ou **Stripe**) + segredo de webhook configurado em `/api/webhooks/ticketing/[provider]`.
   - Credenciais de e-mail (`SMTP_*` ou `RESEND_API_KEY` + `EMAIL_FROM`).
