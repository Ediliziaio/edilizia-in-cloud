create role authenticated;create role anon;create schema auth;create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-a000-000000000001'::uuid$$;grant usage on schema auth to authenticated;
 create table orders(id uuid primary key,company_id uuid);create table suppliers(id uuid primary key,company_id uuid);create table order_items(id uuid primary key,order_id uuid);
 create table purchase_orders(id uuid primary key default gen_random_uuid(),company_id uuid,order_id uuid,supplier_id uuid,created_by uuid,status text,oda_number text,origine text,expected_delivery_date date,supplier_reference text,payment_terms text,payment_method text,notes text,attachment_url text);
 create table purchase_order_items(id uuid primary key default gen_random_uuid(),company_id uuid,purchase_order_id uuid references purchase_orders(id),order_item_id uuid,sku text,description text check(description <> 'FAIL'),quantity numeric,unit_of_measure text,unit_price numeric,price_pending boolean,vat_rate numeric,discount_percent numeric,discount_fixed numeric default 0,discount_excluded boolean default false,sort_order integer);
 create table order_attachments(order_id uuid,access_scope text,file_name text,file_url text,file_type text,file_size bigint,uploaded_by uuid,visible_to_customer boolean);
 grant select,insert,update on all tables in schema public to authenticated;
 alter table orders enable row level security;create policy tenant on orders to authenticated using(company_id='00000000-0000-4000-a000-000000000001');
 alter table suppliers enable row level security;create policy tenant on suppliers to authenticated using(company_id='00000000-0000-4000-a000-000000000001');
 alter table order_items enable row level security;create policy tenant on order_items to authenticated using(exists(select 1 from orders where orders.id=order_id));
 alter table purchase_orders enable row level security;create policy tenant on purchase_orders to authenticated using(company_id='00000000-0000-4000-a000-000000000001') with check(company_id='00000000-0000-4000-a000-000000000001');
 alter table purchase_order_items enable row level security;create policy tenant on purchase_order_items to authenticated using(company_id='00000000-0000-4000-a000-000000000001') with check(company_id='00000000-0000-4000-a000-000000000001');
 alter table order_attachments enable row level security;create policy tenant on order_attachments to authenticated using(exists(select 1 from orders where orders.id=order_id)) with check(exists(select 1 from orders where orders.id=order_id));
create function public.user_can_access_company(c uuid) returns boolean language sql as $$select c='00000000-0000-4000-a000-000000000001'::uuid$$;
create function public.utente_bloccato() returns boolean language sql as $$select false$$;
create function public.utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
create function public.utente_sola_lettura(c uuid) returns boolean language sql as $$select coalesce(current_setting('qa.readonly',true)='true',false)$$;
create function public.has_permission_for_company(a uuid,p text,c uuid) returns boolean language sql as $$select c='00000000-0000-4000-a000-000000000001'::uuid and current_setting('qa.purchasing',true) IS DISTINCT FROM 'false'$$;
create function public.commercial_document_access(c uuid,t text,id uuid,a text) returns boolean language sql as $$select current_setting('qa.commercial',true) IS DISTINCT FROM 'false'$$;

-- Proiezione sintetica: RLS tenant e revoca indipendente della visibilità ufficio.
create view public.orders_visibili with(security_invoker=true,security_barrier=true)as
 select id,company_id from public.orders where current_setting('qa.order_visible',true)is distinct from 'false';
grant select on public.orders_visibili to authenticated;
