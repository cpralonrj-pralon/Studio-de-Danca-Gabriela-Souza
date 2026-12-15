# Integrações Externas — BalletTicket V2.0

> **Última atualização:** 12/12/2026
> **Regra de segurança:** Nenhuma chave de API, token ou segredo de webhook é armazenado no banco de dados ou no repositório. Todas as credenciais residem exclusivamente em variáveis de ambiente do servidor (`.env.local` / Vercel / provedor de hospedagem). O sistema **nunca** simula pagamentos em produção.

---

## 1. Pagamentos Online (Arquitetura Independente de Provedor)

A camada de pagamentos online (`src/lib/payments/`) implementa o padrão **Adapter** com a interface `PaymentProviderAdapter`, permitindo trocar de provedor no futuro sem reconstruir o módulo financeiro, cobranças, recibos ou portal dos responsáveis.

### 1.1. Comparativo Técnico de Provedores Compatíveis (Aprovação da Diretoria)

Antes de ativar credenciais de produção, escolha o provedor que melhor atende ao perfil operacional da escola:

| Critério | **Asaas** *(Recomendado)* | **Pagar.me (Stone)** *(Recomendado)* | **Mercado Pago** | **Stripe Brasil** |
| :--- | :--- | :--- | :--- | :--- |
| **PIX (QR Code + Copia e Cola)** | Sim (nativo) | Sim (nativo) | Sim (nativo) | Não nativo (restrito) |
| **Cartão de Crédito** | Sim (link/checkout seguro) | Sim (Checkout v5) | Sim (Checkout Pro) | Sim (Stripe Checkout) |
| **Cartão de Débito** | Não nativo | Sim (com 3DS) | Sim | Não (nacional) |
| **Custos típicos estimados** | PIX fixo baixo (~R\$ 0,99–1,99); Crédito ~2,99% + taxa fixa | PIX ~0,99%–1,19%; Cartão negociado Stone/PJ | PIX ~0,99%; Crédito ~4,98% na hora; Débito ~3,99% | Crédito ~3,99% + R\$ 0,39 |
| **Validação de Webhook** | Header `asaas-access-token` (tempo constante) | HMAC-SHA256 (`x-hub-signature-256`) | HMAC-SHA256 (`x-signature` + `x-request-id`) | HMAC-SHA256 (`stripe-signature` + janela 5 min) |
| **Requisitos principais** | Conta PJ/PF aprovada + CPF/CNPJ do pagador | Conta PJ aprovada + CPF/CNPJ do pagador | Conta Mercado Pago + e-mail do pagador | Conta Stripe Brasil verificada (CNPJ) |
| **Limitações** | Sem débito nativo na maioria dos planos | Onboarding PJ mais rigoroso; débito depende de 3DS | Taxas de cartão mais altas no recebimento imediato | PIX restrito; foco em cartão/SaaS global |

> **Recomendação prática para escolas de dança no Brasil:**
> - **Asaas** se a prioridade for **mensalidades via PIX com taxa fixa baixa**, implantação rápida e sandbox imediato.
> - **Pagar.me (Stone)** se a escola exigir **PIX + Cartão de Crédito + Cartão de Débito** no mesmo gateway com negociação PJ Stone.

---

### 1.2. Variáveis de Ambiente por Provedor

Configure no servidor apenas as variáveis do provedor escolhido:

#### Asaas
```env
ASAAS_API_KEY=...
ASAAS_WEBHOOK_TOKEN=...
# Opcional (sobrescreve URL padrão sandbox/produção):
# ASAAS_API_BASE_URL=https://api.asaas.com/v3
```

#### Pagar.me (API v5)
```env
PAGARME_SECRET_KEY=sk_...
PAGARME_WEBHOOK_SECRET=...
# Opcional:
# PAGARME_API_BASE_URL=https://api.pagar.me/core/v5
```

