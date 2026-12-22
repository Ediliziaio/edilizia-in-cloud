-- One entry per visible task. Reading Posta never dismisses global notifications.
create index if not exists notifications_task_mail on public.notifications(company_id,user_id,entity_id,created_at desc)
 where type='task_assigned' and entity_type='task' and not is_read and not is_dismissed;
create or replace function public.attivita_posta(p_company uuid,p_mode text,p_offset int default 0,p_ids uuid[] default null)
returns jsonb language sql stable security invoker set search_path='' as $$
with mine as (select auth.uid() as uid), base as (
 select t.id,t.title,t.status,t.priority,t.due_date,t.assigned_to,t.order_id,
 coalesce(s.stage,case when t.status='completata' then 'done' else 'active' end) stage,
 (select max(n.created_at) from public.notifications n
  where n.company_id=t.company_id and n.user_id=m.uid and n.type='task_assigned'
  and n.entity_type='task' and n.entity_id=t.id and not n.is_read and not n.is_dismissed
  and t.assigned_to=m.uid) assignment_at,
 t.assigned_to=m.uid as assigned, t.created_by=m.uid as creator,
 (select max(a.created_at) from public.task_actions a where a.task_id=t.id and a.actor=m.uid and a.kind='read') seen,
 (select a.kind from public.task_actions a where a.task_id=t.id and a.recipient=m.uid and a.kind in ('follow','unfollow','invite','watch','remove') order by a.created_at desc limit 1) following
 from public.tasks t cross join mine m left join public.company_task_statuses s on s.company_id=t.company_id and s.value=t.status
 where t.company_id=p_company and p_company=public.get_effective_company_id() and m.uid is not null
 and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and (p_ids is null or t.id=any(p_ids[1:100]))
), facts as (
 select b.*,x.*,y.*,
 coalesce(b.assignment_at>coalesce(b.seen,'-infinity'),false) new_assignment,
 (select count(*) from public.task_attachments f where f.task_id=b.id and f.company_id=p_company) files,
 (select count(*) from public.task_checklist_items v where v.task_id=b.id) checks,
 (select count(*) from public.task_checklist_items v where v.task_id=b.id and v.is_completed) checked,coalesce(b.following in ('follow','invite','watch'),false) followed,
 exists(select from public.task_actions d where d.kind='delegate' and d.id=b.id and d.actor=auth.uid()) delegated
 from base b
 cross join lateral (select count(*) messages,max(c.created_at) latest,
 count(*) filter(where c.user_id<>auth.uid() and c.created_at>coalesce(b.seen,'-infinity')) unread,
 bool_or(c.user_id=auth.uid()) participated,
 bool_or(c.mention_user_id=auth.uid() or auth.uid()=any(c.notify_ids) or exists(select from public.task_office_mentions om where om.comment_id=c.id and om.user_id=auth.uid())) mentioned
 from public.task_comments c where c.task_id=b.id) x
 cross join lateral (select max(a.created_at) changed,
 count(*) filter(where a.kind='delegate') children,
 coalesce(bool_or(a.recipient=auth.uid() and a.kind in ('review','request')
 and a.created_at>coalesce(b.seen,'-infinity')),false) new_request,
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
 when 'unread' then new_assignment or new_request or (unread>0 and (assigned or creator or followed or participated or mentioned))
 when 'rows' then p_ids is not null else false end
 order by greatest(latest,changed,assignment_at) desc nulls last,due_date,id limit 50 offset greatest(0,p_offset)
) select coalesce(jsonb_agg(chosen),'[]'::jsonb) from chosen
$$;
