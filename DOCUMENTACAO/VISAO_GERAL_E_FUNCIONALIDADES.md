# BalletTicket V2.0 — Resumo do Projeto e Documento de Funcionalidades

---

## 1. Resumo do Projeto

O **BalletTicket V2.0** é uma **plataforma web completa (*full-stack*) de gestão integrada para escolas de dança**, que reúne em um único sistema:

1. **Gestão Escolar** (alunos, responsáveis, matrículas, modalidades, turmas, professores, documentos e frequência);
2. **Financeiro Escolar e Mensalidades** (geração automática de mensalidades, descontos/bolsas, pagamentos, estornos, inadimplência e recibos em PDF);
3. **Bilheteria Digital para Espetáculos** (planta configurável de teatros, mapa interativo de assentos marcados, PDV presencial, ingressos físicos, cortesias, comprovantes com QR Code/PDF/e-mail e financeiro próprio);
4. **Portal dos Responsáveis e Website Institucional** (fundação do portal ativa e expansão/website previstos nas próximas fases do roadmap).

Nascido originalmente como um sistema especializado de bilheteria digital para escolas de balé — já equipado com a planta oficial de **532 assentos do Teatro Bangu Shopping (Rio de Janeiro — RJ)** e flexível para qualquer teatro —, o projeto evoluiu para a **versão 2.0**, preservando integralmente toda a operação de bilheteria enquanto incorpora a administração diária e financeira da escola.

A primeira implantação atende **uma escola de dança**, porém toda a modelagem de banco de dados utiliza isolamento por `school_id`, preparando a plataforma para futura evolução como **SaaS multi-escola** sem refatoração estrutural.

### Principais problemas que o sistema resolve
- **Fim do controle fragmentado em planilhas e papel:** centraliza cadastros escolares, matrículas, mensalidades, presença em aula e vendas de ingressos em um único banco PostgreSQL com auditoria.
- **Previsibilidade financeira e redução de inadimplência:** automatiza a geração mensal de cobranças com idempotência (sem duplicidade), aplica bolsas/descontos/juros no servidor em centavos inteiros e distingue com precisão a quantidade de **alunos** da quantidade de **cobranças**.
- **Separação contábil transparente:** mantém as receitas escolares (mensalidades, matrículas, figurinos e eventos) completamente separadas das receitas de bilheteria de espetáculos.
- **Zero venda duplicada na bilheteria:** bloqueio transacional no banco de dados impede que dois caixas vendam a mesma poltrona simultaneamente.
- **Segurança e conformidade com LGPD:** controle de acesso em três camadas (interface, servidor e Row Level Security no PostgreSQL), proteção de dados de menores e armazenamento privado de documentos.

---

## 2. Perfis de Acesso, Segurança e Governança

O sistema possui autenticação individual e **6 perfis operacionais V2** (além do perfil legado `Operador` de bilheteria mantido por compatibilidade), aplicados na interface, nas Server Actions/rotas e no banco de dados via **RLS (Row Level Security)**:

| Módulo / Permissão | Admin | Secretaria | Financeiro | Professor | Comunicação | Responsável | Operador *(legado)* |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Dashboard Central | Sim | Sim | Sim | Sim | Sim | Portal | Sim |
| Alunos, Responsáveis, Matrículas e Turmas | Completo | Completo | Leitura | Somente turmas vinculadas | Não | Somente filhos vinculados (Portal) | Não |
| Professores | Completo | Leitura/Gestão | Não | Próprio escopo | Não | Não | Não |
| Frequência (Chamada e Relatórios) | Completo | Completo | Não | Somente turmas vinculadas | Não | Não | Não |
| Financeiro Escolar, Cobranças, Pagamentos e Recibos | Completo | Leitura controlada | Completo | Não | Não | Próprias cobranças/recibos (Portal) | Não |
| Bilheteria (PDV, Espetáculos, Vendas, Comprovantes) | Completo | Operação | Leitura | Não | Não | Não | Operação |
| Financeiro da Bilheteria e Relatórios CSV | Completo | Não | Completo | Não | Não | Não | Não |
| Configurações da Escola, Equipe e Auditoria | Completo | Não | Não | Não | Website *(Fase 6)* | Não | Não |

