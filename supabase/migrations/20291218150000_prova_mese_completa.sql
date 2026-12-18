-- Esenzione temporanea per gli strumenti che richiedono la carta.
update public.subscription_plans p
set max_storage_mb=e.max_storage_mb, included_modules=e.included_modules,
    is_full_plan=true, max_orders=-1,max_users=-1,
    description='Tutti i moduli per un mese senza carta, escluso il collegamento bancario. Nessun rinnovo.'
from public.subscription_plans e where e.slug='enterprise' and p.slug='prova-mese';

create or replace function public.esenzione_prova_mese()
returns trigger language plpgsql set search_path='' as $$
declare
  piano uuid;
begin
  select id into piano from public.subscription_plans where slug='prova-mese';
  if piano is null then return new; end if;
  if new.subscription_plan_id=piano and new.status='trial' and new.trial_ends_at > now() then
    if coalesce(new.payment_method,'none')='none' then new.payment_method:='comped'; end if;
  elsif tg_op='UPDATE' and old.subscription_plan_id=piano and old.status='trial'
    and old.payment_method='comped' and new.payment_method='comped' then
    new.payment_method:='none';
  end if;
  return new;
end $$;
revoke all on function public.esenzione_prova_mese() from public,anon,authenticated;
-- Dopo inizia_prova_mese, anche quando il piano cambia o scade.
create trigger prova_mese_esenzione before insert or update of status,trial_ends_at,subscription_plan_id,payment_method
on public.companies for each row execute function public.esenzione_prova_mese();

update public.companies set payment_method='comped'
where subscription_plan_id=(select id from public.subscription_plans where slug='prova-mese')
and status='trial' and trial_ends_at>now() and coalesce(payment_method,'none')='none';
