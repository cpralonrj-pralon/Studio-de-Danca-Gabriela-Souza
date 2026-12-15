# Plano de Testes e Qualidade — BalletTicket V2.0

> **Última atualização:** 12/12/2026
> **Ferramentas:** Vitest (unitários e integração PostgreSQL), Playwright (E2E), TypeScript (`tsc --noEmit`), ESLint 9 (`eslint .`) e Next.js production build (`next build`).

---

## 1. Comandos Oficiais de Validação

| Camada | Comando | Escopo |
| :--- | :--- | :--- |
| **Build de Produção** | `npm run build` | Compila todas as 65 rotas App Router (Admin, Portal, Website Público e APIs/Webhooks) |
| **Checagem Estática** | `npm run typecheck` | Validação TypeScript estrita (`tsc --noEmit`) com 0 erros |
| **Análise Estática** | `npm run lint` | ESLint 9 + `eslint-config-next` com 0 erros e 0 avisos |
| **Testes Unitários & Integração** | `npm test` | Executa toda a suíte Vitest (`tests/unit/*.test.ts` + `tests/integration/*.test.ts` quando `DATABASE_URL` está presente) |
| **Testes E2E (Navegador)** | `npm run test:e2e` | Executa os cenários Playwright em `tests/e2e/` (requer servidor rodando em `PLAYWRIGHT_BASE_URL` e navegadores instalados via `npx playwright install chromium`) |

---

## 2. Cobertura das 20 Prioridades da Seção 17

| # | Prioridade | Suíte(s) Responsável(is) | Status |
| :---: | :--- | :--- | :---: |
| 1 | Cadastro de alunos | `phase2-school-management.test.ts` | Coberto |
| 2 | Vínculo de responsáveis | `phase2-school-management.test.ts`, `phase8-real-scenarios.test.ts` | Coberto |
| 3 | Matrículas | `phase2-school-management.test.ts`, `phase8-real-scenarios.test.ts` | Coberto |
| 4 | Geração automática de mensalidades | `phase3-financial-billing.test.ts`, `postgres-v2-rls-and-billing.test.ts` | Coberto |
| 5 | Prevenção de duplicidade | `phase3-financial-billing.test.ts`, `postgres-v2-rls-and-billing.test.ts` | Coberto |
| 6 | Cálculo de descontos (fixo, %, bolsa, irmãos, pontualidade) | `phase3-financial-billing.test.ts`, `phase8-real-scenarios.test.ts` | Coberto |
| 7 | Cálculo de juros e multa em centavos | `phase3-financial-billing.test.ts`, `phase8-real-scenarios.test.ts` | Coberto |
| 8 | Pagamentos parciais | `phase3-financial-billing.test.ts`, `phase8-real-scenarios.test.ts` | Coberto |
| 9 | Quitação de múltiplas cobranças | `phase3-financial-billing.test.ts`, `phase8-real-scenarios.test.ts` | Coberto |
| 10 | Conciliação online | `phase4-online-payments.test.ts` | Coberto |
| 11 | Inadimplência (pessoas únicas vs cobranças) | `phase3-financial-billing.test.ts`, `phase8-real-scenarios.test.ts` | Coberto |
| 12 | Estornos (preservação do recibo original + EST-) | `phase3-financial-billing.test.ts`, `phase8-real-scenarios.test.ts` | Coberto |
| 13 | Recibos PDF | `phase3-financial-billing.test.ts`, `phase8-real-scenarios.test.ts`, `receipt-email.test.ts` | Coberto |
| 14 | Webhooks (assinatura HMAC/token, anti-replay, duplicidade) | `phase4-online-payments.test.ts`, `phase8-real-scenarios.test.ts`, `v2-flows.spec.ts` | Coberto |
| 15 | Envio de e-mails | `receipt-email.test.ts`, `phase5-communications-and-portal.test.ts` | Coberto |
| 16 | Envio de WhatsApp oficial (sem simulação) | `phase5-communications-and-portal.test.ts` | Coberto |
| 17 | Portal dos responsáveis | `phase5-communications-and-portal.test.ts`, `v2-flows.spec.ts` | Coberto |
| 18 | RLS e isolamento de perfis | `phase1-security-and-foundation.test.ts`, `phase5`, `phase7`, `postgres-v2-rls-and-billing.test.ts` | Coberto |
| 19 | Bilheteria e concorrência de assentos | `concurrency-and-seat-engine.test.ts`, `postgres-concurrency.test.ts`, `phase7-ticketing-integration.test.ts` | Coberto |
| 20 | Website institucional e Leads | `phase6-website-and-leads.test.ts`, `v2-flows.spec.ts` | Coberto |

---

## 3. Validação dos 10 Cenários Reais Obrigatórios

Todos os 10 cenários explícitos da Seção 17 são validados de forma automatizada (incluindo saldos exatos em centavos e estados finais):

1. **Aluno com 3 mensalidades (2 pagas e 1 atrasada):** contado exatamente **1 vez** como inadimplente, separado das 3 cobranças (`phase8-real-scenarios.test.ts`).
2. **Dois irmãos com um responsável financeiro:** desconto de irmãos + contagem de 2 pessoas distintas sob 1 responsável (`phase8-real-scenarios.test.ts`).
3. **Aluno com bolsa integral (100%):** cobrança R\$ 0,00 sem gerar falsa inadimplência (`phase8-real-scenarios.test.ts`).
4. **Pagamento parcial de uma mensalidade:** saldo exato restante + multa/juros apenas sobre principal em aberto (`phase8-real-scenarios.test.ts`).
5. **Pagamento de 3 cobranças em uma transação:** soma exata das alocações igual ao recibo PDF consolidado (`phase8-real-scenarios.test.ts`).
6. **Pagamento confirmado por webhook duplicado:** mesmo `event_id` bloqueado por `UNIQUE(provider, event_id)` e RPC idempotente (`phase4` + `phase8`).
7. **Estorno de pagamento:** saldo líquido recalculado, recibo original preservado e documento `EST-...` emitido (`phase3` + `phase8`).
8. **Alteração de valor de mensalidade com cobranças antigas:** títulos anteriores preservam o valor histórico intacto (`phase8-real-scenarios.test.ts`).
9. **Dois operadores tentando vender o mesmo assento:** trava transacional impede venda duplicada (`concurrency-and-seat-engine.test.ts` + `postgres-concurrency.test.ts`).
10. **Responsável tentando acessar aluno sem vínculo:** bloqueado no RLS do banco (`is_guardian_of_student`), nas Server Actions e nas rotas (`phase5` + `phase8` + `postgres-v2-rls-and-billing.test.ts`).

---

## 4. Execução em Ambiente de Homologação / CI

```powershell
# 1. Qualidade estática e build
npm run build
npm run typecheck
npm run lint

# 2. Testes unitários (+ integração PostgreSQL se DATABASE_URL estiver definida)
npm test

# 3. Testes E2E Playwright (com servidor rodando em http://localhost:3000)
npx playwright install chromium
npm run test:e2e
```
