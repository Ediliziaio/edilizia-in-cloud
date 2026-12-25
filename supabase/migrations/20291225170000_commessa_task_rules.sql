begin;
-- Only signal a refresh. Clients still read task data with their normal permissions.
create table if not exists public.task_refresh_signal(company_id uuid primary key,changed_at timestamptz not null);
alter table public.task_refresh_signal enable row level security;
revoke all on public.task_refresh_signal from public,anon,authenticated;
grant select on public.task_refresh_signal to authenticated;
drop policy if exists task_signal_company on public.task_refresh_signal;
create policy task_signal_company on public.task_refresh_signal for select to authenticated
 using (company_id=(select public.get_effective_company_id()) and (select public.utente_bloccato()) is false
 and (select public.utente_e_cliente_esterno()) is false and (public.e_amministratore_di(company_id) or exists (
 select from public.profiles p join public.user_roles u on u.user_id=p.id
 where p.company_id=task_refresh_signal.company_id and p.id=(select auth.uid()) and p.deleted_at is null
 and not coalesce(p.is_blocked,false) and u.role::text='company_staff')));
create or replace function public.task_refresh_notify() returns trigger language plpgsql security definer set search_path='' as $$
declare cid uuid;
begin
 cid:=case when tg_op='DELETE' then old.company_id else new.company_id end;
 if cid is not null then
 insert into public.task_refresh_signal values(cid,statement_timestamp())
 on conflict(company_id) do update set changed_at=excluded.changed_at
 where task_refresh_signal.changed_at is distinct from excluded.changed_at;
 end if;
 return null;
end $$;
revoke all on function public.task_refresh_notify() from public,anon,authenticated;
drop trigger if exists task_refresh_notify on public.tasks;
create trigger task_refresh_notify after insert or update or delete on public.tasks for each row execute function public.task_refresh_notify();
do $$begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) and not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='task_refresh_signal') then
 alter publication supabase_realtime add table public.task_refresh_signal;
 end if;
end$$;

create table if not exists public.order_task_rules (
 company_id uuid not null, event text not null check(event in ('late2','late5','deposit','material','closed')),
 owner_id uuid not null, enabled_at timestamptz not null default now(), primary key(company_id,event)
);
create table if not exists public.order_task_runs (
 company_id uuid not null,event text not null,origin uuid not null,occurrence text not null,
 created_at timestamptz not null default now(),primary key(company_id,event,origin,occurrence)
);
alter table public.order_task_rules enable row level security;
alter table public.order_task_runs enable row level security;
revoke all on public.order_task_rules,public.order_task_runs from public,anon,authenticated;

