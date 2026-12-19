-- Only for disposable empty PostgreSQL clusters.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz);
create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
create table subscription_plans(id uuid primary key default gen_random_uuid(),slug text unique,name text,is_active boolean,is_full_plan boolean,price_monthly numeric,price_yearly numeric,trial_days int,monthly_free_ai_eur numeric,max_orders int,max_users int,max_storage_mb int,included_modules jsonb,produttore_id uuid);
insert into subscription_plans(slug,max_storage_mb,included_modules) values ('business',102400,'["orders"]');
create table plan_feature_defaults(plan_id uuid,feature_key text,is_enabled boolean,access_level text,primary key(plan_id,feature_key));
create table platform_feature_flags(key text);
insert into platform_feature_flags values ('fatturazione'),('tesoreria'),('banca_extra');
create table companies(id uuid primary key default gen_random_uuid(),name text,email text,status text,trial_ends_at timestamptz,subscription_plan_id uuid,payment_method text,titolare_user_id uuid);
create table profiles(id uuid primary key,email text,company_id uuid,first_name text,last_name text);
create table user_roles(user_id uuid,role text);
create table ai_credits(company_id uuid primary key,balance_eur numeric,free_balance_eur numeric,free_granted_eur numeric,free_period_start date);
create table ai_credit_transactions(company_id uuid,tipo text,crediti numeric,saldo_prima numeric,saldo_dopo numeric,descrizione text,metadata jsonb);
create table legacy(id uuid);
create function omaggio_benvenuto_crediti() returns trigger language plpgsql as $$begin insert into legacy values(new.id);return new;end$$;
create function public.user_can_access_company(uuid) returns boolean language sql as $$select exists(select from profiles where id=auth.uid() and company_id=$1)$$;
create function ensure_monthly_free_ai_credits(p_company_id uuid) returns numeric language plpgsql as $$
declare v_period date; v_month date:=current_date; v_free numeric;
begin
 if not public.user_can_access_company(p_company_id) then raise insufficient_privilege; end if;
 select free_balance_eur,free_period_start into v_free,v_period from ai_credits where company_id=p_company_id for update;
 if v_period is not distinct from v_month then return v_free; end if;
 return 0;
end$$;
\ir ../../supabase/migrations/20291215090000_native_free.sql
\ir ../../supabase/migrations/20291215090000_native_free.sql
set test.uid='11111111-1111-4111-8111-111111111111';
insert into auth.users values(auth.uid(),'demo@example.invalid',null,null);
insert into companies(status) values('free');
do $$
declare tenant uuid;
begin
 assert (select count(*)=2 from plan_feature_defaults);
 assert not has_function_privilege('anon','public.start_free_workspace(text,text,text)','execute');
 assert not has_table_privilege('authenticated','public.free_signup_audit','insert');
 begin perform start_free_workspace('Demo','A','B');raise exception 'unverified';exception when others then assert sqlerrm='Conferma la tua email';end;
 update auth.users set email_confirmed_at=now();
 begin perform start_free_workspace('Demo','A','B');raise exception 'disabled';exception when others then assert sqlerrm='Piano Free non disponibile';end;
 update subscription_plans set is_active=true where slug='free';
 tenant:=start_free_workspace('Demo','A','B');
 assert tenant=start_free_workspace('Demo','A','B');
 assert (select count(*)=1 from legacy);
 assert (select count(*)=1 and sum(crediti)=10 from ai_credit_transactions);
 assert (select count(*)=1 from user_roles where role='company_admin');
 assert (select status='free' and trial_ends_at is null and payment_method='none' from companies where id=tenant);
 assert (select free_balance_eur=10 from ai_credits where company_id=tenant);
 update ai_credits set free_balance_eur=3.25,free_period_start=current_date-40;
 assert ensure_monthly_free_ai_credits(tenant)=3.25;
 update ai_credits set free_balance_eur=0;
 assert ensure_monthly_free_ai_credits(tenant)=0;
 begin perform ensure_monthly_free_ai_credits(gen_random_uuid());raise exception 'wrong tenant';exception when insufficient_privilege then null;end;
end $$;
create role service_role;
create function public.has_role(uuid,text) returns boolean language sql as $$select current_setting('test.super',true)='yes'$$;
alter table companies add column stripe_customer_id text,add column stripe_subscription_status text;
alter table subscription_plans add column stripe_price_monthly_id text,add column stripe_price_yearly_id text;
create table company_subscriptions(company_id uuid,plan_id uuid,status text,stripe_subscription_id text,billing_period text,current_period_start timestamptz,current_period_end timestamptz);
\ir ../../supabase/migrations/20291215090100_free_upgrade.sql
\ir ../../supabase/migrations/20291215090100_free_upgrade.sql
do $$
declare t uuid; p uuid;
begin
 select company_id into t from profiles where id=auth.uid();
 update companies set stripe_customer_id='cus_test' where id=t;
 insert into subscription_plans(slug,price_monthly,is_active,stripe_price_monthly_id) values('pro',247,true,'price_test') returning id into p;
 assert not has_function_privilege('authenticated','public.apply_free_upgrade(uuid,uuid,text,text,text,timestamptz,timestamptz)','execute');
 begin perform apply_free_upgrade(t,p,'cus_test','sub_test','wrong',now(),now()+interval '1 month');raise exception 'bad';exception when others then assert sqlerrm='Prezzo non valido';end;
 perform apply_free_upgrade(t,p,'cus_test','sub_test','price_test',now(),now()+interval '1 month');
 perform apply_free_upgrade(t,p,'cus_test','sub_test','price_test',now(),now()+interval '1 month');
 assert (select count(*)=1 from company_subscriptions);
 assert (select subscription_plan_id=p from companies where id=t);
 assert (select count(*)=1 from ai_credit_transactions);
 assert start_free_workspace('Demo','A','B')=t;
end $$;

do $$begin
 begin perform free_metrics();raise exception 'access';exception when insufficient_privilege then null;end;
 perform set_config('test.super','yes',true);
 assert free_metrics()='{"signups":1,"converted":1,"grants":10}'::jsonb;
end$$;
\ir stop-signups.sql
do $$begin
 assert not has_function_privilege('authenticated','public.start_free_workspace(text,text,text)','execute');
 assert not exists(select from subscription_plans where is_active and slug='free');
 assert (select count(*)=1 from company_subscriptions);
 assert (select count(*)=1 from ai_credit_transactions);
end$$;
