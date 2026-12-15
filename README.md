# BalletTicket V2.0 — Plataforma Completa de Gestão para Escolas de Dança

Plataforma web full-stack que integra **Gestão Escolar**, **Financeiro e Mensalidades**, **Bilheteria Digital Online e Presencial com Fila Virtual**, **Portal dos Responsáveis**, **Comunicação Automatizada (E-mail + WhatsApp)** e **Website Institucional com CMS Visual**.

Arquitetura preparada com `school_id` e Row Level Security (RLS) para futura evolução SaaS multi-escola.

---

## Principais Módulos

### 1. Gestão Escolar (`/admin`)
- **Alunos e Responsáveis:** cadastro completo, múltiplos vínculos familiares (responsável legal e financeiro separados), ficha individual com abas e provisionamento em 1 clique do acesso ao Portal.
- **Matrículas, Modalidades e Turmas:** controle de capacidade, histórico contratual e vinculação direta de alunos às turmas.
- **Professores, Frequência e Quadro de Avisos:** controle de presença por aula e mural de comunicados enviados pelos professores diretamente para os responsáveis das suas turmas.
- **Perfis RBAC em 3 camadas (UI + Backend + RLS):** Administrador, Secretaria, Financeiro, Professor, Comunicação, Operador e Responsável.

### 2. Financeiro e Mensalidades
- **Geração automática idempotente de mensalidades** por competência com descontos, bolsas, multa, juros e cálculos inteiros em centavos no servidor.
- **Cobranças, Pagamentos Manuais e Online (PIX e Cartão):** arquitetura de adaptadores desacoplada (Asaas / Mercado Pago) com validação de webhooks e reconciliação.
- **Inadimplência, Recibos PDF e Cobrança Humanizada:** envio por e-mail (SMTP/Resend) e WhatsApp direto.

### 3. Bilheteria Digital Integrada + Fila Virtual
- **Inventário Único em Tempo Real (Online + Balcão Presencial):** proteção transacional no PostgreSQL (`SELECT FOR UPDATE`) contra venda duplicada, sincronização via Supabase Realtime + reconciliação adaptativa.
- **Motor de Reservas de 20 Minutos:** expiração controlada no servidor (sem depender do relógio local do usuário) e sem reiniciar o timer ao adicionar assentos.
- **Fila Virtual e Sala de Espera:** sorteio auditável na abertura das vendas, entrada FIFO após abertura, liberação progressiva por lotes e tokens assinados.
- **Plantas Oficiais e Espaços Culturais:**
  - **Teatro Bangu Shopping** — 532 lugares marcados (1º Piso Plateia + Camarotes e 2º Piso Balcão).
  - **Teatro Miguel Falabella (NorteShopping)** — 440 lugares marcados (Plateia `A`–`N` sem `K` com acessibilidade + Balcão `O`–`T`).
  - **Espaço Cultural Arlindo Cruz (Realengo)** — 120 lugares (*Entrada Livre — sem cadeira marcada*).
  - **Areninha Cultural Hermeto Pascoal (Bangu)** — 320 lugares (*Entrada Livre — sem cadeira marcada*).
- **Ingressos Digitais com QR Code Assinado (HMAC sem PII), PDF e Validador de Portaria** (`/admin/bilheteria/validar`).
- **Painel Operacional da Bilheteria** (`/admin/bilheteria/operacao`) para monitorar ocupação, fila, reservas e vendas.

### 4. Portal dos Responsáveis (`/portal`)
- Acesso exclusivo aos alunos vinculados (autorização por relacionamento + RLS).
- Consulta de turmas, horários, frequência, comunicados/avisos de professores, mensalidades, recibos, compra online de ingressos e carteira **Meus Ingressos**.

### 5. Website Institucional com CMS Visual (`/site` e `/admin/website`)
- Editor visual por blocos da página inicial com prévia responsiva (desktop/tablet/celular), rascunho, versionamento e publicação dinâmica sem novo deploy.
- Gerenciador completo de Blog (categorias, tags, SEO e agendamento), páginas institucionais, biblioteca de mídia (Supabase Storage), navegação e funil de **Leads / Aulas Experimentais**.

### 6. Comunicação Automatizada e WhatsApp Bidirecional
- **Régua de cobrança** (`D-5`, `D0`, `D+3`, `D+7`, `D+15`) com idempotência e preferências LGPD.
- **Integração WhatsApp via Evolution API v2 (ou Meta Cloud API):** disparo direto pelo servidor + **chat bidirecional ao vivo** nos Leads e na Ficha do Aluno (com histórico persistido no Supabase e webhook `POST /api/webhooks/whatsapp/evolution`).

---

## Stack Tecnológica

- **Framework:** Next.js 16 (App Router + Turbopack), React 19, TypeScript 5.8
- **UI:** Tailwind CSS v4, shadcn/ui, Radix UI, Lucide React, Recharts, Sonner
- **Validação & Formulários:** React Hook Form + Zod
- **Backend & Dados:** Supabase (PostgreSQL, Auth, Storage, Realtime, RLS)
- **Documentos & Mensageria:** `jspdf`, `qrcode`, `nodemailer` (SMTP), Resend, Evolution API v2
- **Qualidade:** Vitest (unitários + integração) e Playwright (E2E)

---

## Instalação e Configuração

### 1. Instalar dependências

```bash
npm install --legacy-peer-deps
```

> **Windows (certificados TLS corporativos):** caso o `npm` retorne `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, execute antes:
> ```powershell
> $env:NODE_OPTIONS="--use-system-ca"
> npm install --legacy-peer-deps
> ```

### 2. Configurar variáveis de ambiente

Copie `.env.example` para `.env.local` e preencha suas credenciais (nunca versione `.env.local`):

```bash
cp .env.example .env.local
```

### 3. Aplicar as migrations no Supabase

Execute as 21 migrations em ordem numérica (`0001` até `0021`) no **SQL Editor** do Supabase (ou via CLI `supabase db push`):

- `0001_initial_schema.sql` até `0005_security_hardening_v1.sql` — Núcleo da bilheteria, RLS e hardening.
- `0006_identity_rbac_v2.sql` até `0012_ticketing_v2_integration.sql` — RBAC V2, gestão escolar, financeiro, pagamentos online, comunicação, portal, website e integração.
- `0013_website_cms_enterprise.sql` — CMS visual, blocos, blog, mídia, navegação e versionamento.
- `0014_portal_guardian_enhancements.sql` até `0020_fix_virtual_queue_sha256.sql` — Portal do Responsável, bilheteria online, motor de reservas de 20 min, fila virtual, pagamentos, ingressos digitais e fix SHA-256.
- `0021_teacher_notices_rls.sql` — Políticas RLS do Quadro de Avisos para professores e responsáveis.

### 4. Executar localmente

```bash
npm run dev
```

- Website público: `http://localhost:3000/site`
- Login (Admin / Professor / Portal): `http://localhost:3000/login`

---

## Scripts de Qualidade e Build

```bash
# Checagem estática TypeScript
npm run typecheck

# Lint (ESLint)
npm run lint

# Testes unitários (Vitest)
npm test

# Build de produção Next.js
npm run build

# Testes E2E (com o servidor rodando em localhost:3000)
npm run test:e2e
```

---

## Documentação Técnica

Toda a documentação de arquitetura, banco de dados, regras de negócio, segurança/LGPD, integrações, CMS e testes de concorrência está organizada na pasta [`DOCUMENTACAO/`](./DOCUMENTACAO/).
