-- Solo dopo il ritorno al client precedente. Archivia lo storico senza eliminare incarichi.
begin;
set local lock_timeout='3s';
lock table public.task_actions in access exclusive mode;
do $$
begin
 if exists(select from public.task_actions a join public.tasks t on t.id=a.task_id
  where t.status is distinct from 'completata' and not exists(select from public.company_task_statuses s where s.company_id=t.company_id and s.value=t.status and s.stage='done')
  and ((a.kind='review' and not exists(select from public.task_actions b where b.reference_id=a.id and b.kind in ('approve','cancel')))
    or (a.kind='delegate' and a.blocking and exists(select from public.tasks c where c.id=a.id and c.status is distinct from 'completata'
     and not exists(select from public.company_task_statuses s where s.company_id=c.company_id and s.value=c.status and s.stage='done')))
    or (a.kind='photo' and not exists(select from public.task_actions b where b.task_id=a.task_id and b.created_at>a.created_at and b.kind='clear_photo'))))
 then raise exception 'Vincoli ancora attivi. Ripristino annullato.';end if;
end $$;
create or replace function public.task_replies_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare t public.tasks; u uuid;
begin
 if tg_op='UPDATE' and new.notify_ids is distinct from old.notify_ids then raise insufficient_privilege;end if;
 if new.reply_to is not null and not exists(select from public.task_comments c where c.id=new.reply_to and c.task_id=new.task_id) then raise insufficient_privilege;end if;
 if tg_op='INSERT' and cardinality(new.notify_ids)>0 then
 select * into t from public.tasks where id=new.task_id;
 if auth.uid() is distinct from new.user_id or auth.uid() is null or t.company_id is distinct from public.get_effective_company_id() or cardinality(new.notify_ids)>10 then raise insufficient_privilege;end if;
 for u in select distinct unnest(new.notify_ids) loop
 if not exists(select from public.profiles where id=u and company_id=t.company_id and deleted_at is null and not coalesce(is_blocked,false))
 or (u is distinct from t.assigned_to and u is distinct from t.created_by and not exists(select from public.task_comments c where c.user_id=u and c.task_id=t.id)) then raise insufficient_privilege;end if;
 if u<>auth.uid() and u is distinct from new.mention_user_id then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(t.company_id,u,'task_mention','Menzione in una conversazione','Apri l’attività','/azienda/attivita?vista=progetti&commenti='||t.id);
 end if;
 end loop;
 end if;return new;
end $$;

do $$
begin
 if obj_description('public.task_actions'::regclass,'pg_class')='attivita:realtime-aggiunto'
 and exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='task_comments')
 then alter publication supabase_realtime drop table public.task_comments;end if;
end $$;
drop function public.attivita_posta(uuid,text,int,uuid[]);
drop trigger task_action_close_guard on public.tasks;
drop trigger task_action_notify on public.task_actions;
drop trigger task_action_validate on public.task_actions;
drop function public.task_action_close_guard(),public.task_action_notify(),public.task_action_validate();
revoke all on public.task_actions from authenticated,anon,public;
create schema if not exists archivio_attivita;
revoke all on schema archivio_attivita from public,anon,authenticated;
alter table public.task_actions set schema archivio_attivita;
commit;
