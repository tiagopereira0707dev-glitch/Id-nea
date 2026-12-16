#!/bin/bash
# Idônea Workspace na VPS: publicar, desfazer, versões e backups.
# Instalado como /usr/local/bin/idonea. Rode "idonea ajuda".
set -euo pipefail

APP=/var/www/idonea                 # pasta do site (pm2 roda $APP/.output)
BASE=/opt/idonea-deploy             # código baixado do GitHub e versões publicadas
CONF=$BASE/config                   # REPO_URL e BRANCH
REPO=$BASE/repo
VERSOES=$BASE/versoes
APLICADAS=$BASE/migracoes-aplicadas.txt
MANTER=8                            # quantas versões guardar para desfazer
BACKUP=/opt/idonea-backup

OWNER=$(stat -c %U "$APP")
if [ "$(id -un)" != "$OWNER" ]; then
  exec sudo -u "$OWNER" -H "$0" "$@"
fi
export PATH="$HOME/.bun/bin:$PATH"

REPO_URL=""
BRANCH=main
# shellcheck disable=SC1090
[ -f "$CONF" ] && . "$CONF"

msg() { printf '\n== %s\n' "$*"; }
die() { printf '\nERRO: %s\n' "$*" >&2; exit 1; }
trava() { exec 9>"$BASE/.trava"; flock -n 9 || die "já tem uma publicação ou desfazer em andamento."; }

atual() { basename "$(dirname "$(readlink -f "$APP/.output")")"; }
info() { sed -n "s/^$2=//p" "$VERSOES/$1/info" 2>/dev/null | head -1; }

site_ok() {
  local code
  for _ in $(seq 1 40); do
    code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/ || true)
    [ "$code" = 200 ] && return 0
    sleep 1
  done
  return 1
}

trocar_para() {
  [ -d "$VERSOES/$1/output" ] || die "a versão $1 não existe."
  ln -sfn "$VERSOES/$1/output" "$APP/.output.nova"
  mv -Tf "$APP/.output.nova" "$APP/.output"
  pm2 restart "$APP/ecosystem.config.cjs" --update-env >/dev/null
}

limpar_antigas() {
  local cur
  cur=$(atual)
  ls -1 "$VERSOES" | sort | head -n "-$MANTER" | while read -r v; do
    [ "$v" = "$cur" ] || rm -rf "${VERSOES:?}/$v"
  done
}

psql_db() {
  sudo docker exec -i supabase-db psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 "$@"
}

