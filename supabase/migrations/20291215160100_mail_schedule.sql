-- Only explicit personal mailbox schedules. No trigger on normal queued messages.
alter table public.email_outbox add column scheduled_by_mailbox boolean not null default false;
create index mailbox_due on public.email_outbox(scheduled_for) where scheduled_by_mailbox and status='queued';
create function private.mail_schedule_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and old.scheduled_by_mailbox and new.status='sending'
   and (old.status<>'queued' or old.scheduled_for>now()) then raise exception 'Invio non disponibile'; end if;
 if new.scheduled_by_mailbox and new.status='queued' then
   if new.scheduled_for is null or new.scheduled_for<=now() then raise exception 'Scegli una data futura'; end if;
   if nullif(current_setting('app.settings.supabase_url',true),'') is null or
      nullif(current_setting('app.settings.service_role_key',true),'') is null then raise exception 'Programmazione non configurata'; end if;
 end if;
 return new;
end $$;
create trigger mail_schedule_guard before insert or update on public.email_outbox for each row execute function private.mail_schedule_guard();
create function private.dispatch_mail_schedule() returns void language plpgsql set search_path='' as $$
declare r record;
begin
 for r in select id from public.email_outbox where scheduled_by_mailbox and status='queued'
   and scheduled_for<=now() order by scheduled_for limit 30 for update skip locked loop
   perform net.http_post(url:=current_setting('app.settings.supabase_url')||'/functions/v1/email-send',
     headers:=jsonb_build_object('Authorization','Bearer '||current_setting('app.settings.service_role_key'),'Content-Type','application/json'),
     body:=jsonb_build_object('outbox_id',r.id,'scheduled_dispatch',true),timeout_milliseconds:=30000);
 end loop;
end $$;
revoke all on function private.dispatch_mail_schedule() from public,anon,authenticated;
select cron.schedule('personal-mail-scheduled','* * * * *','select private.dispatch_mail_schedule()');