### Camadas de Segurança Implementadas
- **Autenticação segura:** login por e-mail/senha, recuperação e redefinição de senha via callback PKCE/OTP, proteção anti-Open Redirect e rate limiting nas rotas sensíveis.
- **Blindagem de banco de dados:** funções transacionais (`SECURITY DEFINER`) protegidas contra chamadas públicas/anônimas e validação de contexto de servidor.
- **LGPD e dados de menores:** documentos dos alunos e recibos financeiros armazenados em buckets privados com acesso exclusivo por URL assinada temporária (60 segundos), além de tabela de registro de consentimentos (`consent_records`).
- **Trilha de auditoria (`audit_logs`):** registro automático de operações críticas (matrículas, alterações contratuais, pagamentos, estornos, vendas, cancelamentos, bloqueios de assento, envio de e-mails e alterações de permissões).
- **Proteção contra CSV Formula Injection** nas exportações para Excel.

---

## 3. Funcionalidades Implementadas por Módulo

> Todos os itens listados nesta seção estão **implementados, integrados ao banco PostgreSQL e validados** (Fases 1, 2 e 3 + Bilheteria V1).

### 3.1. Acesso, Navegação e Dashboard Central
- **Autenticação (`/login`, `/esqueci-senha`, `/redefinir-senha`, `/auth/callback`):** controle de sessão com redirecionamento automático conforme perfil (painel `/admin/*` para equipe e `/portal` para responsáveis).
- **Menu lateral recolhível por módulos (`AppShell`):** organizado em *Visão Geral*, *Gestão Escolar*, *Financeiro Escolar*, *Bilheteria* e *Administração*, com identidade visual personalizável via configurações da escola.
- **Pesquisa Global (`Ctrl+K`):** busca unificada em tempo real no PostgreSQL (respeitando RLS) por alunos, responsáveis, espetáculos, pedidos de bilheteria e clientes.
- **Dashboard Central (`/admin/dashboard`):** painel executivo consolidado com filtro por período (`7d`, `30d`, `90d`, `Todos`) e por espetáculo, reunindo indicadores reais de:
  - **Gestão Escolar:** alunos ativos, novas matrículas, ocupação média das turmas e frequência;
  - **Financeiro Escolar:** recebido no período, a receber, vencido, alunos pagantes, alunos inadimplentes e taxa de inadimplência;
  - **Bilheteria:** espetáculos ativos, ingressos vendidos/disponíveis, faturamento, cortesias e gráficos analíticos (evolução diária, vendas por piso e formas de pagamento).

---

### 3.2. Módulo de Gestão Escolar
- **Cadastro e Listagem de Alunos (`/admin/alunos`):**
  - Cadastro completo (nome, data de nascimento, CPF opcional, endereço, telefone, e-mail, data de ingresso, observações e status: *Pré-cadastrado*, *Ativo*, *Inativo*, *Trancado*, *Cancelado*).
  - Pesquisa por nome ou CPF, filtros por situação, modalidade e turma, ordenação, paginação e **exportação CSV** (`/api/school/students/export`).
- **Ficha Individual do Aluno em 8 Abas (`/admin/alunos/[id]`):**
  1. **Dados Pessoais** (visualização e edição);
  2. **Responsáveis** (vínculo de múltiplos responsáveis com papéis distintos de *Responsável Legal* e *Responsável Financeiro*);
  3. **Matrículas** (contratos ativos, encerrados e histórico);
  4. **Turmas** (enturmações ativas e grade de horários);
  5. **Frequência** (histórico de presenças, faltas e justificativas);
  6. **Financeiro** (resumo de cobranças, saldos, status e acesso rápido aos recibos);
  7. **Documentos** (upload e download privado de PDFs/imagens via bucket LGPD com URL assinada de 60s);
  8. **Histórico** (linha do tempo de alterações contratuais e auditoria).
- **Gestão de Responsáveis (`/admin/responsaveis`):**
  - Cadastro completo (nome, CPF, telefone, WhatsApp, e-mail, endereço e parentesco) com suporte a múltiplos alunos vinculados a um mesmo responsável (ex.: irmãos).
- **Modalidades e Turmas (`/admin/turmas`):**
  - Cadastro de modalidades (com carga rápida das 8 modalidades padrão: *Ballet Baby*, *Ballet Infantil*, *Ballet Juvenil*, *Ballet Adulto*, *Jazz*, *Dança Contemporânea*, *Sapateado* e *Hip Hop*).
  - Turmas com modalidade, professor, faixa etária, sala, grade semanal de dias/horários, status e **controle automático e transacional de capacidade** (trava no banco impede exceder vagas e alterna automaticamente entre *Ativa* e *Lotada*).
- **Professores (`/admin/professores`):**
  - Cadastro de professores, especialidades, turmas atribuídas e vínculo opcional com conta de login de perfil `Professor` (acesso estrito apenas às próprias turmas e alunos).
