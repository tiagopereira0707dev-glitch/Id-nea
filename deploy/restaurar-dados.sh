#!/bin/bash
# Volta os dados do Workspace (tarefas, horas, comentários, clientes, configurações) para o dia
# de um backup. Os logins e a estrutura do banco não mudam. Tudo numa transação só: ou volta
# tudo, ou nada muda.
# Uso: idonea restaurar-dados /var/backups/idonea/idonea-AAAA-MM-DD.dump
#      (o 2º parâmetro, só para teste, restaura em outro banco)
set -euo pipefail
DUMP=${1:-}
BANCO=${2:-postgres}
[ -f "$DUMP" ] || { echo "Uso: idonea restaurar-dados /var/backups/idonea/idonea-AAAA-MM-DD.dump"; exit 1; }
PSQL="sudo docker exec -i supabase-db psql -U supabase_admin -d $BANCO -X -q -A -t -v ON_ERROR_STOP=1"

if [ "$BANCO" = postgres ]; then
  echo "Isto troca TODOS os dados do Workspace pelos do backup $(basename "$DUMP")."
  echo "O que foi feito depois disso some do sistema (fica guardado no backup feito agora)."
  read -r -p "Digite RESTAURAR para continuar: " ok
  [ "$ok" = RESTAURAR ] || { echo "Cancelado. Nada foi alterado."; exit 1; }
  /opt/idonea-backup/backup.sh banco
  echo "Backup do estado atual: $(tail -1 /var/backups/idonea/backup.log)"
  pm2 stop idonea > /dev/null
  trap 'pm2 start idonea > /dev/null' EXIT
fi

tabelas=$($PSQL -c "select string_agg(format('public.%I', tablename), ', ') from pg_tables where schemaname = 'public'")
{
  echo "begin;"
  echo "set session_replication_role = replica;"
  echo "truncate $tabelas;"
  sudo docker exec -i supabase-db pg_restore -f - --data-only -n public < "$DUMP"
  echo "commit;"
} | $PSQL > /dev/null
echo "Dados restaurados de $(basename "$DUMP")."
