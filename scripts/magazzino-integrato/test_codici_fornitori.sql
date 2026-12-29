-- Solo su database temporaneo vuoto dalla radice del progetto con psql -X -1 -v ON_ERROR_STOP=1.
create role authenticated;
create role anon;
create role service_role;
create schema auth;
create schema private;
create function private.authorization_magazzino_assert(uuid,text) returns void language plpgsql as $$
begin assert $2='can_view_warehouse.6'; end $$;
create function private.authorization_articoli_assert(uuid,int) returns void language plpgsql as $$
begin assert $2=2; if current_setting('test.deny',true)='yes' then raise insufficient_privilege; end if; end $$;
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $3='00000000-0000-0000-0000-000000000001' and ($2='can_view_warehouse' or current_setting('test.edit')='yes')$$;
create function e_super_admin_dentro(uuid) returns boolean language sql as $$select false$$;
create function ddt_unita(text) returns text language sql as $$select $1$$;
create table companies(id uuid primary key);
create table suppliers(id uuid primary key, company_id uuid);
create table warehouse_stock(id uuid primary key,company_id uuid,warehouse_id uuid,tracking_mode text,unita_misura text,quantity numeric,quantity_reserved numeric,unit_cost numeric,internal_code text,barcode text,supplier_id uuid,name text);
grant select on warehouse_stock,suppliers to authenticated;
grant usage on schema auth to authenticated;
\i supabase/migrations/20290820220000_magazzino_unisci_articoli.sql
\i supabase/migrations/20291213152000_fusione_articoli_valore.sql
\i supabase/migrations/20300201191000_magazzino_codici_fornitori.sql
insert into companies values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into suppliers select id,id from companies;
insert into warehouse_stock(id,company_id,supplier_id,quantity,internal_code) select gen_random_uuid(),id,id,2,v from companies cross join (values('A'),('B')) x(v);
set role authenticated;
set test.edit='yes';
do $test$
declare co uuid:='00000000-0000-0000-0000-000000000001'; a uuid; b uuid;
begin
select id into a from warehouse_stock where company_id=co and internal_code='A';
select id into b from warehouse_stock where company_id=co and internal_code='B';
begin perform magazzino_unisci_articoli(a,array[b]); raise exception 'fusione non protetta'; exception when sqlstate 'PT409' then null; end;
begin insert into warehouse_supplier_codes(company_id,supplier_id,stock_id,code) select co,id,a,'X' from suppliers where id<>co; raise exception 'accesso errato'; exception when insufficient_privilege then null; end;
insert into warehouse_supplier_codes(company_id,supplier_id,stock_id,code) values(co,co,b,'B');
begin insert into warehouse_supplier_codes(company_id,supplier_id,stock_id,code) values(co,co,a,'b'); raise exception 'duplicato'; exception when unique_violation then null; end;
perform magazzino_unisci_articoli(a,array[b]);
assert exists(select from warehouse_supplier_codes where stock_id=a and code='B');
assert (select quantity from warehouse_stock where id=a)=4;
set test.deny='yes';
begin delete from warehouse_supplier_codes; raise exception 'permesso ignorato'; exception when insufficient_privilege then null; end;
set test.deny='no';
set test.edit='no';
delete from warehouse_supplier_codes;
assert exists(select from warehouse_supplier_codes);
end $test$;
