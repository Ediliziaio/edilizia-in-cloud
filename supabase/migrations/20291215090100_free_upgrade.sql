begin;
alter table public.free_signup_audit add column if not exists converted_at timestamptz;
alter table public.free_signup_audit add column if not exists first_plan uuid;
alter table public.free_signup_audit add column if not exists first_subscription text unique;
create or replace function public.apply_free_upgrade(tenant uuid,target_plan uuid,customer_ref text,
subscription_ref text,price_ref text,starts timestamptz,ends timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare
 c public.companies%rowtype;
 cycle text;
begin
 select * into strict c from public.companies where id=tenant for update;
 if customer_ref is null or c.stripe_customer_id is distinct from customer_ref or nullif(subscription_ref,'') is null
 then raise exception 'Cliente non corrispondente'; end if;
 if exists(select from public.free_signup_audit where company_id=tenant and first_subscription=subscription_ref and first_plan=target_plan)
 then return; end if;
 if c.subscription_plan_id is distinct from 'b757a5a2-f1e7-4e16-86a6-915c0636ba99'::uuid
 or starts is null or ends is null or ends<=starts or ends<=now()
 or exists(select from public.company_subscriptions where company_id=tenant and status in ('active','trialing','past_due'))
 then raise exception 'Stato upgrade non valido'; end if;
 select case when stripe_price_monthly_id=price_ref and price_monthly>0 then 'monthly'
 when stripe_price_yearly_id=price_ref and price_yearly>0 then 'yearly' end into cycle
 from public.subscription_plans where id=target_plan and is_active and produttore_id is null
 and slug in ('starter','pro','business','enterprise');
 if cycle is null or nullif(price_ref,'') is null then raise exception 'Prezzo non valido'; end if;
 update public.free_signup_audit set converted_at=now(), first_plan=target_plan, first_subscription=subscription_ref
 where company_id=tenant and converted_at is null;
 if not found then raise exception 'Origine Free non verificata'; end if;
 insert into public.company_subscriptions(company_id,plan_id,status,stripe_subscription_id,billing_period,current_period_start,current_period_end)
 values(tenant,target_plan,'active',subscription_ref,cycle,starts,ends);
 update public.companies set subscription_plan_id=target_plan,status='active',payment_method='stripe',
 stripe_subscription_status='active',trial_ends_at=null where id=tenant;
end $$;
revoke all on function public.apply_free_upgrade(uuid,uuid,text,text,text,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.apply_free_upgrade(uuid,uuid,text,text,text,timestamptz,timestamptz) to service_role;
create or replace function public.free_metrics() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.has_role(auth.uid(),'super_admin'),false) then raise insufficient_privilege; end if;
 return (select jsonb_build_object('signups',count(*),'converted',count(converted_at),'grants',coalesce(sum(grant_eur),0)) from public.free_signup_audit);
end $$;
revoke all on function public.free_metrics() from public, anon;
grant execute on function public.free_metrics() to authenticated;
commit;
