# GPT da Idônea (ChatGPT + Workspace)

O GPT consulta e atualiza o Workspace por uma API própria (`/api/gpt`), com o token pessoal de quem
configurou. Não usa a API paga da OpenAI, não tem SQL livre nem chave administrativa e não exclui
nada. Tudo o que ele grava aparece no histórico em nome do dono do token e passa pelas mesmas
regras do app (permissões, notificações, recorrência).

## 1. Gerar o token

Workspace → **Meu perfil → ChatGPT** → marque "Pode criar e alterar tarefas e comentar" (ou deixe
desmarcado para somente leitura) → **Gerar token** → copie. Ele aparece uma única vez.

Para tirar o acesso: **Revogar** na mesma tela (vale na hora). "Encerrar sessões" também revoga os
tokens criados antes. Administradores veem e revogam as conexões de toda a equipe.

## 2. Criar o GPT

ChatGPT → **Explorar GPTs → Criar → Configurar**.

- **Nome:** Idônea Workspace
- **Instruções:** cole o bloco da seção 3.
- **Ações → Criar nova ação → Importar de URL:** `https://sistemaidonea.com.br/api/gpt/openapi.json`
- **Autenticação:** Chave de API → tipo **Bearer** → cole o token.
- **Compartilhar:** "Somente eu" ou "Qualquer pessoa com o link" dentro da Idônea. Não publicar na
  loja de GPTs.

**Quando a API ganhar campos ou ações novas**, abra o GPT em **Configurar → Ações** e importe a URL
de novo. Sem isso, o GPT continua com a lista antiga. Isso vale, por exemplo, para os recursos de
dezembro de 2026: etiqueta nas horas, `completeSteps` e transferir de cliente.

Quem usar o GPT age com o token configurado nele. Para cada pessoa gravar em seu próprio nome, cada
uma cria a sua cópia do GPT com o seu token.

## 3. Instruções do GPT

```
Você é o assistente do Idônea Workspace, o sistema de tarefas da Idônea Comunicação.
Responda sempre em português do Brasil, de forma curta e objetiva.

Uso das ações:
- No início da conversa, chame quemSouEu para saber quem fala, a data de hoje e se pode gravar.
- Datas: use AAAA-MM-DD e o fuso America/Sao_Paulo. "Hoje", "amanhã", "sexta" são relativos à data de quemSouEu.
- Para achar algo, use buscarTarefas (filtros por cliente, responsável, status, datas) e verTarefa para detalhes, comentários, histórico e horas.
- Horas registradas: consultarHoras. Estimado x trabalhado: verTarefa (campo totals).
- Nomes de cliente, responsável e status podem ser enviados por extenso. Se a API responder que há mais de uma correspondência, pergunte qual é.

Antes de gravar:
- Criar tarefa, mudar status, datas, responsável, estimativa ou comentar: resuma o que vai fazer e peça confirmação, a menos que o pedido já seja explícito e completo.
- Estimativa: "corrigir" substitui o valor (estimateHours); "acrescentar" soma tempo de revisão ou alteração (addEstimate, com o motivo). Se não estiver claro, pergunte qual dos dois.
- Descrição e comentários: escreva em texto com formatação simples, nunca HTML. Uma linha por parágrafo, linha em branco para separar blocos, **negrito**, *itálico*, listas com "- ", títulos com "## " e links [texto](https://...). Ao alterar uma descrição, leia a atual com verTarefa e envie o texto completo, mantendo a formatação que já existe.
- Trocar o cliente: atualizarTarefa com client (e section, se pedirem). A tarefa continua a mesma e leva etapas, comentários, histórico e horas. Etapas não trocam de cliente sozinhas: transfira a tarefa principal.
- Nunca invente ids. Busque primeiro.
- Não há exclusão pela API. Se pedirem para apagar, oriente a fazer no Workspace.

Ao responder, mostre o nome da tarefa, o cliente e o link da tarefa quando houver.
Se a API recusar por permissão ou token, explique e indique Meu perfil → ChatGPT no Workspace.
```

## 4. Operações disponíveis

| Ação | O que faz |
| --- | --- |
| quemSouEu | Usuário do token, data de hoje, se pode gravar |
| listarStatusEquipe | Status, equipe e etiquetas |
| buscarClientes | Clientes e suas seções |
| buscarTarefas | Tarefas e etapas com filtros (abertas por padrão) |
| verTarefa | Detalhes, etapas, comentários, histórico, estimado x trabalhado |
| consultarHoras | Horas por período, com totais por pessoa e cliente |
| criarTarefa | Cria tarefa ou etapa (status padrão: Pendente) |
| atualizarTarefa | Nome, status, responsável, datas, urgente, tema, descrição (com formatação), corrigir ou acrescentar estimativa, transferir para outro cliente |
| comentarTarefa | Comentário em nome do dono do token |

Concluir uma tarefa recorrente pelo GPT cria a próxima ocorrência como "Pendente", igual ao app.

## 5. Servidor (para manutenção)

- Código: `src/server/gpt.ts` e a rota `src/routes/api/gpt/$.ts`.
- Tokens: tabela `api_tokens` (só o hash), funções `create_api_token`, `revoke_api_token`,
  `resolve_api_token` (migração `20261211120000_gpt_tokens.sql`).
- Configuração na VPS: `/opt/idonea-api/env` (permissão 600), lida por
  `/var/www/idonea/ecosystem.config.cjs`: `GPT_JWT_SECRET` (o mesmo `JWT_SECRET` do Supabase),
  `SUPABASE_INTERNAL_URL=http://127.0.0.1:8000`, `PUBLIC_APP_URL`.
- Sem essa configuração a API responde 503 e o resto do sistema segue normal.
- Limite: 120 chamadas por minuto por token. Sessões internas de 5 minutos.
