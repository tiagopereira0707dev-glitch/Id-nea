# Publicação: Lovable → GitHub → VPS

O sistema em produção (https://sistemaidonea.com.br) roda na VPS. O código fica no GitHub, e o
Lovable grava nele cada alteração. Nada vai para o ar sozinho: a publicação é feita com um comando
na VPS, que guarda as versões anteriores para desfazer.

## Fluxo

1. Faça a alteração no Lovable e confira na prévia dele.
   A prévia do Lovable usa o banco antigo (Supabase em nuvem), não o de produção.
2. O Lovable envia a alteração para o GitHub, branch `main`.
3. Entre na VPS por SSH e rode:

   ```
   idonea publicar
   ```

   O comando:
   - baixa o `main` do GitHub;
   - gera a nova versão numa pasta separada, sem mexer no site;
   - coloca a versão no ar e confere se o site responde.

   Se a nova versão não responder, volta sozinho para a anterior. O site fica fora do ar só
   uns 2 segundos, na troca.

4. Se algo não ficou bom, volte com:

   ```
   idonea desfazer
   ```

## Comandos

| Comando | O que faz |
|---|---|
| `idonea publicar` | publica a última versão do `main` |
| `idonea publicar --aplicar-banco` | publica e aplica migrações novas do banco (veja abaixo) |
| `idonea publicar <commit>` | publica um commit específico do GitHub |
| `idonea desfazer` | volta para a versão publicada antes da atual |
| `idonea desfazer <versão>` | volta para uma versão da lista (basta parte do nome, ex.: o commit) |
| `idonea versoes` | lista as versões guardadas (as 8 últimas); `*` marca a que está no ar |
| `idonea status` | versão no ar, site, último backup e uso do disco |
| `idonea backup` / `idonea testar-backup` | veja [backup.md](backup.md) |

Exemplo de `idonea versoes`:

```
* 20261216-190855-d3f7b72  16/12/2026 19:08  Itens 1, 2, 5 e 6: edição de horas ...
  20261215-144441-4e8b9cb  15/12/2026 14:44  Transferir tarefa para outro cliente ...
```

Pode rodar como `root` ou como o usuário do site. O comando sempre roda como o dono de
`/var/www/idonea`.

## Mudanças no banco (migrações)

Alterações que mexem no banco criam arquivos em `supabase/migrations/`. Quando a versão nova
traz migrações que ainda não estão no banco de produção:

- `idonea publicar` para antes de qualquer mudança e mostra a lista;
- confira os arquivos no GitHub e rode `idonea publicar --aplicar-banco`.

O comando faz um backup do banco, aplica cada migração inteira ou nada e só então coloca o
sistema novo no ar.

`idonea desfazer` troca só o sistema. O banco não volta. Para voltar o banco, use o backup
(veja [backup.md](backup.md)).

O Lovable aplica as migrações dele no banco antigo da nuvem, não no de produção. Por isso
esse passo é sempre na VPS.

## Onde fica cada coisa

| Caminho | Conteúdo |
|---|---|
| `/opt/idonea-deploy/config` | endereço do repositório (`REPO_URL`) e branch (`BRANCH`) |
| `/opt/idonea-deploy/repo` | cópia do GitHub usada para gerar as versões |
| `/opt/idonea-deploy/versoes/` | versões geradas; o site usa `/var/www/idonea/.output`, que aponta para uma delas |
| `/opt/idonea-deploy/migracoes-aplicadas.txt` | migrações que já estão no banco de produção |
| `/opt/idonea-deploy/ultimo-build.log` | saída do último build, para investigar erros |
| `/var/www/idonea/.env` | endereço e chave pública do banco, usados no build |
| `/opt/idonea-api/env` | segredos do servidor (API do ChatGPT); só o dono lê |

Os scripts estão versionados em `deploy/` no repositório. Para atualizar a VPS depois de mudar
algum deles, copie a pasta `deploy/` para a VPS e rode `bash instalar.sh`.

## Acesso ao GitHub

A VPS lê o repositório com uma chave só de leitura (`~/.ssh/idonea_github.pub` do usuário do
site), cadastrada no GitHub em **Settings → Deploy keys** do repositório, sem permissão de escrita.

Quando o repositório for transferido para a conta da Idônea:

1. confira se a chave continua em **Deploy keys**; se não estiver, cadastre de novo o conteúdo
   de `~/.ssh/idonea_github.pub`;
2. ajuste `REPO_URL` em `/opt/idonea-deploy/config`;
3. rode `idonea publicar` para conferir.
