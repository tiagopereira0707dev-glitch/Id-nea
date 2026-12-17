# Idônea Workspace

Plataforma de gestão de projetos (estilo Asana) com controle de horas nativo (estilo Clockify) para a Idônea Comunicação.

Projeto no Lovable: https://lovable.dev/projects/da016d38-0dcb-4737-bb4c-9f2e7540686d — commits em `main` sincronizam com o editor.

## Produção (VPS)

- Publicar, desfazer e versões: [docs/publicacao.md](docs/publicacao.md) (comando `idonea` na VPS; scripts em `deploy/`).
- Backups e restauração: [docs/backup.md](docs/backup.md).
- ChatGPT: [docs/chatgpt.md](docs/chatgpt.md).
- Manual do usuário (com prints): [docs/manual/Manual-Idonea-Workspace.pdf](docs/manual/Manual-Idonea-Workspace.pdf), gerado de `docs/manual/manual.html`.

## Stack

TanStack Start + React 19 + TypeScript + Tailwind v4 (template Lovable), `zustand` para estado, `date-fns`, `lucide-react`.
Exportação de relatórios com `xlsx`, `jspdf` e `jspdf-autotable` (carregados sob demanda).

```sh
bun install      # ou npm i
bun run dev
bun run build
bun run lint
bun run test
```

## Estrutura

```
src/
  routes/       rotas (file-based) — cada arquivo só monta a tela correspondente
  features/     telas: Dashboard, MyTasks, Projects, ProjectPage (+ project/List|Board|Calendar), Timesheet, Reports, Settings
  components/   shell (Layout), drawer da tarefa, cronômetro, gráficos e componentes comuns
  store/        estado da aplicação (useStore)
  lib/          tipos de domínio, seed, helpers e exportação
```

## Telas

| Rota | Tela |
|---|---|
| `/` | Painel — cronômetro, KPIs, horas da semana, tarefas de hoje, projetos, radar de riscos, capacidade da equipe (admin) |
| `/minhas-tarefas` | Minhas tarefas — seções pessoais (caixa “Recém atribuídas” fixa), tabela com colunas configuráveis, por data ou calendário |
| `/clientes` | Clientes — lista com nome (cor), situação, tarefas em aberto e horas; abas Ativos / Inativos; editar (toda a equipe), arquivar e reativar (admin) |
| `/clientes/$id` | Cliente — Lista (seções editáveis, tarefas com etapas aninhadas, arrastar e soltar, TOT por seção), Quadro, Calendário |
| `/horas` | Controle de horas — barra rápida, registros por dia, visão semanal, lançamento manual |
| `/relatorios` | Relatórios resumido e detalhado, exportação CSV / XLSX / PDF |
| `/visoes/$id` | Visão salva — filtros combinados (responsável, projeto/cliente, status, datas, etiquetas), agrupamento e ordenação |
| `/busca` | Resultados da busca — termo e filtros editáveis (os mesmos da visão salva), grupos “Tarefas e etapas” e “Clientes” com a quantidade; o endereço guarda a pesquisa |
| `/perfil` | Meu perfil — nome, foto, cargo, troca de e-mail (com confirmação); preferências de notificação; redefinir senha e encerrar todas as sessões |
| `/configuracoes` | (admin) Logo, status, etiquetas, modelos de tarefa, equipe e convidados (abas por situação, busca, remover/restaurar acesso), feriados, migração Asana/Clockify |

## Regras de negócio

- **Cliente → tarefa → subtarefas (etapas)**. Não há cadastro de projetos: cada cliente tem sua lista com seções. Uma etapa é uma tarefa completa (responsável, datas, status, estimativa) e aparece na pauta de quem a executa, identificada como “SEO · Site institucional · Vitta Saúde”.
- **Horas sem duplicar**: cada apontamento pertence a uma tarefa ou etapa; a tarefa principal mostra a soma das etapas, e os totais do cliente/relatórios contam cada apontamento uma vez.
- **Modelos**: admins mantêm modelos (posts, sites, e-mails…). Aplicar um modelo copia as etapas — editar a tarefa não muda o modelo, e editar o modelo não muda tarefas já criadas.

