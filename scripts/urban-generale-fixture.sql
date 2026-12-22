begin;
create role authenticated;
create role anon;
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql as $$select current_setting('audit.uid')::uuid$$;
create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $3=current_setting('audit.azienda')::uuid and ($2<>'can_view_order_amounts' or current_setting('audit.ricavi')::boolean)$$;
create function puo_vedere_costi(uuid,uuid) returns boolean language sql as $$select current_setting('audit.costi')::boolean$$;
create function private.rate_copertura_visibile(uuid) returns table(importo numeric,coperto numeric,data_prova date) language sql as $$ select 0,0,current_date where false $$;
create function generale_piano_incassi(uuid) returns table(fattura_id uuid,data date, importo numeric) language sql as $$select null::uuid,current_date,0 where false$$;
create function generale_piano_numeri(uuid,boolean,boolean) returns jsonb language sql as $$select '{"versione_stato":"bozza"}'::jsonb$$;
create table orders(id uuid,company_id uuid,commessa_generale_id uuid,deleted_at timestamp);
create table commesse_generali(order_id uuid,company_id uuid);
create table company_costs(id uuid,company_id uuid,order_id uuid,amount numeric,vat_rate numeric,is_paid boolean,paid_date date,allocations jsonb,purchase_order_id uuid,order_external_team_id uuid);
create table purchase_orders(id uuid,company_id uuid,order_id uuid,status text,subtotal numeric,vat_total numeric);
create table order_external_teams(id uuid,order_id uuid,is_paid boolean,paid_date date,payment_date date,total_cost numeric,vat_rate numeric);
create table order_salespeople(id uuid,order_id uuid,is_paid boolean,paid_date date,commission_amount numeric,deduction_amount numeric);
create table prima_nota_entries(company_id uuid,cost_id uuid,amount numeric,direction text,entry_date date);
create table fatture_ricevute(company_cost_id uuid,company_id uuid,imponibile_totale numeric,iva_totale numeric,tipo_documento text,aliquota_reverse_charge numeric);
create table invoices(id uuid,company_id uuid,order_id uuid,credited_invoice_id uuid,document_type text,deleted_at timestamp,status text,subtotal numeric,tax_amount numeric,total numeric);
create table unita_movimenti(id uuid,company_id uuid,unita_id uuid);
create table unita_immobiliari(id uuid,company_id uuid,order_id uuid);
create table documenti_fiscali(id uuid,company_id uuid,ordine_id uuid,deleted_at timestamp,esigibilita_iva text,imponibile_totale numeric,iva_totale numeric,importo_pagato numeric,pagato_at timestamp,sdi_stato text,stato text,tipo text,totale_documento numeric);
create table generale_fotografie(company_id uuid,generale_id uuid,mese date,versione_id uuid,versione_numero integer,versione_stato text,ricavi_previsti numeric,costi_previsti numeric,ricavi_reali numeric,costi_reali numeric,ricavi_stima numeric,costi_stima numeric,capitale_massimo_previsto numeric,capitale_investito numeric,origine text,updated_at timestamp,unique(generale_id,mese));
\i supabase/migrations/20291224170000_generale_accessi.sql
\i supabase/migrations/20291224171000_generale_foto.sql
insert into orders select gen_random_uuid(),gen_random_uuid(),null,null from generate_series(1,2);
insert into commesse_generali select id,company_id from orders;
insert into company_costs select gen_random_uuid(),company_id,id,1000,22,false,null,null,null,null from orders;
insert into prima_nota_entries select company_id,id,610,'uscita',current_date from company_costs;
insert into documenti_fiscali select gen_random_uuid(),company_id,id,null,null,100,22,122,now(),null,'emessa','fattura',122 from orders;
do $$declare g uuid;begin select id into g from orders limit 1;
assert generale_piano_fotografa(g,'2028-02-29','manuale');
assert not generale_piano_fotografa(g,'2028-02-29','automatica');
assert (select count(*)=1 and min(origine)='manuale' from generale_fotografie);
end$$;
grant usage on schema private to authenticated;
grant select on orders to authenticated;
grant execute on function private.generale_piano_pagamenti(uuid,boolean,boolean), private.generale_piano_iva(uuid,boolean,boolean) to authenticated;
set local role authenticated;
do $$declare g uuid; a uuid; i int;begin
select id,company_id into g,a from orders limit 1;
perform set_config('audit.azienda',a::text,true);
for i in 0..3 loop
perform set_config('audit.uid',gen_random_uuid()::text,true);
perform set_config('audit.costi',(i%2=1)::text,true);
perform set_config('audit.ricavi',(i>1)::text,true);
assert (select count(*)=i%2+i/2 from private.generale_piano_pagamenti(g,true,true));
assert (select count(*)=i%2+i/2 from private.generale_piano_iva(g,true,true));
assert not exists(select from private.generale_piano_pagamenti((select id from orders where company_id<>a),true,true));
assert not exists(select from private.generale_piano_iva((select id from orders where company_id<>a),true,true));
end loop;
assert (select sum(importo)=500 from private.generale_piano_pagamenti(g,true,false));
end$$;
reset role;
create schema cron;
create table cron.prova(nome text primary key, orario text, comando text);
create function cron.schedule(text,text,text) returns void language sql as $$
 insert into cron.prova values ($1,$2,$3) on conflict(nome) do update set orario=excluded.orario, comando=excluded.comando
$$;
\i supabase/migrations/20291224172000_generale_scadenza_utile.sql
\i supabase/migrations/20291224172000_generale_scadenza_utile.sql
do $$
begin
 if (select count(*) from cron.prova) <> 1 or exists (
   select 1 from generate_series(date '2024-01-01',date '2027-12-31',interval '1 day') as d
   where private.generale_giorno_utile(d::date) group by date_trunc('month',d) having count(*) <> 1
 ) or (select count(*) from generate_series(date '2024-01-01',date '2027-12-31',interval '1 day') as d where private.generale_giorno_utile(d::date)) <> 48
 or not private.generale_giorno_utile('2024-02-29') or not private.generale_giorno_utile('2025-02-28')
 or private.generale_giorno_utile('2026-12-31') then raise exception 'Calendario mensile errato'; end if;
end $$;
rollback;