create or replace function public.order_task_config(p_company uuid,p_event text default null,p_enabled boolean default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
 or public.e_amministratore_di(p_company) is not true or public.utente_bloccato() is not false
 or public.utente_e_cliente_esterno() is not false or public.utente_sola_lettura(p_company) is not false
 or not exists(select from public.profiles p join public.user_roles u on u.user_id=p.id where p.company_id=p_company and p.id=auth.uid() and u.role::text='company_admin' and p.deleted_at is null and not coalesce(p.is_blocked,false))
 then raise insufficient_privilege;end if;
 if p_enabled is true then
  if p_event in ('late2','late5') and not exists(select from pg_catalog.pg_extension where extname='pg_cron') then raise exception 'Scheduler non disponibile';end if;
  insert into public.order_task_rules(company_id,event,owner_id) values(p_company,p_event,auth.uid()) on conflict do nothing;
 elsif p_enabled is false then
  delete from public.order_task_rules where company_id=p_company and event=p_event;
 end if;
 return coalesce((select jsonb_agg(event) from public.order_task_rules where company_id=p_company),'[]'::jsonb);
end $$;
revoke all on function public.order_task_config(uuid,text,boolean) from public,anon;
grant execute on function public.order_task_config(uuid,text,boolean) to authenticated;

-- One follow-up per order and event, even when several deliveries arrive together.
create or replace function public.order_task_event() returns trigger language plpgsql security definer set search_path='' as $$
declare oid uuid;cid uuid;ev text;owner uuid;subject text;memo text;
begin
 if tg_table_name='order_items' then
  if new.status is null or new.status not in ('in_magazzino','in_cantiere','disponibile') then return new;end if;
  if tg_op='UPDATE' and old.status in ('in_magazzino','in_cantiere','disponibile') and old.order_id is not distinct from new.order_id then return new;end if;
  select id,company_id into oid,cid from public.orders where id=new.order_id and deleted_at is null;
 else
  if new.deleted_at is not null then return new;end if;
  oid:=new.id;cid:=new.company_id;
 end if;
 for ev,owner in select r.event,r.owner_id from public.order_task_rules r join public.profiles p on p.id=r.owner_id and p.company_id=r.company_id
  join public.user_roles u on u.user_id=p.id and u.role::text='company_admin'
  where r.company_id=cid and p.deleted_at is null and not coalesce(p.is_blocked,false)
  and (r.event='material' and tg_table_name='order_items' or r.event in ('deposit','closed') and tg_table_name='orders')
 loop
  memo:=null;
  if ev='deposit' then
   if new.deposit_paid is not true then continue;end if;
   if tg_op='UPDATE' and old.deposit_paid is true then continue;end if;
   subject:='Acconto ricevuto · Verificare e avviare gli approvvigionamenti';
  elsif ev='closed' then
   if tg_op='UPDATE' and old.current_status_id is not distinct from new.current_status_id then continue;end if;
   if not exists(select from public.order_statuses where company_id=cid and id=new.current_status_id and lower(trim(name)) in ('concluso','conclusa','chiuso','chiusa','completato','completata','fine lavori','lavori conclusi')) then continue;end if;
   subject:='Fine lavori · Controllare consegna e fatturazione';
   memo:=E'☐ Fotografie e verbale\n☐ Firma del cliente\n☐ Saldo e fattura';
  else subject:='Materiale disponibile · Verificare quantità e pianificare la posa';
  end if;
  insert into public.order_task_runs(company_id,event,origin,occurrence) values(cid,ev,oid,'once') on conflict do nothing;
  if found then
   insert into public.tasks(company_id,order_id,title,notes,created_by,assigned_to,priority,status,category,due_date)
   values(cid,oid,subject,memo,owner,owner,'alta','da_fare','ordini',(now() at time zone 'Europe/Rome')::date+1);
  end if;
 end loop;
 return new;
exception when others then
 raise warning 'order_task_event % failed (%)',tg_table_name,sqlstate;
 return new;
end $$;
revoke all on function public.order_task_event() from public,anon,authenticated;
drop trigger if exists order_task_payment_close on public.orders;
create trigger order_task_payment_close after insert or update of deposit_paid,current_status_id on public.orders for each row execute function public.order_task_event();
drop trigger if exists order_task_material on public.order_items;
create trigger order_task_material after insert or update of status,order_id on public.order_items for each row execute function public.order_task_event();

create or replace function public.order_task_reminders() returns void language plpgsql security definer set search_path='' as $$
declare job record;today date:=(now() at time zone 'Europe/Rome')::date;
begin
 for job in
 select t.id,t.company_id,t.due_date,r.event,case r.event when 'late2' then t.assigned_to else r.owner_id end recipient
 from public.order_task_rules r join public.tasks t on t.company_id=r.company_id
 join public.profiles a on a.id=r.owner_id and a.company_id=r.company_id and a.deleted_at is null and not coalesce(a.is_blocked,false)
 join public.user_roles u on u.user_id=a.id and u.role::text='company_admin'
 join public.profiles p on p.company_id=r.company_id and p.id=case r.event when 'late2' then t.assigned_to else r.owner_id end and p.deleted_at is null and not coalesce(p.is_blocked,false)
 left join public.company_task_statuses s on s.company_id=t.company_id and s.value=t.status
 where r.event in ('late2','late5') and t.completed_at is null and t.status not in ('completata','in_attesa') and coalesce(s.stage,'todo') not in ('done','blocked')
 and t.due_date::date+case r.event when 'late2' then 2 else 5 end between (r.enabled_at at time zone 'Europe/Rome')::date and today
 and not exists(select from public.order_task_runs l where l.company_id=r.company_id and l.event=r.event and l.origin=t.id and l.occurrence=t.due_date::date::text)
 order by t.due_date,t.id limit 500
 loop
 insert into public.order_task_runs(company_id,event,origin,occurrence) values(job.company_id,job.event,job.id,job.due_date::date::text) on conflict do nothing;
 if found then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(job.company_id,job.recipient,'task_mention',case job.event when 'late2' then 'Attività scaduta da almeno due giorni' else 'Verifica ritardo di almeno cinque giorni' end,'Apri la scheda','/azienda/attivita?tab=posta&scheda='||job.id);
 end if;
 end loop;
end $$;
revoke all on function public.order_task_reminders() from public,anon,authenticated;
do $$begin
 if exists(select from pg_catalog.pg_extension where extname='pg_cron') then
 perform cron.schedule('order-task-reminders','15 * * * *','select public.order_task_reminders()');
 end if;
end$$;
commit;
