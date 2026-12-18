insert into public.subscription_plans
(name,slug,description,price_monthly,price_yearly,trial_days,position,is_active,
 max_users,max_orders,max_storage_mb,included_modules,is_full_plan,features,monthly_free_ai_eur,email_monthly_included)
select 'Prova di 1 mese senza carta · scadenza automatica','prova-mese',
 'Un mese dalla creazione, con scadenza automatica e senza rinnovo.',0,0,31,0,true,
 max_users,max_orders,max_storage_mb,included_modules,is_full_plan,'[]',0,0
from public.subscription_plans where slug='starter'
on conflict (slug) do nothing;

-- Il modulo storico invia free e scadenza nulla per tutti i prezzi zero.
create or replace function public.inizia_prova_mese()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select from public.subscription_plans where id=new.subscription_plan_id and slug='prova-mese') then
    new.status := 'trial';
    new.payment_method := 'none';
    new.trial_ends_at := ((new.created_at at time zone 'Europe/Rome') + interval '1 month') at time zone 'Europe/Rome';
  end if;
  return new;
end $$;
revoke all on function public.inizia_prova_mese() from public, anon, authenticated;
drop trigger if exists inizia_prova_mese on public.companies;
create trigger inizia_prova_mese before insert on public.companies
for each row when (new.subscription_plan_id is not null)
execute function public.inizia_prova_mese();

select cron.schedule('scadenza-prova-mese','* * * * *',$job$
  update public.companies set status='expired'
  where status='trial' and trial_ends_at <= now()
    and subscription_plan_id=(select id from public.subscription_plans where slug='prova-mese');
$job$);
