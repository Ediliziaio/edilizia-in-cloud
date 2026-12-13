#!/usr/bin/env bash
# PostgreSQL 17 effimero, rete disabilitata, nessun bind mount o credenziale.
set -euo pipefail
{
cat <<'INIT'
set -eu
export PGHOST=/tmp PGDATABASE=postgres PGPORT=55476
dir=$(mktemp -d)
initdb -D "$dir/data" -A trust --no-locale -E UTF8 >/dev/null
pg_ctl -D "$dir/data" -l "$dir/log" -o "-h '' -p 55476 -k /tmp" start || { cat "$dir/log"; exit 1; }
trap 'pg_ctl -D "$dir/data" stop -m fast' EXIT
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
INIT
for file in src/test/fixtures/programmazioneIncarichi.sql supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql src/test/fixtures/programmazioneIncarichiSeed.sql supabase/migrations/*_programmazione_operativa.sql; do
 cat "$file"
 echo
done
cat <<'CHECK'
SQL
a=a0000000-0000-4000-a000-000000000001
psql -Xq -v ON_ERROR_STOP=1 -c "insert into private.programmazione_opzioni(company_id,autore,origine,vista,disponibile,attiva) values('$a','$a','manuale','note',true,true)"
common="set role authenticated;set test.company='$a';set test.actor='a0000000-0000-4000-a000-000000000002';"
psql -Xq -v ON_ERROR_STOP=1 > "$dir/primo" <<SQL1 &
$common
begin;
select public.programmazione_nota('$a','2026-12-14','Primo',0);
\! touch "$dir/lock"
select pg_sleep(2);
commit;
SQL1
pid=$!
for i in $(seq 1 100); do test ! -f "$dir/lock" || break; sleep .05; done
test -f "$dir/lock"
if psql -Xq -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "$common select public.programmazione_nota('$a','2026-12-14','Secondo',0);" >"$dir/secondo" 2>&1; then exit 1;fi
wait "$pid"
grep PT409 "$dir/secondo"
test "$(psql -XqAt -c "select testo from private.programmazione_appunti")" = Primo
echo "Due sessioni, una versione salvata"
CHECK
} | docker run --pull=never --rm -i --network none --user postgres --entrypoint /bin/bash public.ecr.aws/supabase/postgres:17.11.0.018 -s
