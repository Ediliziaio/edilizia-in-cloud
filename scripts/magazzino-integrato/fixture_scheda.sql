-- Solo per database di test vuoto. I vincoli su quantità e categoria simulano errori di scrittura.
create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql as $$select '10000000-0000-4000-8000-000000000009'::uuid$$;
create function user_can_access_company(uuid) returns boolean language sql as $$select $1=coalesce(nullif(current_setting('test.azienda',true),''),'10000000-0000-4000-8000-000000000001')::uuid$$;
create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $2<>coalesce(current_setting('test.revoca',true),'')$$;
create table profiles(id uuid,company_id uuid);
create table warehouses(id uuid,company_id uuid,is_active boolean);
insert into warehouses values ('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',true),('10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000005',true);
create table suppliers(id uuid,company_id uuid);
create table warehouse_sections(id uuid,company_id uuid,warehouse_id uuid);
create table warehouse_stock(id uuid primary key,updated_at timestamptz default now(),quantity_reserved numeric default 0,company_id uuid,warehouse_id uuid,name text,description text,quantity numeric,unita_misura text,
  unit_cost numeric,vat_rate numeric,supplier_id uuid,section_id uuid,min_stock_level integer,barcode text,internal_code text,
  tracking_mode text,requires_warranty boolean,default_warranty_months integer);
create table warehouse_movements(stock_item_id uuid,movement_type text,quantity numeric check(quantity<100),notes text,performed_by uuid,company_id uuid,warehouse_id uuid);
create table company_costs(company_id uuid,name text,cost_type text,amount numeric,vat_rate numeric,supplier_id uuid,due_date date,is_paid boolean,
  paid_date date,category text check(category <> 'rifiutato'),recurrence text);
grant usage on schema auth to authenticated;
grant select on all tables in schema public to authenticated;
grant update on warehouse_stock to authenticated;
grant insert on warehouse_stock,warehouse_movements,company_costs to authenticated;

-- Solo nel laboratorio. Le policy delle aziende reali richiedono un collaudo distinto.
alter table warehouse_stock enable row level security;
create policy isolamento on warehouse_stock for all to authenticated
  using(user_can_access_company(company_id)) with check(user_can_access_company(company_id));
alter table warehouse_movements enable row level security;
create policy isolamento on warehouse_movements for all to authenticated
  using(user_can_access_company(company_id)) with check(user_can_access_company(company_id));
alter table company_costs enable row level security;
create policy isolamento on company_costs for all to authenticated
  using(user_can_access_company(company_id)) with check(user_can_access_company(company_id));