- **Duas datas**: data de trabalho (o "Data de conclusão" do Asana) e prazo máx.; alerta quando a data de trabalho passa do prazo. O mesmo seletor nos dois campos abre com um clique em qualquer parte da célula: escolher, digitar (dd/mm/aaaa) ou limpar; horário opcional, exibido como "Hoje, 14:00" no fuso da Idônea (America/Sao_Paulo).
- **Recorrência** (na data de trabalho): diária (opcionalmente só dias úteis), semanal (dias da semana) ou mensal (dia fixo ou Nº/último dia útil), a cada N. Escolher a regra não muda a data da tarefa atual (o seletor mostra quando será a próxima). Ao concluir, a próxima ocorrência é criada com a nova data, as orientações, o mesmo horário e as etapas; a regra passa para a nova tarefa. Cada ocorrência mantém seus comentários, anexos e horas, e a aba **Tarefas anteriores** lista as concluídas da mesma sequência (mesmo renomeadas), mais recentes primeiro, 20 por vez, com a data de conclusão e o número de comentários. Dias úteis = segunda a sexta sem os feriados de Configurações → Feriados.
- **Urgente é etiqueta**, não status — a tarefa pode ser urgente e continuar "Em revisão".
- **Status editáveis pelo admin** (nome, cor, ordem, se finaliza): Pendente, Faltam informações, Alteração, Em andamento, Revisão, Enviar para aprovação, Publicar, Publicado/Finalizado, Cobrar.
- **Um cronômetro ativo por usuário**; o tempo é calculado a partir do `start` gravado, então fechar o navegador não perde horas.
- **Etiqueta obrigatória** em todo início de timer (barra, tarefa, "continuar") e no lançamento manual. Ao iniciar uma tarefa "Pendente", o app oferece mudar só ela para "Em andamento". Ao parar um timer de tarefa, pede (opcional) um comentário do que foi feito — o timer segue contando enquanto se escreve; atividades livres param direto.
- **Texto formatado** (negrito, itálico, link, títulos, listas) em descrições, comentários e instruções de modelo; `@` sugere pessoas e notifica quem foi mencionado.
- **Totais do cliente** = horas das tarefas + atividades livres (apontamentos com cliente e sem tarefa), mostrados separados.
- **Visões salvas** com "Ordem manual (arrastar)": a ordem pertence à visão e não altera as tarefas. Com ordenação automática, é ela que define a posição.
- **Edição de horas**: membro edita os próprios registros só no mesmo dia; depois disso apenas admin, com histórico (quem, quando, antes → depois).
- **Estimado × trabalhado** na tarefa, na seção e nos relatórios.
- **Horas sem decimais**: estimativas, colunas, totais e relatórios em horas e minutos ("1 h 30 min"); a estimativa é informada em horas + minutos. Timer e apontamentos ficam em `00:00:00`, com os segundos preservados — editar só a descrição nunca muda a duração.
- Perfis **Administrador**, **Membro** e **Convidado**. Toda a equipe interna vê, busca e abre todos os clientes (a equipe do cliente só alimenta os seletores); "Minhas tarefas" continua pessoal. O convidado acompanha um único cliente, somente leitura: tarefas, etapas e os anexos liberados (ícone de olho) — sem horas, relatórios, comentários, histórico ou configurações, também na busca, em links diretos e no download.
- **Remover acesso**: com confirmação; a pessoa perde o acesso na hora (mesmo com o app aberto), tarefas em aberto podem ser transferidas, o timer em andamento é encerrado e o histórico (tarefas, comentários, anexos, horas) continua. Convites pendentes podem ser cancelados; o último administrador ativo não pode ser removido nem rebaixado.
- **Comentários e menções**: o comentário só é confirmado quando o banco aceita (enquanto isso aparece “enviando…”); se falhar, o aviso aparece e o texto continua no editor. Só menções escolhidas na lista de pessoas geram aviso (um por pessoa e comentário, nunca para quem escreveu nem para convidados); comentários sem @ não avisam ninguém.
- **Notificações**: menções, atribuições, atualizações (data de trabalho, prazo máx. e status — desligado por padrão) e lembretes de rascunho, com preferências em Meu perfil → Notificações. O sino mostra 20 por vez (“Carregar mais”), abrir não marca como lido, clicar marca só aquele, “Marcar como lidas” vale para todos; a aba do navegador mostra “(n)” com as menções e atribuições não lidas.
- **Rascunhos**: o comentário não enviado fica salvo por pessoa e conversa (inclusive após recarregar); depois de 1 h sem editar gera um único lembrete, que some quando o comentário é publicado.
- **Sessões**: “Encerrar todas as sessões” (no perfil ou pelo admin em Configurações → Equipe) desconecta a conta em todos os navegadores na hora; cada encerramento fica registrado (quem, para quem, quando).
- **Cores dos clientes**: 16 opções; amarelo solar e verde lima ganham contorno fino no tema claro.
- **Busca**: Ctrl+K (⌘K) de qualquer tela. Sugestões enquanto digita (clique ou ↑/↓ + Enter abre); Enter sozinho ou “Ver todos os resultados” abre `/busca`. “Filtros” no menu usa os mesmos filtros da visão salva. Ignora acentos e mostra o cliente de cada resultado.
- **Gravação em ordem**: as escritas no banco são enviadas em fila; se a criação rápida falhar, o aviso aparece na hora e o texto volta ao campo.
- No modo demonstração, o seletor "Entrar como" no avatar troca de perfil (inclui uma convidada da Vitta Saúde).

