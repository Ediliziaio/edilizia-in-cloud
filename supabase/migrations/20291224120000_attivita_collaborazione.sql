-- Registro append-only. I ruoli organizzativi non concedono accesso alla scheda.
set local lock_timeout='3s';
create table public.task_actions(
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null default public.get_effective_company_id(),
 task_id uuid not null references public.tasks(id) on delete cascade,
 actor uuid not null default auth.uid(), recipient uuid not null,
 kind text not null check(kind in ('delegate','review','approve','reject','cancel','follow','unfollow','invite','watch','remove','pin','unpin','ack','read','request','answer','photo','clear_photo')),
 reference_id uuid, subject text check(length(subject)<=200), deadline date,
 blocking boolean not null default false, priority text not null default 'normale' check(priority in ('bassa','normale','alta','urgente')),
 created_at timestamptz not null default clock_timestamp()
);
create index task_actions_task on public.task_actions(task_id,created_at desc);
create index task_actions_inbox on public.task_actions(company_id,recipient,created_at desc);
create index task_actions_recipient_task on public.task_actions(task_id,recipient,created_at desc);
create index task_actions_actor on public.task_actions(company_id,actor,created_at desc);
create unique index task_actions_answer on public.task_actions(reference_id) where kind in ('approve','reject','answer');
create unique index task_actions_cancel on public.task_actions(reference_id) where kind='cancel';
create unique index task_actions_ack on public.task_actions(actor,reference_id) where kind='ack';
alter table public.task_actions enable row level security;
revoke all on public.task_actions from public,anon,authenticated;
grant select,insert on public.task_actions to authenticated;
create policy reachable on public.task_actions for select to authenticated using(
 company_id=public.get_effective_company_id() and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and exists(select from public.tasks t where t.id=task_id and t.company_id=task_actions.company_id)
 and (kind not in ('read','follow','unfollow') or actor=auth.uid()));
create policy personal on public.task_actions for insert to authenticated with check(
 actor=auth.uid() and company_id=public.get_effective_company_id() and exists(select from public.tasks t where t.id=task_id and t.company_id=task_actions.company_id));

create function public.task_action_validate() returns trigger language plpgsql security invoker set search_path='' as $$
declare t public.tasks; r public.task_actions; me uuid:=auth.uid(); admin boolean;
begin
 if me is null or new.actor is distinct from me or new.company_id is distinct from public.get_effective_company_id()
 or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false
 or public.utente_sola_lettura(new.company_id) is not false then raise insufficient_privilege; end if;
 select * into t from public.tasks where id=new.task_id and company_id=new.company_id;
 if not found then raise insufficient_privilege; end if;
 admin:=public.e_amministratore_di(t.company_id) is true;
 new.created_at:=clock_timestamp();
 if new.kind in ('delegate','invite','watch','remove','review','cancel','pin','unpin','photo','clear_photo') and not admin then raise insufficient_privilege;end if;
 if new.kind in ('follow','unfollow','read','pin','unpin','ack','photo','clear_photo') and new.recipient<>me then raise insufficient_privilege;end if;
 if new.kind in ('delegate','invite','watch','request','review') and not exists(
 select from public.get_internal_chat_profiles(t.company_id) s join public.profiles p on p.id=s.id
 where s.id=new.recipient and p.company_id=t.company_id and p.deleted_at is null and not coalesce(p.is_blocked,false)
 and s.roles && array['company_admin','company_staff','employee','worker','salesperson','call_center']) then raise insufficient_privilege;end if;
 if new.kind in ('request','review') and (new.recipient=me or (not admin and new.recipient is distinct from t.assigned_to and new.recipient is distinct from t.created_by)) then raise insufficient_privilege;end if;
 if new.blocking and new.kind<>'delegate' then raise insufficient_privilege;end if;
 if new.kind='answer' and nullif(btrim(new.subject),'') is null then raise check_violation;end if;
 if new.kind in ('photo','clear_photo') then
  perform 1 from public.tasks where id=t.id and company_id=t.company_id for update;
  if not found then raise insufficient_privilege;end if;
 end if;
 if new.kind in ('delegate','review','request') then
  if nullif(btrim(new.subject),'') is null then raise check_violation;end if;
  if new.kind in ('delegate','review') then
   select * into t from public.tasks where id=new.task_id and company_id=new.company_id for update;
   if not found or t.status='completata' or exists(select from public.company_task_statuses where company_id=t.company_id and value=t.status and stage='done') then raise exception 'Attività conclusa o non disponibile';end if;
  end if;
 end if;
 if new.kind in ('approve','reject','answer','cancel') then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.reference_id::text,0));
  select * into r from public.task_actions where task_id=t.id and id=new.reference_id and kind in ('review','request');
  if not found or exists(select from public.task_actions where task_id=t.id and reference_id=r.id and kind in ('approve','cancel','answer')) or r.actor<>new.recipient or (new.kind<>'cancel' and (r.recipient<>me or (r.kind='review')<>(new.kind in ('approve','reject')))) then raise insufficient_privilege;end if;
 elsif new.kind in ('pin','unpin','ack') or (new.reference_id is not null and new.kind in ('delegate','request')) then
  if not exists(select from public.task_comments where task_id=t.id and id=new.reference_id)
   and not (new.kind='delegate' and exists(select from public.task_checklist_items where task_id=t.id and id=new.reference_id)) then raise insufficient_privilege;end if;
 elsif new.reference_id is not null then raise insufficient_privilege;end if;
 if new.kind='delegate' then
  if new.deadline is null then raise check_violation;end if;
  insert into public.tasks(id,company_id,assigned_to,created_by,title,order_id,due_date,status,priority,category)
  values(new.id,t.company_id,new.recipient,me,btrim(new.subject),t.order_id,new.deadline,'da_fare',new.priority,case when t.order_id is null then 'altro' else 'ordini' end);
  if new.blocking then
   insert into public.task_dependencies(task_id,depends_on_id) values(t.id,new.id);
  end if;
 end if;
 return new;
