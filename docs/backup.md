# Backups

## O que é guardado

Todo dia às 03:00 a VPS faz um backup completo em `/var/backups/idonea/` e guarda os últimos 14 dias.

| Arquivo | Conteúdo |
|---|---|
| `idonea-AAAA-MM-DD.dump` | banco inteiro: tarefas, horas, comentários, usuários e logins, registro dos anexos |
| `arquivos/AAAA-MM-DD/` | os arquivos dos anexos (hoje cerca de 28 GB). Um arquivo que não mudou entre os dias ocupa espaço uma vez só, então os 14 dias ocupam pouco mais que um. |
| `arquivos/ultimo` | atalho para o dia mais recente |
| `config-AAAA-MM-DD.tar.gz` | configurações: `.env` do Supabase e do site, segredos da API do ChatGPT, nginx, certificados, crontab |
| `idonea-AAAA-MM-DD-HHMM.dump` | backup extra do banco feito por `idonea publicar --aplicar-banco` antes de mudar o banco |
| `backup.log` | uma linha por backup e por teste, com tamanhos |

O pacote de configurações contém senhas e chaves: só o dono lê, e qualquer cópia dele precisa
ficar em lugar privado.

Para fazer um backup na hora, rode `idonea backup`. O primeiro backup dos anexos copia tudo
(uns 2 minutos); os seguintes levam segundos.

Em 16/12/2026 os backups ocupavam 28 GB, e o disco estava em 71% (29 GB livres). Acompanhe com
`idonea status`.

## Teste de restauração

```
idonea testar-backup
```

O teste não toca no sistema. Ele:
- restaura o último backup do banco num banco separado (`restore_teste`);
- compara a quantidade de registros com o banco em uso;
- confere se cada anexo registrado no backup tem o seu arquivo guardado;
- abre o pacote de configurações;
- apaga o banco de teste no fim.

O teste roda sozinho todo domingo às 04:30. O resultado vai para `backup.log`.

Resultado do teste de 16/12/2026 (a diferença de 1 registro de horas é o que foi lançado depois do backup):

```
Banco:          idonea-2026-12-16.dump
Anexos:         /var/backups/idonea/arquivos/2026-12-16
Configurações:  config-2026-12-16.tar.gz

Restauração do banco: 0 erro(s)

tabela                     backup     em uso
public.clients                127        127
public.tasks                29533      29533
public.time_entries        121060     121061
public.comments             60914      60914
public.attachments          18214      18214
public.profiles                15         15
public.tags                    29         29
public.sections               461        461
auth.users                     15         15
storage.objects             18226      18226

Anexos: 18226 no banco do backup, 0 sem arquivo
Configurações: pacote ok (43 arquivos)

RESULTADO: backup ok
```

## Cópia fora da VPS

Os backups ficam no mesmo disco do sistema. Se a VPS for perdida, eles vão junto. Por isso é
importante manter também uma cópia fora dela. Escolha uma das opções:

**A. Computador ou servidor da Idônea com Linux, Mac ou WSL**, de preferência todo dia ou toda
semana:

```
rsync -aH --delete USUARIO@189.24.37.114:/var/backups/idonea/ /caminho/idonea-backup/
```

O `-H` mantém os arquivos repetidos sem ocupar espaço de novo. A primeira cópia baixa uns 30 GB;
as seguintes, só o que mudou.

**B. Windows sem WSL:** com o WinSCP, sincronize as três pastas e arquivos abaixo para uma pasta
local:
- `/var/backups/idonea/arquivos/ultimo/`;
- o `.dump` mais recente;
- o `config-*.tar.gz` mais recente.

**C. Nuvem (Google Drive, Backblaze B2, S3)** com o `rclone`, instalado na VPS e configurado com
a conta da Idônea (`rclone config`). Depois, acrescente ao crontab:

```
0 5 * * * rclone sync /var/backups/idonea/arquivos/ultimo/ REMOTO:idonea/arquivos && rclone copy --max-age 2d /var/backups/idonea/ REMOTO:idonea/banco --include "*.dump" --include "config-*"
```

## Como restaurar

Os comandos abaixo rodam na VPS. Antes de restaurar qualquer coisa, rode `idonea backup` para
guardar o estado atual.

### Recuperar uma tarefa, comentário ou registro apagado

O jeito mais seguro é abrir o backup num banco separado e copiar só o que precisa:

```
sudo docker exec -i supabase-db psql -U supabase_admin -c "create database restaurado"
sudo docker exec -i supabase-db psql -U supabase_admin -d restaurado -c "drop schema public cascade; create schema extensions; create extension pgcrypto schema extensions; create extension \"uuid-ossp\" schema extensions"
sudo docker exec -i supabase-db pg_restore -U supabase_admin -d restaurado --no-owner < /var/backups/idonea/idonea-AAAA-MM-DD.dump
```

Para consultar o banco restaurado:

```
sudo docker exec -it supabase-db psql -U supabase_admin -d restaurado
```

Para copiar uma tarefa de volta (troque ID pelo id da tarefa, o que aparece no link dela):

```
sudo docker exec -i supabase-db psql -U supabase_admin -d restaurado -c "copy (select * from public.tasks where id = 'ID') to stdout" > tarefa.tsv
sudo docker exec -i supabase-db psql -U supabase_admin -d postgres -c "set session_replication_role = replica" -c "copy public.tasks from stdin" < tarefa.tsv
```

Para outras tabelas, troque `tasks` por `comments`, `time_entries` etc. O
`session_replication_role = replica` desliga as regras automáticas só nessa cópia. Sem ele, um
registro de horas de dia anterior é recusado. Se aparecer `duplicate key`, o registro já existe.

No fim, apague o banco restaurado:

```
sudo docker exec -i supabase-db psql -U supabase_admin -c "drop database restaurado"
```

### Voltar todos os dados do sistema para um dia

```
idonea restaurar-dados /var/backups/idonea/idonea-AAAA-MM-DD.dump
```

O comando pede para digitar `RESTAURAR`, faz um backup do estado atual e para o site por
alguns segundos. Depois troca todos os dados do Workspace pelos do backup, numa transação só:
ou volta tudo, ou nada muda.

Voltam tarefas, horas, comentários, clientes, histórico e configurações. Os logins e a
estrutura do banco continuam como estão.

### Recuperar arquivos de anexos

Para devolver os arquivos que sumiram (sem apagar nada que existe hoje):

```
sudo rsync -a /var/backups/idonea/arquivos/AAAA-MM-DD/ /opt/supabase/volumes/storage/
```

### VPS nova (perda total)

1. Instale o Docker e o Supabase self-hosted na mesma versão (`/opt/supabase`).
2. Extraia o pacote de configurações na raiz: `sudo tar -xzf config-AAAA-MM-DD.tar.gz -C /`.
   Ele devolve o `.env` do Supabase com as mesmas chaves, além do nginx, dos certificados e dos
   segredos da API.
3. Suba o Supabase e restaure o banco inteiro:

   ```
   sudo docker exec -i supabase-db pg_restore -U supabase_admin -d postgres --clean --if-exists < idonea-AAAA-MM-DD.dump
   ```

4. Copie os anexos: `sudo rsync -a arquivos/AAAA-MM-DD/ /opt/supabase/volumes/storage/`.
5. Instale o Node, o Bun e o pm2. Clone o repositório em `/var/www/idonea` e rode
   `bash deploy/instalar.sh` (ver [publicacao.md](publicacao.md)). Depois rode
   `idonea publicar` e `pm2 save`.
6. Aponte o DNS de `sistemaidonea.com.br` para o IP novo.
