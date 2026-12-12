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
-- Mille anticipi parziali e uno di altra azienda. Le scritture sono riferimenti sintetici.
insert into private.compensazioni_anticipi_fornitori(company_id,costo_id,scrittura_id,data,importo)
select company_id,id,id,current_date,25 from company_costs
where id in (select md5('c'||i)::uuid from generate_series(2,1001)i) or id=md5('c10001')::uuid;
create index on private.compensazioni_anticipi_fornitori(company_id,costo_id);
create index on contabilita_scritture(storno_di) where storno_di is not null;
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
applica_migrazioni() {
  for f in supabase/migrations/2029090209[012345]000_*.sql supabase/migrations/20290902100000_rate_compensazioni.sql; do
    query -d "$1" -1 -f "$f"
  done
  query -d "$1" -c "grant select on fatture_ricevute_pagamento to authenticated"
}
applica_migrazioni postgres
query <<'SQL'
set role authenticated;
do $$begin
 assert (select count(*)=10001 from fatture_ricevute_pagamento);
 assert (select count(*)=0 from scadenzario_rate_fornitori(md5('altra')::uuid));
 assert (select count(*)=10001 and sum(residuo)=987200 and count(*) filter(where residuo=75)=1000 from scadenzario_rate_fornitori(get_my_company_id()));
 assert (select count(distinct soggetto_id)=10000 and count(*)=10002 from contabilita_identita_partite);
 assert (select count(distinct soggetto_id)=1 from contabilita_identita_partite where id in (md5('storno')::uuid,md5('c1')::uuid));
 assert not exists(select 1 from previsionale_compensazioni_anticipi(md5('altra')::uuid,current_date));
 assert not has_schema_privilege(current_user,'private','usage');
end$$;
reset role;
-- Replica i privilegi per colonna del conto senza aprire lo schema in produzione.
begin;
grant usage on schema private to authenticated;
revoke select on bank_transactions from authenticated;
grant select(id,company_id,booking_date) on bank_transactions to authenticated;
set local role authenticated;
do $$begin
 assert (select private.fornitore_residuo_rata(r)=75 from rate_fornitori r where id=md5('c2')::uuid);
 assert not exists(select from private.rate_copertura_visibile(md5('c10001')::uuid));
 assert not has_function_privilege(current_user,'private.rate_costo_copertura(uuid)','execute');
end$$;
reset role;
revoke execute on function private.fornitore_residuo_rata(public.rate_fornitori) from authenticated;
set local role authenticated;
do $$begin
 perform private.fornitore_residuo_rata(r) from rate_fornitori r where id=md5('c2')::uuid;
 raise exception 'La revoca non ha bloccato la lettura';
exception when insufficient_privilege then null;
end$$;
rollback;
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
query -f scripts/finance/anomalie.sql > "$dir/controlli"
cat "$dir/controlli"
awk -F'|' 'NF!=2 || $2!="0" {exit 1} END {if(NR!=6)exit 1}' "$dir/controlli"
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
# Incidente simulato. Dal backup anteriore alle migrazioni ripetiamo gli eventi
# due volte e confrontiamo ogni collegamento, oltre alle impronte su rate e fatture.
applica_migrazioni prima
query -d postgres -c "select company_id,transaction_id,rata_fornitore_id,fattura_ricevuta_id,matched_amount,payment_source,unmatched_at,prima_nota_id from bank_reconciliations order by transaction_id" > "$dir/eventi.attesi"
for giro in 1 2; do
  query -d prima -1 -f "$dir/replay"
  snapshot prima > "$dir/recupero.$giro"
  diff -u "$dir/dopo" "$dir/recupero.$giro"
  query -d prima -c "select company_id,transaction_id,rata_fornitore_id,fattura_ricevuta_id,matched_amount,payment_source,unmatched_at,prima_nota_id from bank_reconciliations order by transaction_id" > "$dir/eventi.$giro"
  diff -u "$dir/eventi.attesi" "$dir/eventi.$giro"
done
query -d prima <<'SQL'
set role authenticated;
do $$begin
  assert (select count(*)=10001 and sum(residuo)=975000 from scadenzario_rate_fornitori(get_my_company_id()));
  assert not exists(select 1 from scadenzario_rate_fornitori(md5('altra')::uuid));
end$$;
SQL
echo 'Ripristino iniziale, sette migrazioni e due replay verificati senza duplicare gli eventi'
# La compensazione successiva al bonifico determina la data della chiusura.
# La transazione di prova viene annullata prima del confronto degli alert.
query -d dopo <<'SQL'
begin;
update bank_transactions set booking_date=current_date-10 where company_id=get_my_company_id();
update bank_reconciliations set unmatched_at=current_date where transaction_id=md5('4')::uuid;
set constraints all immediate;
do $$begin
  assert (select stato='da_pagare' from rate_fornitori where id=get_my_company_id());