end $$;
create trigger task_action_validate before insert on public.task_actions for each row execute function public.task_action_validate();

create function public.task_action_notify() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind in ('invite','watch','review','request','approve','reject','answer') and new.recipient<>new.actor
 and exists(select from public.profiles where id=new.recipient and company_id=new.company_id and deleted_at is null and not coalesce(is_blocked,false)) then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(new.company_id,new.recipient,'task_mention','Aggiornamento attività','Apri la scheda','/azienda/attivita?tab=posta&scheda='||new.task_id);
 end if;
 return new;
end $$;
create trigger task_action_notify after insert on public.task_actions for each row execute function public.task_action_notify();

-- Anche le chiusure via Kanban, bulk e API devono rispettare i vincoli.
create function public.task_action_close_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status is distinct from old.status and (new.status='completata' or exists(select from public.company_task_statuses where company_id=new.company_id and value=new.status and stage='done')) then
  if (select a.kind from public.task_actions a where a.task_id=old.id and a.kind in ('photo','clear_photo') order by a.created_at desc limit 1)='photo'
    and not exists(select from public.task_attachments where task_id=old.id and company_id=old.company_id and mime_type like 'image/%')
    then raise exception 'Allega una foto prima di chiudere' using errcode='PT409';end if;
  if exists(select from public.task_actions a join public.tasks child on child.id=a.id and child.company_id=a.company_id
    where a.task_id=old.id and a.kind='delegate' and a.blocking and child.status is distinct from 'completata'
    and not exists(select from public.company_task_statuses s where s.company_id=a.company_id and s.value=child.status and s.stage='done'))
  then raise exception 'Completa prima gli incarichi bloccanti' using errcode='PT409';end if;
  if exists(select from public.task_actions a where a.task_id=old.id and a.kind='review'
   and not exists(select from public.task_actions b where b.task_id=a.task_id and b.reference_id=a.id and b.kind in ('approve','cancel')))
  then raise exception 'Approvazione necessaria' using errcode='PT409';end if;
 end if;
 return new;
end $$;
create trigger task_action_close_guard before update of status on public.tasks for each row execute function public.task_action_close_guard();
revoke all on function public.task_action_validate(),public.task_action_notify(),public.task_action_close_guard() from public,anon,authenticated;

