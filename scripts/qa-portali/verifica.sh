#!/usr/bin/env bash
# PostgreSQL locale isolato. Non riusa la connessione dell'app né espone porte TCP.
set -euo pipefail
cd "$(dirname "$0")/../.."
d=$(mktemp -d "${TMPDIR:-/tmp}/eicpg.XXXXXX")
export PGHOST="$d" PGDATABASE=postgres
unset PGSERVICE PGUSER PGPORT PGOPTIONS
initdb -D "$d/data" -A trust --no-locale -E UTF8 > "$d/setup"
pg_ctl -D "$d/data" -o "-k '$d' -c listen_addresses=''" -l "$d/log" start
trap 'pg_ctl -D "$d/data" stop && python3 -c "import shutil,sys;shutil.rmtree(sys.argv[1])" "$d"' EXIT
sql=supabase/proposals/20300201090000_portali_documenti_report.sql
psql -X -v ON_ERROR_STOP=1 -f scripts/qa-portali/schema.sql -f "$sql" -f "$sql" -f scripts/qa-portali/verifiche.sql
