#!/usr/bin/env bash
# PostgreSQL temporaneo su socket privato. Non legge la configurazione Supabase.
set -euo pipefail
cd "$(dirname "$0")/../.."
d=$(mktemp -d /tmp/eic-listini.XXXXXX)
trap 'pg_ctl -D "$d/db" -m fast stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
initdb -D "$d/db" -A trust -U postgres --no-locale -E UTF8 >/dev/null
pg_ctl -D "$d/db" -o "-k $d -c listen_addresses=''" -l "$d/log" start >/dev/null
sql() { psql -X -qAt -h "$d" -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
sql <<'SQL'
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $1=$3$$;
create function puo_vedere_costi(uuid,uuid) returns boolean language sql as $$select $1=$2$$;
create table subappaltatori(id uuid primary key, company_id uuid, ragione_sociale text);
create table external_teams(id uuid, company_id uuid, subappaltatore_id uuid, is_active boolean, created_at timestamptz);
create table tariffe_aziendali(id uuid primary key, company_id uuid, tipo text, nome text, codice text, unita text, unita_fatturazione text, prezzo_costo numeric, costo_interno numeric, costo_default numeric, prezzo_vendita numeric, custom_field_values jsonb, subappaltatore_id uuid, external_team_id uuid);
create table tariffa_costi_varianti(id uuid primary key default gen_random_uuid(), company_id uuid, tariffa_id uuid references tariffe_aziendali, nome text, descrizione text, modalita_contabile text, external_team_id uuid, subappaltatore_id uuid, costo numeric, valid_from date, valid_to date, is_default boolean, attivo boolean default true, sort_order int default 0, created_at timestamptz default now());
create table orders(id uuid,company_id uuid,status text);
create table order_external_teams(phase_id uuid, external_team_id uuid, order_id uuid, costo_origine text);
insert into subappaltatori values ('00000000-0000-0000-0000-000000000002',auth.uid(),'Beta'),('00000000-0000-0000-0000-000000000003',gen_random_uuid(),'Altra');
insert into tariffe_aziendali(id,company_id) values ('00000000-0000-0000-0000-000000000004',auth.uid());
\i supabase/migrations/20291213110000_listino_ditta_atomico.sql
\i supabase/migrations/20300201180000_listino_ditta_importi_distinti.sql
grant usage on schema auth to authenticated;
grant select,insert,update,delete on all tables in schema public to authenticated;
alter table tariffe_aziendali enable row level security;
create policy azienda on tariffe_aziendali to authenticated using (company_id=auth.uid());
alter table tariffa_costi_varianti enable row level security;
create policy azienda on tariffa_costi_varianti to authenticated using (company_id=auth.uid());
SQL
save() {
  sql -c "set role authenticated; begin; select listino_ditta_salva('00000000-0000-0000-0000-00000000000${3:-2}','$1','$2'); select pg_sleep(${4:-0}); commit;"
}
t=00000000-0000-0000-0000-000000000004
r="{\"tariffa_id\":\"$t\",\"costo\":25,\"atteso\":null}"
new='{"tariffa_id":"00000000-0000-0000-0000-000000000005","nuova":{"nome":"Posa","unita":"mq","unita_fatturazione":"mq","codice":"P1"},"costo":18}'
fails() { if save "$@" >"$d/out" 2>&1; then exit 1; fi; grep -q "$expected" "$d/out" || { cat "$d/out"; exit 1; }; }
expected="permessi" fails 2026-01-01 "[$r]" 3
expected="Due prezzi" fails 2026-01-01 "[$r,$r]"
expected="Costo mancante" fails 2026-01-01 "[$new,{\"tariffa_id\":\"$t\"}]"
test "$(sql -c 'select count(*) from tariffe_aziendali')" = 1
save 2026-01-01 "[$r]" 2 0.6 &
pid=$!
for i in {1..100}; do test "$(sql -c "select count(*) from pg_locks where locktype='advisory'")" = 1 && break; sleep .01; done
expected="prezzo è cambiato" fails 2026-01-01 "[$r]"
wait "$pid"
save 2026-03-01 "[$new,{\"tariffa_id\":\"$t\",\"costo\":28}]"
test "$(sql -c "select string_agg(costo::text,',' order by valid_from) from tariffa_costi_varianti where tariffa_id='$t'")" = 25,28
test "$(sql -c "select valid_to from tariffa_costi_varianti where costo=25")" = 2026-02-28
test "$(sql -c "select costo from tariffa_costi_varianti v join tariffe_aziendali t on t.id=v.tariffa_id where t.codice='P1'")" = 18
test "$(sql -c "select costo_interno is null and prezzo_vendita is null from tariffe_aziendali where codice='P1'")" = t
sql -c "create policy blocca on tariffa_costi_varianti as restrictive for update to authenticated using (false)"
expected="non autorizzata" fails 2026-03-01 "[{\"tariffa_id\":\"$t\",\"costo\":29}]"
sql -c "drop policy blocca on tariffa_costi_varianti"
save 2026-03-01 "[{\"tariffa_id\":\"$t\",\"costo\":null}]"
test "$(sql -c "select count(*) from tariffa_costi_varianti where costo=28 and not attivo")" = 1
echo 'OK permessi, doppioni, rollback, concorrenza, storico e import'
if [[ "${1:-}" = "--browser" ]]; then
  sql <<'SQL'
update tariffe_aziendali set nome='Posa pavimento in gres porcellanato', codice='PAV.01', unita='mq', costo_interno=24, prezzo_vendita=42 where nome is null;
update tariffe_aziendali set nome='Posa battiscopa in ceramica', codice='PAV.02', costo_interno=16, prezzo_vendita=17 where codice='P1';
insert into tariffe_aziendali(id,company_id,nome,codice,unita,costo_interno,prezzo_vendita)
values (gen_random_uuid(),auth.uid(),'Rimozione pavimento esistente','DEM.01','mq',10,18),
       (gen_random_uuid(),auth.uid(),'Demolizione tramezzi in laterizio','DEM.02','mq',21,36),
       (gen_random_uuid(),auth.uid(),'Posa rivestimento bagno','PAV.03','mq',26,48);
insert into tariffa_costi_varianti(company_id,tariffa_id,subappaltatore_id,nome,costo,valid_from)
select company_id,id,'00000000-0000-0000-0000-000000000002','Beta',costo_interno-2,'2026-03-01'
from tariffe_aziendali where codice in ('DEM.01','DEM.02');
SQL
  node scripts/prove-db/listino-ditta-browser.mjs "$d"
fi

# Verifica con i corpi SQL reali e una transazione separata dal collaudo browser.
{
cat <<'SQL'
begin;
alter table order_external_teams add column id uuid default gen_random_uuid(), add column cost_preventivo numeric, add column vat_rate numeric default 0;
create table order_work_phases(id uuid, order_id uuid);
create table order_work_phase_voci(phase_id uuid, tariffa_id uuid, quantita numeric, costo_manodopera numeric);
grant select,insert on order_work_phases,order_work_phase_voci to authenticated;
SQL
base=supabase/migrations/20290213200000_listino_ditta_revisione.sql
sed -n '/^create or replace function public.ditte_ricalcola_previsto(/,/^grant execute on function public.ditte_ricalcola_previsto(/p' "$base"
sed -n '/^create or replace function public.listino_ditta_ricalcola_previsto(/,/^grant execute on function public.listino_ditta_ricalcola_previsto(/p' "$base"
cat <<'SQL'
set local role authenticated;
do $$
declare
  d uuid := '00000000-0000-0000-0000-000000000002';
  team uuid := gen_random_uuid();
  voce uuid := gen_random_uuid();
  o uuid;
  f uuid;
  oggi date := (now() at time zone 'Europe/Rome')::date;
  prezzi numeric[];
begin
  insert into external_teams values(team,auth.uid(),d,true,now());
  insert into tariffe_aziendali(id,company_id,nome,prezzo_vendita,costo_interno) values(voce,auth.uid(),'Posa di prova',35,20);
  for i in 1..3 loop
    o := gen_random_uuid(); f := gen_random_uuid();
    insert into orders values(o,auth.uid(),case when i=3 then 'completed' else 'open' end);
    insert into order_work_phases values(f,o);
    insert into order_work_phase_voci values(f,voce,10,20);
    insert into order_external_teams(phase_id,external_team_id,order_id,costo_origine,cost_preventivo)
      values(f,team,o,case when i=2 then 'manuale' else 'preventivo' end,200+i);
  end loop;
  perform public.listino_ditta_salva(d,oggi,jsonb_build_array(jsonb_build_object('tariffa_id',voce,'costo',14.50)));
  perform public.listino_ditta_salva(d,oggi+1,jsonb_build_array(jsonb_build_object('tariffa_id',voce,'costo',18)));
  select array_agg(cost_preventivo order by cost_preventivo) into prezzi from order_external_teams;
  if prezzi is distinct from array[145,202,203]::numeric[] then raise exception 'Previsti inattesi %',prezzi; end if;
  if not exists(select from tariffe_aziendali where id=voce and prezzo_vendita=35 and costo_interno=20) then
    raise exception 'Alterata tariffa aziendale';
  end if;
end $$;
rollback;
SQL
} | sql
echo 'OK commessa aperta, costo manuale, commessa chiusa, prezzo futuro, vendita e costo aziendale'

# Controllo dei ricavi. Solo registro e guardia di lettura della migrazione,
# su tabelle ridotte nel medesimo cluster usa e getta.
registro=supabase/migrations/20290803092100_fattura_collisioni_da_verificare.sql
{
  cat <<'SQL'
create schema private;
create schema fatture_verifica_accesso;
create table invoices(id uuid primary key default gen_random_uuid(), company_id uuid default auth.uid(), invoice_number text, issue_date date default '2026-03-01', document_type text default 'invoice', status text default 'sent', deleted_at timestamptz);
create table documenti_fiscali(id uuid primary key default gen_random_uuid(), company_id uuid default auth.uid(), numero text, anno integer, data_emissione date default '2026-03-01', tipo text default 'fattura', serie text, stato text default 'emessa', sdi_stato text, deleted_at timestamptz);
create table iva_protocolli(company_id uuid, documento_id uuid, lato text, annullato_il timestamptz);
SQL
  sed '/^create function private.fattura_collisioni_verifica_riepilogo/,$d' "$registro"
  sed -n '/^create view private.fattura_collisioni_pendenti as/,/^grant execute on function private.fattura_collisioni_riga_leggibile/p' "$registro"
  cat <<'SQL'
do $$
declare
  doc uuid;
  copia uuid;
begin
  insert into documenti_fiscali(numero) values ('A-123') returning id into doc;
  insert into invoices(invoice_number, company_id) values ('A-123', gen_random_uuid());
  insert into invoices(invoice_number, document_type) values ('A-123','credit_note');
  insert into invoices(invoice_number, status) values (' a-123 ','draft') returning id into copia;
  if exists(select from private.fattura_collisioni_pendenti) then raise exception 'Falso positivo'; end if;
  update invoices set status='sent' where id=copia;
  if (select count(*) from private.fattura_collisioni_pendenti) <> 1 then raise exception 'Manca collisione'; end if;
  begin
    perform private.fattura_collisioni_riga_leggibile(auth.uid(),'documenti_fiscali',doc);
    raise exception 'Il totale non è stato bloccato' using errcode='23514';
  exception when sqlstate 'P0001' then
    if sqlerrm not like 'Documenti potenzialmente sovrapposti%' then raise; end if;
  end;
  update invoices set status='cancelled' where id=copia;
  perform private.fattura_collisioni_riga_leggibile(auth.uid(),'documenti_fiscali',doc);
  update invoices set status='sent' where id=copia;
  update documenti_fiscali set sdi_stato=' NS ' where id=doc;
  if exists(select from private.fattura_collisioni_pendenti) then raise exception 'Scarto ancora presente'; end if;
  update documenti_fiscali set sdi_stato=null where id=doc;
  delete from invoices where id=copia;
  if exists(select from private.fattura_collisioni_pendenti) then raise exception 'Collisione orfana'; end if;
end $$;
rollback;
SQL
} | sql
echo 'OK collisioni ricavi tra fatture native e importate, aziende, note, bozze, annullamento e scarto'

# La migrazione pendente delle quote deve conservare i due percorsi di accesso.
# Si collauda la sostituzione del corpo, senza invocare fatture nelle tabelle ridotte.
quote=supabase/migrations/20290901870000_ripartizione_netto_nota_credito.sql
precedente=supabase/migrations/20281201100000_super_admin_dentro_registra_i_costi.sql
{
  echo 'begin;'
  sed -n '/^create or replace function public.fattura_collega_commesse(/,/^\$function\$;/p' "$precedente"
  cat "$quote" "$quote"
  cat <<'SQL'
do $$ begin
  if not exists(select from pg_proc where proname='fattura_collega_commesse' and prosecdef and position('v_note_collegate' in prosrc)>0)
  then raise exception 'Manca il corpo aggiornato sulla funzione nativa'; end if;
end $$;
rollback;
begin;
create table private.commercial_rpc_versions(signature text, implementation text, original_definition text);
insert into private.commercial_rpc_versions values ('fattura_collega_commesse(uuid,jsonb,numeric,jsonb)','conditional_invoker','prima');
SQL
  for modo in raw rls; do
    sed -n '/^create or replace function public.fattura_collega_commesse(/,/^\$function\$;/p' "$precedente" |
      sed "s/public.fattura_collega_commesse/private.commercial_${modo}_rpc_731/"
  done
  cat <<'SQL'
alter function private.commercial_rls_rpc_731(uuid,jsonb,numeric,jsonb) security invoker;
create function public.commercial_guard_rpc_731(uuid,jsonb,numeric,jsonb) returns jsonb language sql security definer set search_path='' as $$
  select private.commercial_raw_rpc_731($1,$2,$3,$4)
$$;
create function public.fattura_collega_commesse(uuid,jsonb,numeric,jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if private.commercial_rpc_restricted(null::uuid,array[$1]) then
    return private.commercial_rls_rpc_731($1,$2,$3,$4);
  end if;
  return public.commercial_guard_rpc_731($1,$2,$3,$4);
end $$;
revoke all on function public.fattura_collega_commesse(uuid,jsonb,numeric,jsonb) from public;
grant execute on function public.fattura_collega_commesse(uuid,jsonb,numeric,jsonb) to authenticated;
create temporary table prima as select to_jsonb(p) as stato from pg_proc p where proname='fattura_collega_commesse';
SQL
  cat "$quote" "$quote"
  cat <<'SQL'
do $$ begin
  if (select to_jsonb(p) from pg_proc p where proname='fattura_collega_commesse') is distinct from (select stato from prima)
    or (select count(*) from pg_proc where proname in ('commercial_rls_rpc_731','commercial_raw_rpc_731') and position('v_note_collegate' in prosrc)>0)<>2
    or not exists(select from private.commercial_rpc_versions where original_definition='prima')
  then raise exception 'Alterazione dei permessi o aggiornamento incompleto'; end if;
end $$;
rollback;
SQL
} | sql
echo 'OK aggiornamento quote ripetibile, funzione pubblica, privilegi e registro'