- **Matrículas (`/admin/matriculas`):**
  - Fluxo transacional completo: **nova matrícula** (com numeração sequencial, modalidade, turma, responsável financeiro, taxa de matrícula, mensalidade, descontos, bolsa e dia de vencimento), **renovação**, **transferência de turma** (validando vaga), **atualização de valores futuros** (sem alterar cobranças antigas), **suspensão**, **trancamento**, **cancelamento** e **histórico contratual completo**.
- **Controle de Frequência (`/admin/frequencia`):**
  - Chamada diária em lote por turma (*Presente*, *Ausente*, *Falta justificada* ou *Aula cancelada*) com observações e relatórios filtráveis por aluno, turma, professor e período — sem alterar cobranças automaticamente por falta.

---

### 3.3. Módulo Financeiro Escolar e Mensalidades
- **Dashboard Financeiro Escolar (`/admin/financeiro`):**
  - Indicadores reais de cobranças geradas, valores a receber, recebidos, pendentes e vencidos.
  - **Contagem confiável de pessoas únicas** (*Alunos Ativos*, *Pagantes*, *Inadimplentes* e *Pendentes*), separada da contagem de títulos/cobranças, com **detalhamento clicável (drill-down)** da lista de alunos em cada indicador.
  - Gráficos interativos (Recharts): *Previsto vs. Recebido*, *Evolução da Inadimplência*, *Receita por Modalidade*, *Receita por Tipo de Cobrança* e *Pagamentos por Forma*.
- **Gestão de Cobranças e Geração Automática (`/admin/cobrancas`):**
  - Suporte aos 4 tipos iniciais (**Matrícula**, **Mensalidade**, **Eventos** e **Figurinos**), extensível para novos tipos.
  - **Geração mensal em lote com idempotência:** busca matrículas ativas, aplica descontos (fixo, percentual, desconto para irmãos), bolsas (parcial ou integral), calcula vencimento e impede duplicidade da mesma matrícula/competência via índice único no banco, registrando log completo do lote (`billing_generation_runs`).
  - **Cobranças avulsas** (matrícula, figurinos, eventos) e **atualização automática de atrasos** com cálculo de multa e juros pro-rata no servidor (sempre em centavos inteiros).
  - **Configuração de regras financeiras** (`billing_settings`): multa, juros diários/mensais, desconto por pontualidade e desconto para irmãos.
  - **Recebimento manual flexível:** permite quitar uma cobrança integralmente, registrar **pagamento parcial**, **pagamento antecipado** ou **selecionar várias cobranças para quitação em um único pagamento**, informando forma de pagamento (PIX, Dinheiro, Cartão de Crédito/Débito, Transferência, Outro), data e observações.
- **Pagamentos e Estornos (`/admin/pagamentos`):**
  - Extrato detalhado de pagamentos recebidos, alocações por cobrança e operador responsável.
  - **Estorno auditado:** reverte saldos das cobranças afetadas, **preserva intacto o recibo original** e gera automaticamente um **documento de estorno vinculado** (`EST-...`).
- **Painel de Inadimplência (`/admin/inadimplencia`):**
  - Visão focada nos alunos inadimplentes únicos e seus respectivos títulos vencidos, com dias de atraso, saldo atualizado e atalho direto para regularização.
- **Recibos PDF e Envio por E-mail (`/admin/recibos` e `/admin/recibos/[id]`):**
  - Emissão automática e numerada (`REC-...` e `EST-...`) a cada recebimento ou estorno confirmado, contendo logotipo/dados da escola, CNPJ/CPF, aluno, responsável pagador, descrição, competência, valor, data e forma de pagamento.
  - **Download em PDF**, **impressão otimizada** e **envio/reenvio por e-mail** com registro do histórico de entregas.

---

### 3.4. Módulo de Bilheteria Digital (Preservado e Integrado)
- **Gestão de Espetáculos (`/admin/espetaculos`):**
  - Cadastro/edição de espetáculos com 6 status operacionais (*Rascunho*, *Em preparação*, *Venda aberta*, *Venda encerrada*, *Evento realizado*, *Cancelado*), inventário individual de assentos (`event_seats`), preços por setor e resumo de ocupação.