#### Mercado Pago
```env
MERCADOPAGO_ACCESS_TOKEN=APP_USR-...
MERCADOPAGO_WEBHOOK_SECRET=...
```

#### Stripe Brasil
```env
STRIPE_SECRET_KEY=sk_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

---

### 1.3. Endpoints de Webhook e Segurança

Cada provedor deve ser configurado para enviar eventos HTTP `POST` para:

- `https://<DOMINIO>/api/webhooks/payments/asaas`
- `https://<DOMINIO>/api/webhooks/payments/pagarme`
- `https://<DOMINIO>/api/webhooks/payments/mercado_pago`
- `https://<DOMINIO>/api/webhooks/payments/stripe`

#### Garantias Implementadas
1. **Validação criptográfica obrigatória:** assinaturas inválidas ou ausentes são rejeitadas com HTTP `401` e registradas em `payment_webhook_events` com `signature_valid = false` (headers sensíveis mascarados como `[REDACTED]`).
2. **Idempotência dupla:**
   - Banco de dados: constraint `UNIQUE (provider, event_id)` em `payment_webhook_events` garante que entregas duplicadas retornem HTTP `200` com `ignored_duplicate` sem reprocessar.
   - Transação: `confirm_online_payment_transaction` trava a linha `FOR UPDATE` e verifica se já existe `billing_payment_id` confirmado, garantindo que **nunca** sejam gerados dois pagamentos ou dois recibos para o mesmo pagamento.
3. **Confirmação exclusivamente no servidor:** as RPCs `confirm_online_payment_transaction`, `mark_online_payment_refunded` e `reconcile_online_payment_status` têm execução revogada de `PUBLIC`, `anon` e `authenticated` — somente `service_role` pode invocá-las.
4. **Reconciliação ativa:** caso um webhook falhe por instabilidade externa, o financeiro pode consultar o status diretamente no provedor (`/admin/pagamentos-online → Reconciliar Pendentes`) ou clicar em **Reprocessar** no log de webhooks.
5. **Conformidade PCI-DSS:** o servidor da escola nunca recebe número de cartão (PAN) nem CVV; cobranças de cartão utilizam links/checkouts hospedados pelo próprio provedor.

---

## 2. E-mail (SMTP / Resend)

Já integrado para comprovantes de bilheteria e recibos financeiros escolares (`src/lib/email/`):
- **SMTP (Nodemailer):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `EMAIL_FROM`.
- **Resend API (opcional/recomendado em produção):** `RESEND_API_KEY`, `EMAIL_FROM`.

---

## 3. WhatsApp Business Platform (API Oficial Meta Cloud API)

Integrado em `src/lib/notifications/whatsapp-provider.ts` exclusivamente via **API oficial WhatsApp Business Platform (Meta Cloud API)** — nunca utiliza automações não oficiais do WhatsApp Web e nunca simula envio sem credenciais.

```env
WHATSAPP_CLOUD_API_TOKEN=...
WHATSAPP_PHONE_NUMBER_ID=...
# Opcional (padrão v21.0):
# WHATSAPP_API_VERSION=v21.0
```

- Suporta envio de **templates oficiais aprovados pela Meta** (`cobranca_lembrete_5_dias`, `cobranca_vence_hoje`, `cobranca_atraso_3_dias`, `cobranca_atraso_7_dias`, `cobranca_atraso_15_dias`, `pagamento_confirmado`), mensagens de texto e documentos PDF.
- Normalização automática para formato E.164 brasileiro (`55 + DDD + número`).
- Respeita estritamente as preferências de comunicação LGPD configuradas pelo próprio responsável no Portal (`/portal`).

---

## 4. Rate Limiting Distribuído (Opcional / Recomendado em Produção)

`src/lib/security/rate-limit.ts` usa armazenamento em memória em desenvolvimento/instância única e ativa automaticamente **Upstash Redis REST** quando configuradas:
```env
UPSTASH_REDIS_REST_URL=...
UPSTASH_REDIS_REST_TOKEN=...
```
