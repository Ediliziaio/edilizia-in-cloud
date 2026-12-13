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
createdb giornate
export PGDATABASE=giornate
# Il secondo database usa la funzione di salvataggio nativa con le ACL della fixture.
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
CHECK
for file in src/test/fixtures/programmazioneGiorniAtomici.sql supabase/migrations/20290724103600_programmazione_fasi_assistenza.sql; do
 sed "s@create role anon; create role authenticated;@@" "$file"
 echo
done
cat <<'CHECK'
SQL
azienda=00000000-0000-4000-a000-000000000010
primo=00000000-0000-4000-a000-000000000099
secondo=00000000-0000-4000-a000-000000000098
psql -Xq -v ON_ERROR_STOP=1 > "$dir/utente1" <<SQL1 &
set role authenticated;
set "test.user"='$primo';
begin;
select public.programmazione_salva('$azienda','2026-12-14','[{"tipo":"altro","titolo":"Deposito"}]',0,true);
\! touch "$dir/giornata"
select pg_sleep(2);
commit;
SQL1
pid=$!
for i in $(seq 1 200); do test ! -f "$dir/giornata" || break; sleep .05; done
test -f "$dir/giornata"
if psql -Xq -v ON_ERROR_STOP=1 -v VERBOSITY=verbose > "$dir/utente2" 2>&1 <<SQL2
set role authenticated;
set "test.user"='$secondo';
select public.programmazione_salva('$azienda','2026-12-14','[]',0,true);
SQL2
then exit 1;fi
wait "$pid"
grep PT409 "$dir/utente2" || { cat "$dir/utente2"; exit 1; }
test "$(psql -XqAt -c "select titolo from public.programmazione_interventi")" = Deposito
test "$(psql -XqAt -c "select versione from public.programmazione_giornate")" = 1
echo "Due utenti, giornata conservata"

CHECK
} | docker run --pull=never --rm -i --network none --user postgres --entrypoint /bin/bash public.ecr.aws/supabase/postgres:17.11.0.018 -s
