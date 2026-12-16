#!/bin/bash
# Backup do Idônea Workspace: banco, arquivos dos anexos e configurações. Guarda 14 dias.
# Roda todo dia às 03:00 (crontab do usuário do site). "backup.sh banco" faz só o banco.
#
#   /var/backups/idonea/idonea-AAAA-MM-DD.dump       banco (public, auth, storage)
#   /var/backups/idonea/arquivos/AAAA-MM-DD/         anexos; arquivos iguais entre os dias
#                                                    ocupam espaço uma vez só (hard links)
#   /var/backups/idonea/arquivos/ultimo              atalho para o mais recente
#   /var/backups/idonea/config-AAAA-MM-DD.tar.gz     .env, chaves, nginx, crontab, pm2
#
# Como restaurar: docs/backup.md
set -euo pipefail
OUT=/var/backups/idonea
STORAGE=/opt/supabase/volumes/storage
DIAS=14
DIA=$(date +%F)
log() { echo "$(date '+%F %T') $*" >> "$OUT/backup.log"; }
trap 'log "FALHOU (linha $LINENO)"' ERR

# 1. banco
if [ "${1:-}" = banco ]; then
  FILE="$OUT/idonea-$(date +%F-%H%M).dump"
else
  FILE="$OUT/idonea-$DIA.dump"
fi
sudo docker exec supabase-db pg_dump -U supabase_admin -d postgres -Fc \
  -n public -n auth -n storage > "$FILE.tmp"
sudo docker exec -i supabase-db pg_restore --list < "$FILE.tmp" > /dev/null  # arquivo legível
mv "$FILE.tmp" "$FILE"
find "$OUT" -maxdepth 1 -name 'idonea-*.dump' -mtime +$DIAS -delete
BANCO=$(du -h "$FILE" | cut -f1)
if [ "${1:-}" = banco ]; then
  log "ok banco $BANCO ($(basename "$FILE"))"
  exit 0
fi

# 2. anexos (cópia completa no 1º dia; depois só o que mudou)
SNAP=$OUT/arquivos
sudo mkdir -p "$SNAP"
ANT=$(ls -1d "$SNAP"/20??-??-?? 2>/dev/null | tail -1 || true)
sudo rm -rf "$SNAP/$DIA.tmp"
sudo nice -n 10 ionice -c3 rsync -a --delete ${ANT:+--link-dest="$ANT"} "$STORAGE/" "$SNAP/$DIA.tmp/"
[ -d "$SNAP/$DIA" ] && sudo mv "$SNAP/$DIA" "$SNAP/$DIA.velho"
sudo mv "$SNAP/$DIA.tmp" "$SNAP/$DIA"
sudo rm -rf "$SNAP/$DIA.velho"
sudo ln -sfn "$DIA" "$SNAP/ultimo"
ls -1d "$SNAP"/20??-??-?? | head -n "-$DIAS" | xargs -r sudo rm -rf
ARQS=$(sudo find "$SNAP/$DIA" -type f | wc -l)

# 3. configurações (contém senhas: só o dono lê)
CFG="$OUT/config-$DIA.tar.gz"
sudo tar -czf "$CFG.tmp" --ignore-failed-read \
  /opt/supabase/.env /opt/supabase/docker-compose.idonea.yml \
  /var/www/idonea/.env /var/www/idonea/ecosystem.config.cjs \
  /opt/idonea-api/env /opt/idonea-deploy/config /opt/idonea-deploy/migracoes-aplicadas.txt \
  /etc/nginx/sites-available /etc/letsencrypt /var/spool/cron/crontabs 2> /dev/null
sudo chown "$(id -un):" "$CFG.tmp"
chmod 600 "$CFG.tmp"
mv "$CFG.tmp" "$CFG"
find "$OUT" -maxdepth 1 -name 'config-*.tar.gz' -mtime +$DIAS -delete

log "ok banco $BANCO, anexos $ARQS arquivos, config $(du -h "$CFG" | cut -f1), backups ocupam $(sudo du -sh "$OUT" | cut -f1)"
