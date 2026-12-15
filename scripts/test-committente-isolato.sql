-- Solo cluster temporaneo vuoto. Le dipendenze simulate servono per testare gli aggregati.
begin;
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as 'select null::uuid';
create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as 'select true';
create function utente_super_admin() returns boolean language sql as 'select false';
create function aziende_con_uno_dei_permessi(text[]) returns uuid[] language sql as 'select array[]::uuid[]';
create table orders(id uuid,customer_id uuid,company_id uuid,deleted_at date);
create table appalto_rendiconto_righe(order_id uuid,importo numeric,stato text);
create table appalto_sal(company_id uuid,committente_id uuid,stato text,netto numeric,ritenuta numeric,order_id uuid,numero int,inviato_at timestamptz,documento_fiscale_id uuid);
create table documenti_fiscali(company_id uuid,id uuid,anagrafica_id uuid,tipo text,stato text,totale_documento numeric,importo_pagato numeric,documento_correlato_id uuid,totale_da_pagare numeric,data_scadenza date,deleted_at date,sdi_stato text);
create table anagrafiche_native(id uuid,cliente_id uuid);
create table scadenze(amount numeric,paid_amount numeric,due_date date,company_id uuid,notes text,status text);
\ir ../supabase/migrations/20291215123000_committente_sal_incassato.sql
do $$
declare a uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); r jsonb;
begin
 r:=scheda_committente_numeri(c,a);
 assert r @> '{"sal_fatturati":null,"da_fatturare":0}',r::text;
 insert into appalto_sal(company_id,committente_id,stato,netto,documento_fiscale_id) values
 (a,c,'fatturato',40,f),(a,c,'fatturato',60,f),(a,c,'inviato',25,null),(a,c,'bozza',200,null);
 insert into anagrafiche_native values(c,c);
 insert into documenti_fiscali values
 (gen_random_uuid(),gen_random_uuid(),c,'nota_credito','emessa',10,0,f),
 (a,f,c,'fattura','emessa',100,30,null),
 (a,gen_random_uuid(),c,'nota_credito','emessa',10,0,f),
 (a,gen_random_uuid(),c,'fattura','pagata',50,50,null),
 (a,gen_random_uuid(),c,'fattura','bozza',80,80,null),
 (gen_random_uuid(),gen_random_uuid(),c,'fattura','pagata',100,100,null);
 r:=scheda_committente_numeri(c,a);
 assert r @> '{"incassato":null,"da_incassare":null,"sal_fatturati":100,"da_fatturare":25}',r::text;
 create or replace function aziende_con_uno_dei_permessi(text[]) returns uuid[] language sql as 'select array[company_id] from appalto_sal limit 1';
 r:=scheda_committente_numeri(c,a);
 assert r @> '{"incassato":80,"da_incassare":60}',r::text;
 insert into scadenze values(30,10,current_date-2,a,'[DOC:'||f||']','aperta');
 r:=scheda_committente_numeri(c,a);
 assert r @> '{"scaduto":20,"incassato":80,"da_incassare":60}',r::text;
 raise notice 'OK %',r;
end $$;
rollback;