- **Configuração da Planta do Teatro (`/admin/mapa-assentos/configurar`):**
  - Modelagem hierárquica completa: *Teatros → Pisos → Setores → Fileiras → Assentos*.
  - **Preset oficial do Teatro Bangu Shopping (532 assentos):** 1º Piso (380 assentos: Plateia A–R com corredores, PCD/acompanhantes + Camarotes Esquerdo e Direito) e 2º Piso (152 assentos: Balcão A–G com visão parcial e cabines de som/luz).
  - Suporte a qualquer outro teatro com gerador de assentos em lote e marcações de acessibilidade (*PCD*, *Acompanhante*, *Obeso*, *Visão parcial*).
- **Mapa Interativo de Assentos (`/admin/mapa-assentos`):**
  - Navegação por pisos, controles de zoom, legenda clara de status/acessibilidade, inspetor lateral de poltrona e bloqueio/desbloqueio administrativo com justificativa.
- **PDV / Bilheteria Presencial (`/admin/bilheteria`):**
  - Seleção múltipla de assentos (inclusive combinando pisos no mesmo pedido) em 3 modos:
    1. **Venda Presencial** (PIX, Dinheiro, Débito, Crédito, Outro);
    2. **Ingresso Físico / Venda Histórica** (permite data retroativa para migrar vendas em papel);
    3. **Cortesia** (total R\$ 0,00 com valor nominal de referência e justificativa).
  - Proteção transacional contra concorrência no PostgreSQL (evita venda duplicada do mesmo assento).
- **Comprovante Digital, PDF, QR Code e E-mail (`/comprovantes/[saleId]`):**
  - Número sequencial (`BT-AAAA-NNNNN`), detalhamento de assentos, impressão otimizada, download em PDF, **QR Code individual por ingresso** (`ticket_code`) e envio automático/manual por e-mail (SMTP ou Resend).
- **Vendas e Cancelamentos (`/admin/vendas` e `/admin/vendas/[id]`):**
  - Busca e filtros combinados; cancelamento auditado (exclusivo para administradores) com justificativa obrigatória, registro de estorno e liberação automática dos assentos.
- **Clientes / Compradores (`/admin/clientes` e `/admin/clientes/[id]`):**
  - Cadastro automático ou manual de compradores (sem exigir que sejam alunos da escola) com histórico completo de pedidos.
- **Financeiro da Bilheteria (`/admin/bilheteria/financeiro`) e Relatórios (`/admin/relatorios`):**
  - Fechamento exclusivo da bilheteria (Faturamento Bruto, Total Recebido, Cancelados/Estornados, Cortesias, desempenho por piso/pagamento/espetáculo) e exportação CSV (`/api/reports/export`) compatível com Excel.

---

### 3.5. Portal dos Responsáveis e Configurações
- **Portal dos Responsáveis (`/portal`):** ambiente autenticado e isolado do painel administrativo já operacional em sua fundação, exibindo apenas dados dos alunos vinculados via RLS (expansão completa prevista na Fase 5).
- **Configurações, Equipe e Auditoria (`/admin/configuracoes`):**
  - Identidade visual e institucional da escola (nome do sistema, escola, CNPJ/CPF, contatos, cores do tema e rodapé dos comprovantes).
  - Gestão completa de usuários/perfis (criação, alteração de perfil e ativação/desativação com proteção contra auto-desativação) e consulta à trilha de auditoria.

---

## 4. Roadmap de Evolução (Próximas Fases da V2.0)

Para total transparência entre o que já está pronto e o que está planejado nas próximas etapas do projeto:

| Fase | Escopo Entregue | Status |
| :---: | :--- | :---: |
| **Fase 4** | **Pagamentos Online (`/admin/pagamentos-online`):** camada independente de provedor (Asaas, Pagar.me, Mercado Pago, Stripe) para PIX (QR Code + Copia e Cola), Cartão, webhooks assinados/idempotentes (`/api/webhooks/payments/[provider]`) e reconciliação ativa. | **Concluída** |
| **Fase 5** | **Comunicação Automatizada (`/admin/comunicacao`) & Portal Completo (`/portal/*`):** régua automática (D-5, D0, D+3, D+7, D+15 e pós-pagamento) via E-mail e **API oficial WhatsApp Business**, interrupção automática na quitação, e todas as 7 rotas do Portal dos Responsáveis (`/portal`, `/portal/alunos`, `/portal/financeiro`, `/portal/cobrancas`, `/portal/recibos`, `/portal/documentos`, `/portal/comunicados`). | **Concluída** |
| **Fase 6** | **Website Institucional (`/` e `/site/*`), CMS (`/admin/website`) e Leads:** 11 páginas públicas (Início, Sobre, Modalidades, Turmas, Professores, Galeria, Espetáculos, Notícias, Contato, Aula Experimental e Pré-matrícula), CMS completo com SEO e funil de leads com conversão sem duplicidade para aluno. | **Concluída** |
| **Fase 7** | **Integração e Homologação da Bilheteria:** vínculo opcional de alunos/responsáveis no PDV e pedidos sem obrigar vínculo para compradores externos, visualização de ingressos no Portal com RLS e separação contábil preservada. | **Concluída** |
| **Fase 8** | **Testes, Documentação Final e Implantação:** suíte Vitest (cenários reais da Seção 17 + integração PostgreSQL), Playwright E2E, documentação completa em `DOCUMENTACAO/` e checklist de Go-Live. | **Concluída** |

