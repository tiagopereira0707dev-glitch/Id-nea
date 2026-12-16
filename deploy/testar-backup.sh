#!/bin/bash
# Testa o último backup sem tocar no sistema: restaura o banco num banco separado
# (restore_teste), compara com o banco em uso, confere se cada anexo do backup tem o
# arquivo guardado e se o pacote de configurações abre. No fim apaga o banco de teste.
set -euo pipefail
OUT=/var/backups/idonea
DUMP=$(ls -1t "$OUT"/idonea-*.dump | head -1)
SNAP=$(readlink -f "$OUT/arquivos/ultimo")
CFG=$(ls -1t "$OUT"/config-*.tar.gz | head -1)
DB="sudo docker exec -i supabase-db psql -U supabase_admin -X -A -t -q"
falhas=0

echo "Banco:          $(basename "$DUMP")"
echo "Anexos:         $SNAP"
echo "Configurações:  $(basename "$CFG")"

$DB -d postgres -c "drop database if exists restore_teste" -c "create database restore_teste"
trap '$DB -d postgres -c "drop database if exists restore_teste" > /dev/null' EXIT
$DB -d restore_teste -c "drop schema public cascade; create schema if not exists extensions; create extension if not exists pgcrypto schema extensions; create extension if not exists \"uuid-ossp\" schema extensions" > /dev/null
erros=$(sudo docker exec -i supabase-db pg_restore -U supabase_admin -d restore_teste --no-owner < "$DUMP" 2>&1 | grep -c '^pg_restore: error' || true)
echo
echo "Restauração do banco: $erros erro(s)"
[ "$erros" = 0 ] || falhas=$((falhas + 1))

echo
printf '%-22s %10s %10s\n' tabela backup "em uso"
for t in public.clients public.tasks public.time_entries public.comments public.attachments \
  public.profiles public.tags public.sections auth.users storage.objects; do
  b=$($DB -d restore_teste -c "select count(*) from $t" 2> /dev/null || echo ERRO)
  a=$($DB -d postgres -c "select count(*) from $t")
  printf '%-22s %10s %10s\n' "$t" "$b" "$a"
  case $b in ERRO | 0) falhas=$((falhas + 1)) ;; esac
done

echo
total=0
faltam=0
while IFS= read -r p; do
  total=$((total + 1))
  sudo test -f "$SNAP/stub/stub/$p" || { faltam=$((faltam + 1)); [ $faltam -le 5 ] && echo "   falta: $p"; }
done < <($DB -d restore_teste -c "select bucket_id || '/' || name || '/' || version from storage.objects")
echo "Anexos: $total no banco do backup, $faltam sem arquivo"
[ "$faltam" = 0 ] || falhas=$((falhas + 1))

sudo tar -tzf "$CFG" > /dev/null && echo "Configurações: pacote ok ($(sudo tar -tzf "$CFG" | grep -vc '/$') arquivos)" \
  || { echo "Configurações: pacote com problema"; falhas=$((falhas + 1)); }

echo
if [ $falhas = 0 ]; then
  echo "RESULTADO: backup ok"
  echo "$(date '+%F %T') teste de restauração ok ($(basename "$DUMP"))" >> "$OUT/backup.log"
else
  echo "RESULTADO: $falhas problema(s), veja acima"
  echo "$(date '+%F %T') teste de restauração com $falhas problema(s)" >> "$OUT/backup.log"
  exit 1
fi
