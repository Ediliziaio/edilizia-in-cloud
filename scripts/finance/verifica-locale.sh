#!/bin/bash
# Istanza nuova, socket privato, nessuna connessione TCP o credenziale di progetto.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="$(pg_config --bindir):$PATH"
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS PGUSER PGPASSWORD PGPORT
umask 077
dir=$(mktemp -d /tmp/eic-finanza.XXXXXXXX)
export PGHOST="$dir" PGDATABASE=postgres LC_ALL=C
initdb -D "$dir/db" -A trust -E UTF8 >/dev/null
pg_ctl -D "$dir/db" -o "-k $dir -h ''" -l "$dir/server.log" start
trap 'pg_ctl -D "$dir/db" stop -m fast' EXIT
echo "$dir"
query() { psql -X -v ON_ERROR_STOP=1 -qAt "$@"; }
query -f scripts/finance/fixture.sql
query <<'SQL'
insert into company_costs(id,company_id) select md5('c'||i)::uuid,case when i<=10000 then get_my_company_id() else md5('altra')::uuid end from generate_series(1,20000)i;
insert into fatture_ricevute(id,company_id,company_cost_id,fornitore_id,cedente_ragione_sociale)
select id,company_id,id,id,'Omonimo' from company_costs where id<>get_my_company_id();
insert into rate_fornitori(id,company_id,company_cost_id,fattura_ricevuta_id,numero,importo,scadenza,stato)
select id,company_id,id,id,1,100,current_date,'da_pagare' from company_costs where id<>get_my_company_id();
insert into contabilita_scritture select company_id,2026,id,null,'fattura_ricevuta',id from fatture_ricevute;
insert into contabilita_scritture select company_id,2026,md5('storno')::uuid,id,'storno',null from fatture_ricevute where id=md5('c1')::uuid;
insert into contabilita_conti select distinct company_id,company_id from company_costs;
insert into contabilita_righe select company_id,id,company_id,d,a from contabilita_scritture cross join (values(100,0),(0,100)) v(d,a);
create index on rate_fornitori(company_cost_id);
create index on rate_fornitori(fattura_ricevuta_id);
create index on prima_nota_entries(cost_id);
create index on bank_reconciliations(rata_fornitore_id);
create unique index prova_idempotenza on bank_reconciliations(transaction_id,rata_fornitore_id);
grant usage on schema auth to authenticated;
grant select on all tables in schema public to authenticated;
do $$declare t text; begin
 foreach t in array array['company_costs','rate_fornitori','fatture_ricevute','contabilita_scritture'] loop
 execute format('alter table %I enable row level security',t);
 execute format('create policy lettura on %I for select to authenticated using(company_id=get_my_company_id())',t);
 end loop;
end$$;
analyze;
SQL
snapshot() {
 query -d "$1" -c "select count(*),sum(importo),md5(string_agg(to_jsonb(r)::text,',' order by id)) from rate_fornitori r; select count(*),md5(string_agg(to_jsonb(f)::text,',' order by id)) from fatture_ricevute f; select count(*),sum(matched_amount) from bank_reconciliations"
}
snapshot postgres > "$dir/prima"
pg_dump -Fc -f "$dir/prima.dump"
for f in supabase/migrations/2029090209[012345]000_*.sql; do query -1 -f "$f"; done
query <<'SQL'
grant select on fatture_ricevute_pagamento to authenticated;
set role authenticated;
do $$begin
 assert (select count(*)=10001 from fatture_ricevute_pagamento);
 assert (select count(*)=0 from scadenzario_rate_fornitori(md5('altra')::uuid));
 assert (select count(*)=10001 and sum(residuo)=1012200 from scadenzario_rate_fornitori(get_my_company_id()));
 assert (select count(distinct soggetto_id)=10000 and count(*)=10002 from contabilita_identita_partite);
 assert (select count(distinct soggetto_id)=1 from contabilita_identita_partite where id in (md5('storno')::uuid,md5('c1')::uuid));
 assert not has_schema_privilege(current_user,'private','usage');
end$$;
SQL
cat > "$dir/replay" <<'SQL'
insert into bank_reconciliations
 select company_id,md5(i::text)::uuid,id,id,3050,'{"tipo":"quota_fornitore"}',null,null
 from rate_fornitori cross join generate_series(1,4)i where id=get_my_company_id()
 order by i on conflict do nothing;
SQL
pgbench -n -c 6 -t 3 -f "$dir/replay"
query <<'SQL'
do $$begin
 assert (select count(*)=4 and sum(matched_amount)=12200 from bank_reconciliations);
 assert (select stato='pagata' from rate_fornitori where id=get_my_company_id());
end$$;
SQL
echo 'select sum(residuo) from scadenzario_rate_fornitori(get_my_company_id());' > "$dir/leggi"
pgbench -n -c 4 -t 15 -f "$dir/leggi" -l --log-prefix="$dir/tempo"
awk '{print $3}' "$dir"/tempo.* | sort -n | awk 'NR==57 {print "p95 ms", $1/1000} END {if(NR!=60) exit 1}'
query -f scripts/finance/anomalie.sql
snapshot postgres > "$dir/dopo"
pg_dump -Fc -f "$dir/dopo.dump"
for fase in prima dopo; do
 createdb "$fase"
 pg_restore -e -d "$fase" "$dir/$fase.dump"
 snapshot "$fase" > "$dir/$fase.verifica"
 diff -u "$dir/$fase" "$dir/$fase.verifica"
done
query -d prima -c "select 1/((to_regprocedure('private.rate_costo_copertura(uuid)') is null)::int)"
query -d dopo -c "select 1/((not has_function_privilege('authenticated','private.rate_costo_copertura(uuid)','execute'))::int)"
echo 'Verificati ripristino e ritorno alla versione iniziale'
