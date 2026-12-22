#!/usr/bin/env bash
# Lancia gli integration test del database su un Postgres vero.
# Variabili: PGHOST PGPORT PGUSER (default: socket locale, utente postgres)
set -euo pipefail
cd "$(dirname "$0")"
DB="festivalbpl_test_$$"
PSQL="psql -X -q -v ON_ERROR_STOP=1"
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
$PSQL -d "$DB" -f 00_supabase_stub.sql >/dev/null
# Lo schema viene caricato due volte: deve poter essere rilanciato senza errori
$PSQL -d "$DB" -f ../../../schema.sql -f ../../../schema.sql >/dev/null 2>&1 \
  || { echo "ERRORE: schema.sql non si carica due volte di fila"; $PSQL -d "$DB" -f ../../../schema.sql; exit 1; }
$PSQL -d "$DB" -f 10_grants.sql -f 20_helpers.sql >/dev/null
$PSQL -d "$DB" -f 30_test.sql >/dev/null
$PSQL -d "$DB" -f 40_fanta.sql >/dev/null
$PSQL -d "$DB" -f 50_ruolo_fanta.sql >/dev/null
$PSQL -d "$DB" -At -F ' ' -c "select case when ok then 'ok    ' else 'FALLITO' end, nome, coalesce('  -> '||dettaglio,'') from t.risultati order by n"
FALLITI=$($PSQL -d "$DB" -At -c "select count(*) from t.risultati where not ok")
TOTALE=$($PSQL -d "$DB" -At -c "select count(*) from t.risultati")
echo "----"
echo "$TOTALE test database, $FALLITI falliti"
[ "$FALLITI" = "0" ]
