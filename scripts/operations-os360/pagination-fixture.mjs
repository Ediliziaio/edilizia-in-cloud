export const demoCompany='d2000000-0000-4000-a000-000000000002';
export const demoUser='d2000000-0000-4000-a000-000000000010';
export function paginationFixtureSql(count=120) { return `
create schema if not exists auth;
do $$begin if not exists(select from pg_roles where rolname='authenticated')then create role authenticated;end if;if not exists(select from pg_roles where rolname='anon')then create role anon;end if;end$$;
create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
create function public.get_effective_company_id()returns uuid language sql stable as $$select nullif(current_setting('test.company',true),'')::uuid$$;
create function public.utente_bloccato()returns boolean language sql stable as $$select coalesce(current_setting('test.blocked',true)='yes',false)$$;
create function public.utente_e_cliente_esterno()returns boolean language sql stable as $$select false$$;
create function public.e_amministratore_di(uuid)returns boolean language sql stable as $$select current_setting('test.admin',true)='yes'$$;
create function public.has_permission_for_company(uuid,text,uuid)returns boolean language sql stable as $$select false$$;
create table public.tasks(id uuid primary key,company_id uuid,title text,notes text,status text,priority text,category text,assigned_to uuid,created_by uuid,order_id uuid,due_date date,completed_at timestamptz,sort_order int,created_at timestamptz default now(),updated_at timestamptz default now(),estimated_hours numeric,actual_hours numeric);
create table public.company_task_statuses(company_id uuid,value text,stage text,order_index int);
create table public.profiles(id uuid primary key,company_id uuid,first_name text,last_name text);
create table public.orders(id uuid primary key,company_id uuid,description text,order_code text,deleted_at timestamptz);
create view public.tasks_personali_e_aree with(security_invoker=true)as select * from public.tasks where assigned_to=auth.uid();
alter table public.tasks enable row level security;
create policy tenant_task on public.tasks for select to authenticated using(company_id=public.get_effective_company_id() and not public.utente_bloccato() and (coalesce(current_setting('test.admin',true),'')='yes' or assigned_to=auth.uid()));
alter table public.orders enable row level security;create policy tenant_order on public.orders for select to authenticated using(company_id=public.get_effective_company_id());
alter table public.profiles enable row level security;create policy tenant_profile on public.profiles for select to authenticated using(company_id=public.get_effective_company_id());
alter table public.company_task_statuses enable row level security;create policy tenant_status on public.company_task_statuses for select to authenticated using(company_id=public.get_effective_company_id());
grant usage on schema public,auth to authenticated;grant select on public.tasks,public.tasks_personali_e_aree,public.profiles,public.orders,public.company_task_statuses to authenticated;
insert into public.profiles values('${demoUser}','${demoCompany}','Operatore','Demo');
insert into public.tasks(id,company_id,title,status,priority,category,assigned_to,created_by,sort_order,due_date)
select ('d3000000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid,'${demoCompany}','Attività locale '||i,'da_fare','normale','generale','${demoUser}','${demoUser}',i,date '2026-12-03' from generate_series(1,${count})i;
`; }
