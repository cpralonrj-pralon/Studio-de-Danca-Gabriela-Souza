# Regras de Negócio — BalletTicket V2.0

## 1. Gestão Escolar
- **Alunos e Responsáveis:** um responsável pode estar vinculado a múltiplos alunos (ex.: irmãos) e um aluno pode possuir múltiplos responsáveis, distinguindo **Responsável Legal** de **Responsável Financeiro**.
- **Capacidade das Turmas:** validada no banco via lock pessimista (`FOR UPDATE` em `classes`) na inserção/ativação em `class_students`. Ao atingir `capacity`, a turma alterna automaticamente para `full`; ao liberar vaga, retorna para `active`.
- **Matrículas e Histórico Contratual:** alterações de valores futuros (`updateEnrollmentFinancialAction`) **nunca modificam cobranças antigas** já emitidas e sempre gravam snapshot anterior/novo em `enrollment_history`.
- **Frequência:** suporta *Presente*, *Ausente*, *Falta justificada* e *Aula cancelada*. Professores acessam somente suas próprias turmas via RLS. **Faltas nunca alteram cobranças automaticamente.**

## 2. Financeiro Escolar (Separado da Bilheteria)
- **Isolamento contábil:** receitas de mensalidades, taxas de matrícula, eventos escolares e figurinos residem em `charges` / `billing_payments` / `payment_allocations` / `billing_refunds` / `billing_receipts`, totalmente separadas de `sales` / `public.payments` da Bilheteria.
- **Precisão monetária:** todos os valores são armazenados e calculados no servidor em **centavos inteiros** (ou `NUMERIC(5,2)` para percentuais). Nunca se usa ponto flutuante.
- **Geração automática idempotente:** o índice parcial único `uq_charges_idempotent_monthly (enrollment_id, charge_type_id, competence_month)` garante que uma matrícula nunca gere duas mensalidades na mesma competência, salvo cobranças parceladas com `installment_label` explícito.
- **Ordem de aplicação de descontos na mensalidade:** Bolsa (`%`) → Desconto da matrícula (`%`) → Desconto para irmãos (`%`, a partir do 2º aluno ativo sob o mesmo responsável financeiro) → Desconto fixo (`R$`), com piso mínimo de `R$ 0,00`. Bolsas integrais (100%) geram cobrança `R$ 0,00` já marcada como quitada.
- **Multa e Juros:** calculados no servidor sobre o principal em aberto após `grace_days` (padrão configurável: multa 2% + juros 1% a.m. pro-rata diário).
- **Pagamentos parciais e quitação múltipla:** `register_manual_billing_payment` trava as cobranças em ordem determinística (`ORDER BY id FOR UPDATE`), impede pagamento acima do saldo em aberto (`OVERPAYMENT`) e permite quitar 1 cobrança parcial/total ou N cobranças em uma única transação, emitindo recibo imutável (`REC-...`).
- **Estornos:** `refund_billing_payment` nunca exclui o pagamento nem o recibo original; reverte os saldos das cobranças alocadas e emite um **Comprovante de Estorno (`EST-...`)** vinculado via `original_receipt_id`.
- **Regras de contagem de pessoas (cada aluno contado no máximo 1 vez):**
  - *Aluno Ativo:* possui matrícula ativa na data consultada.
  - *Aluno Inadimplente:* possui ao menos 1 cobrança vencida com saldo em aberto.
  - *Aluno Pendente:* não inadimplente, possui ao menos 1 cobrança emitida não vencida com saldo em aberto.
  - *Aluno Pagante:* possui cobranças exigíveis totalmente quitadas e nenhuma em aberto/atraso.
  - A quantidade de cobranças é sempre apresentada separadamente da quantidade de alunos.

## 3. Bilheteria Digital (Preservada)
- Lock pessimista ordenado (`FOR UPDATE OF es`) + índice único parcial `uq_sale_items_active_event_seat` contra venda duplicada.
- Cancelamentos liberam assentos atomicamente, registram motivo/estorno e nunca apagam histórico.
- Fuso horário oficial `America/Sao_Paulo` em relatórios, gráficos e comprovantes.