end$$;
insert into private.compensazioni_anticipi_fornitori(company_id,costo_id,scrittura_id,data,importo)
values(get_my_company_id(),get_my_company_id(),md5('compensazione tardiva')::uuid,current_date-2,3050);
do $$begin
  assert (select stato='pagata' and pagata_il=current_date-2 from rate_fornitori where id=get_my_company_id()),
    'Data di saldo diversa dalla compensazione finale';
  assert (select count(*)=1000 and bool_and(s.residuo=k.scoperto and k.scoperto=75)
    from private.compensazioni_anticipi_fornitori a
    cross join lateral private.rate_costo_copertura(a.costo_id) k
    join scadenzario_rate_fornitori(get_my_company_id()) s on s.id=k.rata_id
    where a.company_id=get_my_company_id() and a.importo=25);
end$$;
rollback;
SQL
echo 'Verificati data della compensazione e confronto puntuale su mille anticipi'
# Verifica su copia ripristinata, dopo il confronto delle impronte.
query -d dopo -f scripts/finance/storico-alert.sql > "$dir/base.json"
query -d dopo -c "insert into bank_reconciliations(id,company_id,transaction_id) values(gen_random_uuid(),get_my_company_id(),gen_random_uuid())"
query -d dopo -f scripts/finance/storico-alert.sql > "$dir/prova.json"
node scripts/finance/storico-alert.mjs "$dir/base.json" "$dir/prova.json" > "$dir/eventi.json"
node -e 'const e=require(process.argv[1]).eventi; if(e.length!==1 || e[0].tipo!=="quota_orfana" || e[0].stato!=="nuovo") process.exit(1)' "$dir/eventi.json"
echo 'Alert sintetico isolato correttamente'

# La RPC di magazzino viene eseguita solo in questo database temporaneo.
createdb deposito
query -d deposito <<'SQL'
create schema auth;
create function auth.uid() returns uuid language sql as $$select md5('operatore')::uuid$$;
create function commessa_attiva_dell_azienda(uuid,uuid) returns boolean language sql as $$select $1=md5('cantiere')::uuid and $2=md5('azienda')::uuid$$;
create table warehouse_stock(id uuid primary key,quantity int,company_id uuid,warehouse_id uuid,name text,updated_at timestamptz);
create table warehouse_movements(id uuid default gen_random_uuid(),stock_item_id uuid,movement_type text,quantity int,notes text,performed_by uuid,company_id uuid,warehouse_id uuid,order_id uuid);
insert into warehouse_stock values(md5('articolo')::uuid,10,md5('azienda')::uuid,gen_random_uuid(),'prova');
SQL
sed -n '/^create or replace function public.warehouse_movimento_rapido(/,/^\$\$;/p' supabase/migrations/20281022223000_rdo_corpo_e_arrivi_correzioni.sql | query -d deposito
cat > "$dir/scarico" <<'SQL'
begin;
do $$
begin
  perform public.warehouse_movimento_rapido(md5('articolo')::uuid,'scarico',7,null,md5('cantiere')::uuid);
  perform pg_sleep(0.2);
exception when check_violation then
  if sqlerrm not like 'Giacenza insufficiente%' then raise; end if;
end $$;
commit;
SQL
pgbench -n -d deposito -c 2 -t 1 -f "$dir/scarico"
query -d deposito <<'SQL'
do $$
declare q int;
begin
  assert (select quantity=3 from warehouse_stock);
  assert (select count(*)=1 and sum(quantity)=7 and bool_and(order_id=md5('cantiere')::uuid) from warehouse_movements);
  foreach q in array array[0,-1,null::integer] loop
    begin
      perform warehouse_movimento_rapido(md5('articolo')::uuid,'scarico',q);
      raise exception 'Quantità non valida accettata';
    exception when invalid_parameter_value then null;
    end;
  end loop;
  begin
    perform warehouse_movimento_rapido(md5('articolo')::uuid,'carico',7,null,gen_random_uuid());
    raise exception 'Commessa estranea accettata';
  exception when invalid_parameter_value then null;
  end;
  perform warehouse_movimento_rapido(md5('articolo')::uuid,'carico',2,'reso',md5('cantiere')::uuid);
  assert (select quantity=5 from warehouse_stock);
  assert (select count(*)=2 and sum(case when movement_type='carico' then quantity else -quantity end)=-5 from warehouse_movements);
end $$;
SQL
echo 'Magazzino verificato su due connessioni, quantità non valide e reso'
