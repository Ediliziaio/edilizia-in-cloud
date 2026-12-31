-- Solo conteggi dei record leggibili dal chiamante. Nessun dato di contatto o messaggio.
create or replace function public.automation_diagnostics(p_company uuid)
returns table(flow_id uuid, name text, unresolved bigint, overdue bigint,
  errors bigint, empty_notifications bigint, blocked_draft boolean)
language sql stable security invoker set search_path = '' as $$
  with logs as (
    select l.flow_id, count(*) filter(where l.status='error') as errors,
      count(*) filter(where l.status='success' and l.output_json->>'action'='send_notification'
        and l.output_json->>'recipients'='0') as empty_notifications
    from public.automation_execution_log l
    where l.company_id=p_company and l.created_at >= now()-interval '24 hours'
    group by l.flow_id
  ), failures as (
    select d.flow_id,count(*) as unresolved from public.automation_dead_letter d
    where d.company_id=p_company and d.resolved_at is null group by d.flow_id
  ), late as (
    select q.flow_id,count(*) as overdue from public.automation_queue q
    where q.company_id=p_company and q.status='pending' and q.execute_at<now()-interval '15 minutes'
    group by q.flow_id
  ), results as (
    select f.id, f.name::text, coalesce(d.unresolved,0) as unresolved,
      case when f.status='published' then coalesce(q.overdue,0) else 0 end as overdue,
      coalesce(l.errors,0) as errors, coalesce(l.empty_notifications,0) as empty_notifications,
      f.draft_graph is not null and exists (
        select 1 from public.automation_enrollments e where e.company_id=p_company
          and e.flow_id=f.id and e.status in ('active','waiting','paused')
      ) as blocked_draft
    from public.automation_flows f
    left join logs l on l.flow_id=f.id left join failures d on d.flow_id=f.id left join late q on q.flow_id=f.id
    where f.company_id=p_company and f.deleted_at is null
  )
  select * from results r where r.unresolved+r.overdue+r.errors+r.empty_notifications>0 or r.blocked_draft
    order by r.unresolved desc,r.overdue desc,r.empty_notifications desc,r.errors desc,r.name,r.id;
$$;
revoke all on function public.automation_diagnostics(uuid) from public,anon;
grant execute on function public.automation_diagnostics(uuid) to authenticated;
