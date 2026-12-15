# Segurança e LGPD — BalletTicket V2.0 (Final)

> **Última atualização:** 12/12/2026

## 1. Defesa em Profundidade (3 Camadas)

Todas as permissões são aplicadas simultaneamente em:
1. **Interface (`AppShell`, `PortalShell` e componentes):** visibilidade contextual por perfil.
2. **Backend (`requirePermission`, `middleware.ts`, Server Actions e Route Handlers):** validação obrigatória de autenticação, perfil e entrada Zod antes de qualquer operação.
3. **Banco de Dados (PostgreSQL RLS + RPCs `SECURITY DEFINER`):** isolamento definitivo por `school_id`, `role`, `auth.uid()`, `is_teacher_of_student`, `is_teacher_of_class` e `is_guardian_of_student`.

### Perfis Oficiais V2.0 (`public.user_role`)

| Perfil | Escopo Autorizado |
| :--- | :--- |
| `admin` | Acesso completo à escola, finanças, equipe, website, configurações e auditoria. |
| `secretary` | Alunos, responsáveis, matrículas, turmas, frequência, atendimento/conversão de leads e bilheteria. |
| `operator` | Compatibilidade V1 para operação de bilheteria presencial e vendas. |
| `finance` | Financeiro escolar, pagamentos online, inadimplência, recibos, comunicação financeira, financeiro da bilheteria e relatórios. |
| `teacher` | Somente turmas vinculadas (`is_teacher_of_class`), alunos dessas turmas (`is_teacher_of_student`) e frequência. |
| `communication` | Website institucional (CMS), notícias, galerias, comunicados e leads. |
| `guardian` | Acesso exclusivo ao `/portal/*` e somente aos dados de seus alunos vinculados (nunca acessa `/admin/*` nem alunos sem vínculo). |

---

## 2. Controles de Segurança Implementados (Fases 1 a 8)

### 2.1. Banco de Dados e RPCs
- `REVOKE ALL FROM PUBLIC, anon` em todas as RPCs `SECURITY DEFINER` das migrations `0005`–`0012`.
- `confirm_online_payment_transaction`, `mark_online_payment_refunded` e `reconcile_online_payment_status` possuem execução restrita **exclusivamente a `service_role`** — nenhum cliente ou JWT `authenticated` pode confirmar ou manipular pagamentos online.
- `audit_logs` exige `actor_id = auth.uid()` para inserções autenticadas e grava trilha completa de operações críticas (matrículas, alterações contratuais, pagamentos, estornos, vendas, cancelamentos, conversão de leads, atualizações de perfil e permissões).
- Atualização de perfil no Portal passa pela RPC `update_guardian_self_profile`, restringindo alterações apenas a `phone`, `whatsapp`, `email` e `address` (bloqueando modificação de `cpf`, `school_id` ou vínculos).

### 2.2. Aplicação, Webhooks e Segredos
- **Zero segredos no cliente ou no banco:** `SUPABASE_SERVICE_ROLE_KEY`, chaves de provedores de pagamento, segredos de webhook, credenciais SMTP/Resend e token WhatsApp residem exclusivamente em variáveis de ambiente do servidor (`src/lib/supabase/admin.ts` protegido por `import "server-only"`).
- **Webhooks assinados e idempotentes:** validação criptográfica em tempo constante (`timingSafeEqual` + HMAC-SHA256 / janela anti-replay Stripe), rejeição com HTTP `401` para assinaturas inválidas, mascaramento de headers sensíveis (`[REDACTED]`) e deduplicação via `UNIQUE (provider, event_id)`.
- **Sem simulação em produção:** quando credenciais de pagamento ou WhatsApp não estão configuradas, o servidor retorna erro claro listando as variáveis ausentes sem simular confirmação ou envio.
- **PCI-DSS:** o servidor nunca coleta ou armazena número de cartão (PAN) nem CVV; transações de cartão usam checkout hospedado pelo provedor.
- **Proteções Web:** anti-Open Redirect (`safe-redirect.ts`), fluxo PKCE (`/auth/callback`), neutralização contra CSV Formula Injection (`csv.ts`) e Rate Limiting (`rate-limit.ts` com suporte a Upstash Redis) em login, recuperação de senha, exportações CSV, captação pública de leads e webhooks.

---

## 3. Conformidade LGPD e Proteção de Menores
- **Consentimentos versionados (`consent_records`):** registro por finalidade (`privacy_policy`, `minor_data_processing`, `image_use`, `whatsapp_notifications`, `email_notifications`).
- **Preferências de comunicação (`communication_preferences`):** o próprio responsável pode optar por receber ou pausar notificações por E-mail/WhatsApp diretamente em `/portal`.
- **Arquivos privados de menores:** bucket `student-documents` e `billing-receipts` são privados (`public = FALSE`), acessados apenas via URL assinada de curta duração (60 segundos) após validação RLS do vínculo.
- **Privacidade de Leads:** tabelas `leads` e `lead_history` nunca têm permissão de leitura pública; apenas formulários públicos submetem via Server Action validada e com rate limit.
- **Política de Retenção e Backup (Recomendação de Produção):**
  - Habilitar **Point-in-Time Recovery (PITR)** / backups diários automáticos no Supabase.
  - Manter recibos financeiros (`billing_receipts`), pagamentos (`billing_payments`, `payments`) e auditoria (`audit_logs`) por no mínimo **5 anos** (obrigação fiscal/contábil), utilizando estorno vinculado (`EST-...`) em vez de exclusão física.
  - Configurar o e-mail do encarregado de dados (`lgpd_dpo_email`) em `/admin/configuracoes`.