-- Perimetro sempre determinato dalle policy di tasks. Le pagine non espongono il contenuto dei messaggi.
create function public.attivita_posta(p_company uuid,p_mode text,p_offset int default 0,p_ids uuid[] default null)
returns jsonb language sql stable security invoker set search_path='' as $$
with mine as (select auth.uid() as uid), base as (
 select t.id,t.title,t.status,t.priority,t.due_date,t.assigned_to,t.order_id,
 coalesce(s.stage,case when t.status='completata' then 'done' else 'active' end) stage,
 t.assigned_to=m.uid as assigned, t.created_by=m.uid as creator,
 (select max(a.created_at) from public.task_actions a where a.task_id=t.id and a.actor=m.uid and a.kind='read') seen,
 (select a.kind from public.task_actions a where a.task_id=t.id and a.recipient=m.uid and a.kind in ('follow','unfollow','invite','watch','remove') order by a.created_at desc limit 1) following
 from public.tasks t cross join mine m left join public.company_task_statuses s on s.company_id=t.company_id and s.value=t.status
 where t.company_id=p_company and p_company=public.get_effective_company_id() and m.uid is not null
 and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and (p_ids is null or t.id=any(p_ids[1:100]))
), facts as (
 select b.*,x.*,y.*,
 (select count(*) from public.task_attachments f where f.task_id=b.id and f.company_id=p_company) files,
 (select count(*) from public.task_checklist_items v where v.task_id=b.id) checks,
 (select count(*) from public.task_checklist_items v where v.task_id=b.id and v.is_completed) checked,coalesce(b.following in ('follow','invite','watch'),false) followed,
 exists(select from public.task_actions d where d.kind='delegate' and d.id=b.id and d.actor=auth.uid()) delegated
 from base b
 cross join lateral (select count(*) messages,max(c.created_at) latest,
 count(*) filter(where c.user_id<>auth.uid() and c.created_at>coalesce(b.seen,'-infinity')) unread,
 bool_or(c.user_id=auth.uid()) participated,
 bool_or(c.mention_user_id=auth.uid() or auth.uid()=any(c.notify_ids)) mentioned
 from public.task_comments c where c.task_id=b.id) x
 cross join lateral (select max(a.created_at) changed,
 count(*) filter(where a.kind='delegate') children,
 bool_or(a.recipient=auth.uid() and a.kind='review') review,
 bool_or(a.recipient=auth.uid() and a.kind='request') requested,
 bool_or(a.actor=auth.uid() and a.kind in ('review','request')) waiting
 from public.task_actions a where a.task_id=b.id and a.kind<>'read'
 and not exists(select from public.task_actions r where r.task_id=b.id and r.reference_id=a.id and r.kind in ('approve','reject','answer','cancel'))) y
), chosen as (
 select *,count(*) over() as total from facts where case p_mode
 when 'mine' then assigned and stage<>'done'
 when 'review' then review when 'request' then requested when 'waiting' then waiting
 when 'mentions' then mentioned when 'following' then followed when 'delegated' then delegated
 when 'late' then (assigned or delegated) and stage not in ('done','blocked') and status<>'in_attesa' and due_date<(now() at time zone 'Europe/Rome')::date
 when 'unread' then unread>0 and (assigned or creator or followed or participated or mentioned)
 when 'rows' then p_ids is not null else false end
 order by greatest(latest,changed) desc nulls last,due_date,id limit 50 offset greatest(0,p_offset)
) select coalesce(jsonb_agg(chosen),'[]'::jsonb) from chosen
$$;
revoke all on function public.attivita_posta(uuid,text,int,uuid[]) from public,anon;
grant execute on function public.attivita_posta(uuid,text,int,uuid[]) to authenticated;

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
 or (u is distinct from t.assigned_to and u is distinct from t.created_by and not exists(select from public.task_comments c where c.user_id=u and c.task_id=t.id)
 and coalesce((select a.kind from public.task_actions a where a.task_id=t.id and a.recipient=u
 and a.kind in ('invite','watch','remove') order by a.created_at desc limit 1),'remove')='remove') then raise insufficient_privilege;end if;
 if u<>auth.uid() and u is distinct from new.mention_user_id then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(t.company_id,u,'task_mention','Menzione in una conversazione','Apri l’attività','/azienda/attivita?tab=posta&scheda='||t.id);
 end if;
 end loop;
 end if;return new;
end $$;

-- Sottoscrizioni INSERT filtrate da RLS. Il client mantiene il controllo periodico.
do $$
begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables)
 and not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='task_comments')
 and exists(select from pg_class where oid='public.task_comments'::regclass and relrowsecurity) then
  alter publication supabase_realtime add table public.task_comments;
  comment on table public.task_actions is 'attivita:realtime-aggiunto';
 end if;
end $$;
