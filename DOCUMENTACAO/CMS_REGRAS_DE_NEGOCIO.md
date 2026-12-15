# Regras de Negócio — CMS e Autonomia do Website | BalletTicket

> **Última atualização:** 13/12/2026

---

## 1. Publicação Dinâmica e Rascunhos

1. **Separação Rascunho × Publicado:** Toda edição na Página Principal (`draft_config` vs `published_config`), Páginas Institucionais (`draft_content_json` vs `content_json`) e Blog (`draft_content` vs `content`) pode ser salva como rascunho sem alterar o que visitantes estão vendo no site público.
2. **Zero Deploy:** Publicar, agendar, despublicar ou restaurar conteúdo revalida imediatamente as rotas públicas (`/`, `/site`, `/site/noticias`, `/site/p/[slug]`, `/sitemap.xml`, `/robots.txt`), refletindo alterações em tempo real.
3. **Agendamento Automático (Blog):** Artigos com status `scheduled` e `scheduled_for <= NOW()` tornam-se automaticamente visíveis na página pública do Blog e no `sitemap.xml`, enquanto agendamentos futuros permanecem ocultos do público e dos buscadores.

---

## 2. Fluxo de Aprovação Configurável

1. A escola configura em `/admin/website/publicacao` o parâmetro `require_approval_to_publish` (`website_cms_settings`).
2. Quando ativo (ou quando o colaborador possui perfil **Editor** sem a permissão `website.publish`), alterações enviadas para publicação entram na fila com status `pending_approval`.
3. Apenas usuários com permissão `website.approve` (ou **Administrador**) podem:
   - **Aprovar e Publicar:** promove o rascunho para o estado publicado, registra `approved_by` / `approved_at`, gera versão de auditoria e revalida o cache público.
   - **Devolver para Rascunho:** retorna o item para `draft` com registro no log editorial.

---

## 3. Editor Visual da Página Principal

1. O colaborador trabalha apenas sobre **12 blocos predefinidos** (`hero`, `comparison`, `modalities`, `about_split`, `courses`, `teachers`, `testimonials`, `events`, `gallery`, `schedule`, `contact`, `cta_final`).
2. Operações suportadas: adicionar bloco, editar textos/imagens/botões, ocultar/exibir sem excluir, duplicar, reordenar (arrastar e soltar ou setas) e excluir blocos extras.
3. Links informados em botões passam por validação estrita (`isSafeCmsHref`): apenas caminhos relativos (`/site/...`), âncoras (`#...`) ou `http(s)://` são aceitos; protocolos perigosos (`javascript:`, `data:`) são neutralizados.
4. Pré-visualização integrada em **Desktop (100%)**, **Tablet (768px)** e **Celular (390px)** antes da publicação.

---

## 4. Blog e Conteúdo Rico Seguro

1. Cinco status oficiais: **Rascunho** (`draft`), **Aguardando aprovação** (`pending_approval`), **Agendado** (`scheduled`), **Publicado** (`published`) e **Arquivado** (`archived`).
2. Recursos editoriais: título, subtítulo, slug amigável gerado automaticamente, imagem de capa com texto alternativo (`alt`), categorias, tags múltiplas, autor, data de publicação/agendamento, salvamento automático (autosave), prévia em tempo real e campos SEO individuais.
3. Incorporação de vídeos permitida exclusivamente para domínios confiáveis (**YouTube** via `youtube-nocookie.com` e **Vimeo**). HTML bruto não é interpretado.

---

## 5. Páginas Institucionais e Vitrine de Cursos

1. Suporte a **6 modelos prontos**: Quem Somos/Nossa História, Estrutura da Escola, Perguntas Frequentes (FAQ), Eventos & Festivais, Contato e Página Institucional Livre.
2. Slugs canônicos reservados (`home`, `sobre`, `modalidades`, `professores`, `espetaculos`, `contato`) são protegidos contra exclusão acidental e mapeados automaticamente para suas rotas públicas oficiais; novas páginas criadas pelo colaborador são publicadas em `/site/p/[slug]`.
3. A **Vitrine de Cursos (`/admin/website/cursos`)** sincroniza com as modalidades reais cadastradas na Gestão Escolar (`modalities`), permitindo customizar títulos comerciais, descrições, faixa etária, imagens, visibilidade e chamadas para ação sem alterar os dados acadêmicos das turmas.

---

## 6. Biblioteca de Mídia e Proteção contra Exclusão

1. Formatos aceitos: **JPG, JPEG, PNG, WebP e SVG sanitizado**; tamanho máximo **5 MB** por arquivo.
2. Arquivos SVG passam obrigatoriamente por `sanitizeSvgContent`, removendo `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`, atributos `on*` e URIs `javascript:`.
3. **Proteção de integridade referencial:** antes de excluir uma imagem da Biblioteca, o sistema varre blocos da Home (rascunho e publicado), Páginas Institucionais, Artigos do Blog e SEO Open Graph (`findMediaUrlReferences`). Imagens em uso **não podem ser excluídas**, exibindo exatamente onde estão aplicadas.
4. **Substituição segura:** é possível substituir o arquivo de uma imagem existente mantendo seu registro e metadados na biblioteca.

---

## 7. Histórico Imutável e Restauração de Versões

1. Toda criação, edição de rascunho, envio para aprovação, aprovação, publicação, despublicação ou restauração grava uma entrada imutável em `website_content_versions` (com `previous_data`, `new_data`, `version_number` sequencial e `actor_id`).
2. **Restaurar uma versão anterior nunca apaga o histórico:** a restauração aplica o snapshot escolhido e cria uma **nova versão** com `change_type = 'restored'` e registro correspondente em `website_publication_logs`.

---

## 8. SEO, Sitemap e Robots

1. Cada página e artigo permite configurar Título SEO, Meta Description, URL amigável (`slug`), Imagem Open Graph, Texto Alternativo e flag `allow_indexing`.
2. `/sitemap.xml` inclui apenas rotas públicas, páginas publicadas com `allow_indexing = true`, artigos publicados e artigos agendados cujo horário já foi atingido. Se a escola desativar a indexação global (`robots_allow_indexing = false`), o sitemap retorna vazio e `/robots.txt` aplica `Disallow: /`.
3. `/robots.txt` sempre bloqueia indexação de `/admin/`, `/portal/`, `/api/`, `/login`, `/esqueci-senha`, `/redefinir-senha` e `/comprovantes/`.
