#!/bin/bash
# Instala (ou atualiza) os comandos de publicação e backup na VPS. Pode rodar de novo sem problema.
# Uso, de dentro da pasta deploy/:  bash instalar.sh [commit que está no ar]
set -euo pipefail
cd "$(dirname "$0")"
APP=/var/www/idonea
BASE=/opt/idonea-deploy
VERSOES=$BASE/versoes
sudo mkdir -p "$BASE"
sudo chown "$(id -un):" "$BASE"
mkdir -p "$VERSOES"

# comandos
install -m 755 idonea.sh "$BASE/idonea.sh"
sudo ln -sfn "$BASE/idonea.sh" /usr/local/bin/idonea
sudo mkdir -p /opt/idonea-backup
sudo chown "$(id -un):" /opt/idonea-backup
install -m 755 backup.sh testar-backup.sh restaurar-dados.sh /opt/idonea-backup/

# chave só de leitura para o GitHub (cadastrar em Settings > Deploy keys do repositório)
if [ ! -f ~/.ssh/idonea_github ]; then
  ssh-keygen -q -t ed25519 -N "" -C "idonea-vps-deploy" -f ~/.ssh/idonea_github
fi
if ! grep -q idonea_github ~/.ssh/config 2> /dev/null; then
  printf 'Host github.com\n  IdentityFile ~/.ssh/idonea_github\n  IdentitiesOnly yes\n' >> ~/.ssh/config
  chmod 600 ~/.ssh/config
fi
[ -f "$BASE/config" ] || printf 'REPO_URL=git@github.com:RedFoxDev0077/id-nea-starter-kit.git\nBRANCH=main\n' > "$BASE/config"

# migrações que já estão no banco
[ -f "$BASE/migracoes-aplicadas.txt" ] || ls -1 "$APP/supabase/migrations" > "$BASE/migracoes-aplicadas.txt"

# a versão no ar (e a anterior, se houver) viram as primeiras da lista
importar() { # pasta commit
  local id
  id=$(date -r "$1" +%Y%m%d-%H%M%S)-${2:0:7}
  mkdir -p "$VERSOES/$id"
  mv "$1" "$VERSOES/$id/output"
  printf 'commit=%s\ndata=%s\nmensagem=%s\n' "$2" "$(date -r "$VERSOES/$id/output" '+%d/%m/%Y %H:%M')" "${3:-versão publicada antes do comando idonea}" > "$VERSOES/$id/info"
  echo "$id"
}
if [ -d "$APP/.output" ] && [ ! -L "$APP/.output" ]; then
  [ -n "${1:-}" ] || { echo "informe o commit que está no ar: bash instalar.sh <commit>"; exit 1; }
  [ -d "$APP/.output.prev" ] && [ -n "${2:-}" ] && importar "$APP/.output.prev" "$2" > /dev/null
  id=$(importar "$APP/.output" "$1")
  ln -sfn "$VERSOES/$id/output" "$APP/.output"
  pm2 restart "$APP/ecosystem.config.cjs" --update-env > /dev/null
fi

# teste semanal do backup (domingo 04:30)
if ! crontab -l | grep -q testar-backup; then
  (crontab -l; echo "30 4 * * 0 /opt/idonea-backup/testar-backup.sh >> /var/backups/idonea/cron.log 2>&1") | crontab -
fi

echo "Instalado. Chave para o GitHub (Deploy key, só leitura):"
cat ~/.ssh/idonea_github.pub