cmd_publicar() {
  local aplicar=0 ref="" a
  for a in "$@"; do
    case $a in
      --aplicar-banco) aplicar=1 ;;
      -*) die "opção desconhecida: $a" ;;
      *) ref=$a ;;
    esac
  done
  [ -n "$REPO_URL" ] || die "configure REPO_URL em $CONF."
  trava

  msg "Baixando o código do GitHub ($BRANCH)"
  [ -d "$REPO/.git" ] || git clone -q "$REPO_URL" "$REPO"
  git -C "$REPO" remote set-url origin "$REPO_URL"
  git -C "$REPO" fetch -q --prune --force origin "+refs/heads/*:refs/remotes/origin/*"
  local sha
  sha=$(git -C "$REPO" rev-parse --verify -q "${ref:-origin/$BRANCH}^{commit}") || die "não achei a versão ${ref:-origin/$BRANCH}."
  local cur
  cur=$(atual)
  local no_ar
  no_ar=$(info "$cur" commit)
  if [ -n "$no_ar" ] && [[ $sha == "$no_ar"* ]] && [ "${FORCAR:-0}" != 1 ]; then
    echo "O site já está nesta versão (${sha:0:7}). Nada a publicar."
    return 0
  fi
  git -C "$REPO" -c advice.detachedHead=false checkout -q --force "$sha"
  git -C "$REPO" clean -qfdx -e node_modules
  git -C "$REPO" log -1 --date=format:'%d/%m/%Y %H:%M' --format='   %h  %ad  %an%n   %s'

  # migrações novas do banco: só com --aplicar-banco
  local novas=() f
  for f in "$REPO"/supabase/migrations/*.sql; do
    [ -e "$f" ] || continue
    grep -qxF "$(basename "$f")" "$APLICADAS" 2>/dev/null || novas+=("$(basename "$f")")
  done
  if [ ${#novas[@]} -gt 0 ] && [ $aplicar = 0 ]; then
    printf '\nEsta versão muda o banco de dados:\n'
    printf '   %s\n' "${novas[@]}"
    printf '\nNada foi alterado. Confira as migrações e, se estiver tudo certo, rode:\n   idonea publicar --aplicar-banco\n'
    exit 2
  fi

  msg "Instalando dependências"
  ln -sfn "$APP/.env" "$REPO/.env"
  if [ ! -d "$REPO/node_modules" ] || ! cmp -s "$REPO/bun.lock" "$BASE/.bun.lock"; then
    (cd "$REPO" && { bun install --frozen-lockfile || bun install; }) > "$BASE/ultimo-build.log" 2>&1 \
      || { tail -20 "$BASE/ultimo-build.log"; die "a instalação falhou. O site continua na versão atual."; }
    cp "$REPO/bun.lock" "$BASE/.bun.lock" 2>/dev/null || true
  else
    echo "   sem mudanças"
  fi

  msg "Gerando a nova versão (uns 2 minutos)"
  rm -rf "$REPO/.output"
  (cd "$REPO" && NITRO_PRESET=node-server bun run build) >> "$BASE/ultimo-build.log" 2>&1 \
    || { tail -30 "$BASE/ultimo-build.log"; die "o build falhou. O site continua na versão atual."; }
  local id
  id=$(date +%Y%m%d-%H%M%S)-${sha:0:7}
  mkdir -p "$VERSOES/$id"
  cp -a "$REPO/.output" "$VERSOES/$id/output"
  {
    echo "commit=$sha"
    echo "data=$(date '+%d/%m/%Y %H:%M')"
    echo "mensagem=$(git -C "$REPO" log -1 --format=%s "$sha")"
  } > "$VERSOES/$id/info"

  if [ ${#novas[@]} -gt 0 ]; then
    msg "Backup do banco antes das migrações"
    "$BACKUP/backup.sh" banco
    msg "Aplicando migrações"
    for f in "${novas[@]}"; do
      echo "   $f"
      psql_db -1 -o /dev/null < "$REPO/supabase/migrations/$f" \
        || die "a migração $f falhou e foi desfeita. O site continua na versão atual."
      echo "$f" >> "$APLICADAS"
    done
  fi

  msg "Colocando no ar"
  trocar_para "$id"
  if site_ok; then
    limpar_antigas
    echo "   Publicado: $id"
    echo "   Para voltar à versão anterior: idonea desfazer"
  else
    trocar_para "$cur"
    die "a nova versão não respondeu. Voltei para $cur. Detalhes: pm2 logs idonea"
  fi
}

cmd_desfazer() {
  trava
  local cur alvo
  cur=$(atual)
  if [ -n "${1:-}" ]; then
    alvo=$(ls -1 "$VERSOES" | grep -F -- "$1" || true)
    [ "$(printf '%s\n' "$alvo" | grep -c .)" = 1 ] || die "não achei uma única versão com \"$1\". Veja: idonea versoes"
  else
    alvo=$(ls -1 "$VERSOES" | sort | grep -B1 -xF "$cur" | head -1)
    [ "$alvo" != "$cur" ] || die "não há versão anterior guardada."
  fi
  [ "$alvo" != "$cur" ] || { echo "O site já está em $cur."; return 0; }
  msg "Voltando para $alvo"
  echo "   $(info "$alvo" data)  $(info "$alvo" mensagem)"
  trocar_para "$alvo"
  if site_ok; then
    echo "   Pronto. O site está em $alvo."
    echo "   Atenção: desfazer troca só o sistema; mudanças no banco não voltam."
  else
    trocar_para "$cur"
    die "a versão $alvo não respondeu. Mantive $cur."
  fi
}

cmd_versoes() {
  local cur v
  cur=$(atual)
  for v in $(ls -1 "$VERSOES" | sort -r); do
    printf '%s %s  %s  %s\n' "$([ "$v" = "$cur" ] && echo '*' || echo ' ')" "$v" "$(info "$v" data)" "$(info "$v" mensagem)"
  done
  echo
  echo "* = no ar. Voltar para uma delas: idonea desfazer <nome ou parte do nome>"
}

cmd_status() {
  local cur
  cur=$(atual)
  echo "Versão no ar: $cur ($(info "$cur" data))"
  echo "              $(info "$cur" mensagem)"
  echo "Repositório:  ${REPO_URL:-não configurado} ($BRANCH)"
  printf 'Site:         '
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/ || echo "fora do ar"
  echo "Último backup: $(tail -1 /var/backups/idonea/backup.log 2>/dev/null)"
  echo "Disco:        $(df -h / | awk 'NR==2{print $3" usados de "$2" ("$5")"}')"
}

ajuda() {
  cat <<'EOF'
Uso: idonea <comando>

  publicar             baixa a última versão do GitHub (main), gera e coloca no ar.
                       Se a nova versão não responder, volta sozinho para a anterior.
  publicar --aplicar-banco
                       o mesmo, aplicando migrações novas do banco (faz backup antes).
  publicar <commit>    publica um commit específico.
  desfazer             volta para a versão publicada antes da atual.
  desfazer <versão>    volta para uma versão da lista (basta parte do nome).
  versoes              lista as versões guardadas.
  status               versão no ar, site, último backup e disco.
  backup               faz um backup completo agora (banco, anexos e configurações).
  testar-backup        restaura o último backup num banco separado e confere tudo.
  restaurar-dados <arquivo .dump>
                       volta os dados do Workspace para o dia do backup (pede confirmação).
EOF
}

case "${1:-ajuda}" in
  publicar) shift; cmd_publicar "$@" ;;
  desfazer) shift; cmd_desfazer "$@" ;;
  versoes | versões) cmd_versoes ;;
  status) cmd_status ;;
  backup) "$BACKUP/backup.sh" ;;
  testar-backup) "$BACKUP/testar-backup.sh" ;;
  restaurar-dados) shift; "$BACKUP/restaurar-dados.sh" "$@" ;;
  *) ajuda ;;
esac