---

## 5. Fluxos Operacionais Resumidos

### Operação Escolar e Financeira
1. **Estruturar a escola:** cadastrar modalidades, professores e turmas com capacidade e horários (`/admin/turmas`, `/admin/professores`).
2. **Cadastrar e matricular:** registrar aluno e responsáveis (`/admin/alunos`, `/admin/responsaveis`) e efetivar a matrícula com valores, descontos/bolsas e vencimento (`/admin/matriculas`).
3. **Acompanhar rotina:** lançar frequência diária por turma (`/admin/frequencia`) e arquivar documentos privados na ficha do aluno.
4. **Faturar e receber:** gerar mensalidades em lote (`/admin/cobrancas`), registrar pagamentos manuais (parciais ou múltiplos), emitir/enviar recibos PDF (`/admin/recibos`) e monitorar inadimplência (`/admin/inadimplencia`, `/admin/financeiro`).

### Operação de Espetáculos e Bilheteria
1. **Configurar teatro e evento:** importar/ajustar a planta do teatro (`/admin/mapa-assentos/configurar`) e criar o espetáculo com preços por setor (`/admin/espetaculos`).
2. **Operar vendas:** registrar eventuais ingressos físicos históricos, abrir o status para *Venda aberta* e vender pelo PDV (`/admin/bilheteria`) emitindo comprovantes com PDF, QR Code e e-mail.
3. **Fechar caixa:** acompanhar ocupação no Dashboard, conferir fechamento no Financeiro da Bilheteria (`/admin/bilheteria/financeiro`) e exportar relatórios CSV (`/admin/relatorios`).

---

## 6. Stack Tecnológica e Arquitetura

| Camada | Tecnologias Utilizadas |
| :--- | :--- |
| **Frontend & UI** | Next.js 16 (App Router / Turbopack), React 19, TypeScript, Tailwind CSS, shadcn/ui (Radix UI), Lucide React, Recharts |
| **Formulários e Validação** | React Hook Form + Zod (validação no cliente e no servidor) |
| **Backend & Banco de Dados** | Next.js Server Actions e Route Handlers + PostgreSQL (Supabase) + Supabase Auth + Supabase Storage (buckets privados) + RLS |
| **Documentos e Notificações** | `jsPDF`, `qrcode`, `@media print`, Nodemailer (SMTP) e suporte a Resend API |
| **Qualidade e Testes** | ESLint 9 (Next 16 flat config), TypeScript strict (`tsc --noEmit`), Vitest (40 testes unitários ativos + teste de concorrência PostgreSQL) |

---

## 7. Documentação Técnica Complementar
- [AUDITORIA_INICIAL.md](file:///c:/Users/Claudio%20Pralon/Desktop/Projetos%20App/Bilheteria/DOCUMENTACAO/AUDITORIA_INICIAL.md) — Diagnóstico completo da base V1 e plano de evolução para V2.0.
- [ARQUITETURA.md](file:///c:/Users/Claudio%20Pralon/Desktop/Projetos%20App/Bilheteria/DOCUMENTACAO/ARQUITETURA.md) — Organização de diretórios, rotas e decisões arquiteturais.
- [REGRAS_DE_NEGOCIO.md](file:///c:/Users/Claudio%20Pralon/Desktop/Projetos%20App/Bilheteria/DOCUMENTACAO/REGRAS_DE_NEGOCIO.md) — Fórmulas financeiras, idempotência e critérios de contagem de alunos.
- [SEGURANCA.md](file:///c:/Users/Claudio%20Pralon/Desktop/Projetos%20App/Bilheteria/DOCUMENTACAO/SEGURANCA.md) — RBAC, RLS, hardening de RPCs e controles LGPD.
- [STATUS_DO_PROJETO.md](file:///c:/Users/Claudio%20Pralon/Desktop/Projetos%20App/Bilheteria/DOCUMENTACAO/STATUS_DO_PROJETO.md) — Acompanhamento atualizado de entregas e migrations.
