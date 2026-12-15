begin;
-- Staged rollout. Activation requires a separate decision after sandbox acceptance.
insert into public.subscription_plans
(id,slug,name,is_active,is_full_plan,price_monthly,price_yearly,trial_days,monthly_free_ai_eur,max_orders,max_users,max_storage_mb,included_modules)
select 'b757a5a2-f1e7-4e16-86a6-915c0636ba99','free','Free',false,true,0,0,0,0,-1,-1,max_storage_mb,included_modules
from public.subscription_plans where slug='business' and produttore_id is null
on conflict(id) do nothing;
do $$
begin
 if not exists(select 1 from public.subscription_plans where id='b757a5a2-f1e7-4e16-86a6-915c0636ba99'
   and slug='free' and price_monthly=0 and price_yearly=0 and monthly_free_ai_eur=0 and trial_days=0 and produttore_id is null)
 then raise exception 'Configurazione Free non compatibile'; end if;
end $$;

-- Standard modules use the existing SuperAdmin matrix. Do not copy paid add-ons.
insert into public.plan_feature_defaults(plan_id,feature_key,is_enabled,access_level)
select 'b757a5a2-f1e7-4e16-86a6-915c0636ba99',key,true,'enabled'
from public.platform_feature_flags where key in
('fatturazione','documenti','tesoreria','contabilita_fiscale','hr_personale','portale_cliente','cantieri_avanzati',
 'ai_preventivo','ai_agents','reporting_advanced','automations','email_marketing','email_client')
on conflict(plan_id,feature_key) do nothing;

create table if not exists public.free_signup_audit (
 company_id uuid primary key,
 owner_id uuid unique,
 granted_at timestamptz not null default now(),
 grant_eur numeric not null default 10 check(grant_eur=10)
);
alter table public.free_signup_audit enable row level security;
revoke all on public.free_signup_audit from public, anon, authenticated;

-- One grant, AI only. Legacy plans continue to use the original pool trigger.
create or replace trigger trg_omaggio_benvenuto_crediti after insert on public.companies
for each row when (new.subscription_plan_id is distinct from 'b757a5a2-f1e7-4e16-86a6-915c0636ba99'::uuid)
execute function public.omaggio_benvenuto_crediti();

create or replace function public.free_initial_grant() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status is distinct from 'free' or new.trial_ends_at is not null or
 not exists(select 1 from public.subscription_plans where id=new.subscription_plan_id and is_active and slug='free'
 and monthly_free_ai_eur=0 and price_monthly=0 and price_yearly=0)
 then raise exception 'Piano Free non disponibile'; end if;
 insert into public.free_signup_audit(company_id,owner_id) values(new.id,new.titolare_user_id);
 insert into public.ai_credits(company_id,balance_eur,free_balance_eur,free_granted_eur,free_period_start)
 values(new.id,0,10,10,date_trunc('month',now())::date)
 on conflict(company_id) do update set free_balance_eur=10,free_granted_eur=10,free_period_start=excluded.free_period_start
 where coalesce(public.ai_credits.free_balance_eur,0)=0;
 if not found then raise exception 'Saldo iniziale inatteso'; end if;
 insert into public.ai_credit_transactions(company_id,tipo,crediti,saldo_prima,saldo_dopo,descrizione,metadata)
 values(new.id,'omaggio_piano',10,0,10,'Credito AI di benvenuto','{"source":"free_signup"}');
 return new;
end $$;
revoke all on function public.free_initial_grant() from public,anon,authenticated;
create or replace trigger zz_free_grant after insert on public.companies
for each row when (new.subscription_plan_id='b757a5a2-f1e7-4e16-86a6-915c0636ba99'::uuid)
execute function public.free_initial_grant();

-- Preserve the installed access check and monthly logic including local hotfixes.
do $$
declare
 original text := pg_get_functiondef('public.ensure_monthly_free_ai_credits(uuid)'::regprocedure);
 marker text := 'if v_period is not distinct from v_month then';
begin
 if position('/* native_free */' in original)>0 then return; end if;
 if position('public.user_can_access_company' in original)=0 or
 position('public.user_can_access_company' in original)>=position(marker in original)
 then raise exception 'Rivedere funzione rinnovo AI'; end if;
 execute replace(original,marker,$body$/* native_free */
 if exists(select 1 from public.companies where id=p_company_id and subscription_plan_id='b757a5a2-f1e7-4e16-86a6-915c0636ba99')
 then return coalesce(v_free,0); end if;
 $body$||marker);
end $$;

create or replace function public.start_free_workspace(company_name text, given_name text, family_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 who uuid := auth.uid();
 mail text;
 tenant uuid;
begin
 select email into mail from auth.users where id=who and email_confirmed_at is not null and deleted_at is null for update;
 if nullif(trim(mail),'') is null then raise exception 'Conferma la tua email'; end if;
 select a.company_id into tenant from public.free_signup_audit a join public.profiles p on p.company_id=a.company_id
 where a.owner_id=who and p.id=who;
 if found then return tenant; end if;
 if exists(select 1 from public.profiles where id=who) or exists(select 1 from public.user_roles where user_id=who)
 then raise exception 'Account già associato'; end if;
 if coalesce(length(trim(company_name)),0) not between 1 and 150 or coalesce(length(trim(given_name)),0) not between 1 and 80
 or coalesce(length(trim(family_name)),0) not between 1 and 80 then raise exception 'Dati azienda incompleti'; end if;
 insert into public.companies(name,email,status,trial_ends_at,subscription_plan_id,payment_method)
 values(trim(company_name),mail,'free',null,'b757a5a2-f1e7-4e16-86a6-915c0636ba99','none') returning id into tenant;
 insert into public.profiles(id,email,company_id,first_name,last_name) values(who,mail,tenant,trim(given_name),trim(family_name));
 insert into public.user_roles(user_id,role) values(who,'company_admin');
 update public.companies set titolare_user_id=who where id=tenant;
 update public.free_signup_audit set owner_id=who where company_id=tenant;
 return tenant;
end $$;
revoke all on function public.start_free_workspace(text,text,text) from public,anon;
grant execute on function public.start_free_workspace(text,text,text) to authenticated;
commit;
