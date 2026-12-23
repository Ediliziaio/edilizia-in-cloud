-- Webhook in uscita: chi gestisce le integrazioni viene avvisato quando un webhook si ferma da solo,
-- e il registro degli invii (che contiene nomi, email e telefoni) non resta per sempre.
set local lock_timeout='3s';
set local statement_timeout='60s';

create or replace function private.webhook_avvisa_fermo() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 begin
  insert into public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
  select new.company_id,p.id,'webhook_fermato','Webhook fermato: '||coalesce(new.name,''),
   'L''indirizzo non ha risposto per '||coalesce(new.consecutive_failures,0)||' tentativi di fila. Finché è fermo gli avvisi non partono: controllalo e riattivalo.',
   'webhook',new.id,'/azienda/impostazioni/webhook'
  from public.profiles p
  where p.company_id=new.company_id and not coalesce(p.is_blocked,false)
   and (exists(select 1 from public.user_roles r where r.user_id=p.id and r.role='company_admin'::public.app_role)
    or (exists(select 1 from public.user_roles r where r.user_id=p.id and r.role='company_staff'::public.app_role)
     and public.has_permission_for_company(p.id,'can_edit_settings_integrations',new.company_id)));
 exception when others then
  -- L'avviso non deve mai annullare l'esito della consegna già registrato.
  raise warning 'webhook_avvisa_fermo: %',sqlerrm;
 end;
 return null;
end $$;
revoke all on function private.webhook_avvisa_fermo() from public,anon,authenticated,service_role;
drop trigger if exists webhook_avvisa_fermo on public.webhooks;
create trigger webhook_avvisa_fermo after update on public.webhooks for each row
 when (old.paused_at is null and new.paused_at is not null and new.paused_reason='too_many_failures')
 execute function private.webhook_avvisa_fermo();

-- A lotti: il primo giro su un registro grande non deve tenere lock a lungo.
create or replace function private.pulisci_registro_webhook(p_lotto integer default 5000) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare tolte integer;
begin
 delete from public.webhook_deliveries where id in (
  select d.id from public.webhook_deliveries d
  where d.created_at<now()-interval '90 days' and d.status in ('success','failed') and d.dedupe_key is null
  order by d.created_at limit p_lotto);
 get diagnostics tolte=row_count;
 -- Le righe con dedupe_key (attività scadute) impediscono di riavvisare per la stessa scadenza: si svuotano, non si tolgono.
 update public.webhook_deliveries set payload='{}'::jsonb where id in (
  select d.id from public.webhook_deliveries d
  where d.created_at<now()-interval '90 days' and d.status in ('success','failed') and d.dedupe_key is not null and d.payload<>'{}'::jsonb
  order by d.created_at limit p_lotto);
 return tolte;
end $$;
revoke all on function private.pulisci_registro_webhook(integer) from public,anon,authenticated,service_role;
do $cron$ begin
 if exists(select 1 from pg_namespace where nspname='cron') then
  perform cron.schedule('pulizia-registro-webhook','35 3 * * *','select private.pulisci_registro_webhook();');
 end if;
end $cron$;