## Backend (Supabase)

Sem as variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` o app roda em **modo demonstração** (dados de exemplo no navegador).
Com elas, exige login e usa o Supabase como fonte única de dados, com atualização em tempo real entre usuários.

### Configuração (uma vez)

1. Criar o projeto no Supabase (região São Paulo — `sa-east-1`).
2. **SQL Editor** → executar, nesta ordem, os arquivos de `supabase/migrations/`:
   - `20261016120000_init.sql` — tabelas, RLS, gatilhos, buckets de storage, realtime, status e etiquetas padrão;
   - `20261021120000_my_tasks_views.sql` — etiquetas nas tarefas, seções pessoais de "Minhas tarefas" e visões salvas;
   - `20261023120000_clients_subtasks_templates.sql` — clientes no lugar de projetos (converte os dados existentes), subtarefas reais, modelos de tarefa e caixa fixa em "Minhas tarefas";
   - `20261027120000_view_manual_order.sql` — "Ordem manual" nas visões salvas;
   - `20261112120000_team_guests_recurrence.sql` — convidados, remoção de acesso, horário e recorrência nas tarefas, feriados, RLS revisada;
   - `20261116120000_notifications_profile_clients.sql` — menções pela lista, tipos e preferências de notificação, rascunhos e lembretes (pg_cron a cada 5 min, quando disponível), perfil (cargo, foto, bucket `avatars`), encerrar sessões com registro, edição de clientes pela equipe;
   - `20261127120000_series_completion.sql` — sequência das tarefas recorrentes e data de conclusão (aba “Tarefas anteriores”).
   - `20261130120000_security_review.sql` — funções fechadas para quem não está logado (avisos só pelo banco), sessão encerrada perde também os avisos, logo para o tema claro.
   - `20261202120000_history_loading.sql` — contador de comentários na tarefa, totais do histórico antigo (`archive_summary`) e índices para a carga por período.
   - `20261202130000_archive_summary_fast.sql` — `archive_summary` confere a permissão uma vez (antes rodava a RLS linha a linha: 18 s → 45 ms).
   - `20261202140000_rls_initplan.sql` — políticas RLS com `(select is_internal())`, `(select auth.uid())`… avaliados uma vez por consulta, como recomenda o Supabase (mesmas regras).
   - `20261204120000_adjustments_dec4.sql` — excluir cliente (`client_usage`, `delete_client`, só administradores), comentários com editar/excluir pelo autor e fixar por qualquer pessoa da equipe (`pin_comment`), anexos ligados ao comentário (`attachments.comment_id`) e histórico mais completo da tarefa (datas, estimativa, seção, nome, responsável removido).
3. **Authentication → URL Configuration**: Site URL = domínio de produção; em Redirect URLs incluir o domínio do Lovable e o da VPS.
4. **Authentication → Providers → Email**: senha mínima 8 caracteres; ligar **Leaked password protection** (Authentication → Policies/Passwords, planos pagos). Confirmação de e-mail é opcional (convites já restringem o acesso).
   **SMTP próprio** (Authentication → Emails → SMTP Settings): o envio padrão do Supabase só entrega para membros da organização e tem limite baixo; para redefinição de senha e troca de e-mail chegarem a toda a equipe, configure um provedor (ex.: Resend, Brevo, SendGrid).
5. Variáveis de ambiente (`.env.example`): no Lovable em *Build secrets*; na VPS no `.env` do build.
6. A **primeira conta criada vira administrador**. Os demais entram por convite (Configurações → Equipe) e usam "Criar meu acesso" com o mesmo e-mail.

### Regras aplicadas no banco

| Regra | Onde |
|---|---|
| Cadastro só por convite; primeira conta = admin | `handle_new_user` (trigger em `auth.users`) |
| Um cronômetro ativo por pessoa | índice único parcial `time_entries_one_running` |
| Membro lança/edita/exclui horas só no mesmo dia (fuso America/Sao_Paulo); parar timer que virou a noite é permitido | `guard_time_entry` |
| Histórico de alterações de horas (quem, quando, antes → depois) | `audit_time_entry` → `time_entry_edits` |
| Histórico da tarefa e notificações (atribuição, menção, comentário) | `track_task`, `track_comment` |
| Leitura para a equipe interna ativa; convidado só o próprio cliente (tarefas e anexos liberados); removido não lê nem grava nada; configuração só admin; membro vê apenas as próprias horas | políticas RLS + `is_internal()`, `guest_client()` |
| Remover acesso (transferir tarefas, encerrar timer) e restaurar | `remove_member`, `restore_member` |
| Sempre um administrador ativo | `keep_one_admin` (trigger em `profiles`) |
| Avisos só para quem tem acesso e quer recebê-los; menções lidas do HTML (`data-type="mention"`) | `notify`, `wants`, `track_comment`, `track_task` |
| Lembrete único de rascunho após 1 h | `remind_drafts` (pg_cron) e `remind_my_drafts` (chamado pelo app) |
| Encerrar sessões: tokens emitidos antes deixam de valer (inclusive avisos); só a própria pessoa ou um admin, nunca sem login | `revoke_sessions`, `session_ok()` em todas as funções de acesso, `session_revocations` |
| Nenhuma função é chamada sem login; `notify`, `notify_user`, `wants`, `remind_drafts` só rodam pelos gatilhos | `revoke execute` em `20261130120000_security_review.sql` |
| Cada um edita o próprio nome/foto/cargo, sem mudar perfil de acesso; e-mail só muda após confirmação | política "edit own profile" + `protect_profile`; `sync_profile_email` (trigger em `auth.users`) |
| Anexos privados (URL assinada, 10 min; convidado só baixa os liberados); logo em bucket público | buckets `attachments` e `branding` |
| Seções de "Minhas tarefas" são de cada pessoa (uma caixa fixa); visões salvas privadas ou compartilhadas | RLS em `my_sections`, `my_task_places`, `saved_views`; índice `my_sections_one_inbox` |
| Modelos: leitura para a equipe, edição só admin; excluir uma tarefa exclui suas etapas | RLS em `task_templates`; `tasks.parent_id on delete cascade` |

### Código

- `src/integrations/supabase/client.ts` — cliente (ou `null` em modo demonstração)
- `src/lib/db.ts` — mapeamento linhas ↔ tipos do app, carga paginada e escritas
- `src/lib/sync.ts` — carga inicial, realtime (aplica só a linha alterada) e recuperação de erro; histórico sob demanda (`ensureDoneTasks`, `ensureEntriesFrom`, `ensureTaskDetails`)
- `src/store/useStore.ts` — atualização otimista + escrita no Supabase; se o banco recusar (ex.: regra de horas), mostra o aviso e recarrega
- `src/components/AuthGate.tsx` + `src/features/Login.tsx` — login, primeiro acesso, recuperação de senha

### Carga do histórico

No login vêm as tarefas abertas, as concluídas nos últimos 90 dias e as horas dos últimos 120 dias; os totais de horas e concluídas mais antigos chegam resumidos pelo banco (`archive_summary`), então os totais por cliente e tarefa continuam completos. Comentários e histórico carregam ao abrir a tarefa. Concluídas antigas, semanas anteriores do timesheet e relatórios de outros períodos são buscados quando pedidos.

### Migração Asana/Clockify

Histórico completo importado em 02/12/2026 (127 clientes, tarefas, comentários e horas), com relatório de validação sem divergências. Os 18 mil anexos do Asana (~29 GB) vão para o storage do Supabase na VPS.

### Supabase na VPS (self-hosted)

- Docker Compose oficial em `/opt/supabase` (versão em `.supabase-version`), segredos em `/opt/supabase/.env`; ajustes próprios em `docker-compose.idonea.yml` (senha mínima 8, upload até 200 MB).
- API e banco escutam só em `127.0.0.1`; o Nginx do site repassa `/rest/v1`, `/auth/v1`, `/storage/v1` e `/realtime/v1` — o app usa `VITE_SUPABASE_URL=https://ws.idoneacomunicacao.com.br`. O Studio não é público: acesso por túnel SSH (`ssh -L 8000:127.0.0.1:8000`).
- E-mails (recuperação de senha): preencher `SMTP_*` em `/opt/supabase/.env` e `sudo docker compose up -d auth`.
- Atualizar: ver README em `/opt/supabase` (`update.sh`), sempre com backup antes.
