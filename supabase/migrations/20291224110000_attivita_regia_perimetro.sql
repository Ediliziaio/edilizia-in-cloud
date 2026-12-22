-- Regia: aggregati facoltativi sul perimetro filtrato, prima della paginazione.
-- Ripristino dopo il rollback del client: rieseguire 20290824100000_attivita_elenco_pagina.sql.
set local lock_timeout = '3s';
create or replace function public.attivita_elenco_pagina(
 p_company uuid,p_filters jsonb default '{}'::jsonb,p_offset integer default 0,
 p_limit integer default 50,p_team boolean default false,p_today date default current_date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; team boolean; timezone_name text;
begin
 if auth.uid() is null or p_company is distinct from public.get_effective_company_id()
 or public.utente_bloccato() or public.utente_e_cliente_esterno() then
 raise exception 'Azienda non disponibile' using errcode='42501';end if;
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>1000000 or p_limit<1 or p_limit>100 then
 raise exception 'Pagina non valida' using errcode='22023';end if;
 p_filters:=jsonb_build_object('status','active')||coalesce(p_filters,'{}'::jsonb);
 timezone_name:=coalesce(p_filters->>'timezone','Europe/Rome');
 if not exists(select 1 from pg_catalog.pg_timezone_names where name=timezone_name) then raise exception 'Fuso orario non valido' using errcode='22023';end if;
 team:=coalesce(p_team,false) and (public.e_amministratore_di(p_company)
 or public.has_permission_for_company(auth.uid(),'can_view_team_tasks',p_company));
 with base as materialized (
 select t.id,t.title,t.notes,t.status,t.priority,t.category,t.assigned_to,t.due_date,t.completed_at,
 t.sort_order,t.created_at,
 coalesce(s.stage,case t.status when 'completata' then 'done' when 'in_attesa' then 'blocked'
 when 'in_revisione' then 'review' when 'da_fare' then 'todo' else 'active' end) stage,
 coalesce(s.order_index,case t.status when 'in_attesa' then 5 when 'da_fare' then 10
 when 'in_corso' then 20 when 'in_revisione' then 30 when 'completata' then 40 else 1000 end) status_order,
 trim(coalesce(p.first_name,'')||' '||coalesce(p.last_name,'')) assignee_name,
 trim(coalesce(p.last_name,'')||' '||coalesce(p.first_name,'')) assignee_sort,
 coalesce(o.order_code,'')||' '||coalesce(o.description,'') order_search
 from public.tasks t
 left join public.company_task_statuses s on s.company_id=t.company_id and s.value=t.status
 left join public.profiles p on p.id=t.assigned_to and p.company_id=t.company_id
 left join public.orders o on o.id=t.order_id and o.company_id=t.company_id
 where t.company_id=p_company
 and (team or exists(select 1 from public.tasks_personali_e_aree mine where mine.id=t.id))
 and (t.order_id is null or not exists(select 1 from public.orders archived where archived.id=t.order_id and archived.company_id=p_company and archived.deleted_at is not null))
 ), scoped as materialized (
 select * from base where
 (nullif(p_filters->>'fromDay','') is null or due_date::date >= (p_filters->>'fromDay')::date)
 and (nullif(p_filters->>'toDay','') is null or due_date::date <= (p_filters->>'toDay')::date)
 and (coalesce(p_filters->>'priority','all')='all' or priority=p_filters->>'priority')
 and (coalesce(p_filters->>'category','all')='all' or category=p_filters->>'category')
 and (coalesce(p_filters->>'source','all')='all' or p_filters->>'source'='marketing' and category in('marketing','contatti','opportunita')
 or p_filters->>'source'='cantieri' and coalesce(category,'') not in('marketing','contatti','opportunita'))
 and (coalesce(p_filters->>'assignee','all')='all' or assigned_to::text=p_filters->>'assignee')
 and (coalesce(trim(p_filters->>'search'),'')='' or strpos(lower(coalesce(title,'')||' '||coalesce(notes,'')||' '||assignee_name||' '||order_search),lower(trim(p_filters->>'search')))>0)
 ), filtered as materialized (
 select * from scoped where
 (coalesce(p_filters->>'status','active')='all'
 or p_filters->>'status'='active' and stage<>'done'
 or p_filters->>'status'='review-stage' and stage='review'
 or p_filters->>'status'='completed-week' and stage='done' and (completed_at at time zone timezone_name)>=date_trunc('week',p_today::timestamp) and (completed_at at time zone timezone_name)<date_trunc('week',p_today::timestamp)+interval '7 days'
 or p_filters->>'status'='overdue' and stage not in('done','blocked') and due_date::date<p_today
 or p_filters->>'status'='expiring' and stage not in('done','blocked') and due_date::date>=p_today and due_date::date<p_today+2
 or p_filters->>'status'='blocked-overdue' and stage='blocked' and due_date::date<p_today
 or p_filters->>'status'='undated' and due_date is null
 or p_filters->>'status' not in('all','active','review-stage','completed-week','overdue','expiring','blocked-overdue','undated') and status=p_filters->>'status')
 ), counters as (
 select * from scoped where p_filters->>'scopeStats'='true'
 union all
 select * from base where (p_filters->>'scopeStats') is distinct from 'true'
 ), page as (
 select id from filtered order by
 case when p_filters->>'sort'='title' and p_filters->>'direction'='asc' then title end asc,
 case when p_filters->>'sort'='title' and p_filters->>'direction'='desc' then title end desc,
 case when p_filters->>'sort'='assignee' and p_filters->>'direction'='asc' then nullif(assignee_sort,'') end asc nulls last,
 case when p_filters->>'sort'='assignee' and p_filters->>'direction'='desc' then nullif(assignee_sort,'') end desc nulls last,
 case when p_filters->>'sort'='priority' and p_filters->>'direction'='asc' then array_position(array['bassa','normale','alta','urgente'],priority) end asc nulls last,
 case when p_filters->>'sort'='priority' and p_filters->>'direction'='desc' then array_position(array['bassa','normale','alta','urgente'],priority) end desc nulls last,
 case when p_filters->>'sort'='due_date' and p_filters->>'direction'='asc' then due_date end asc nulls last,
 case when p_filters->>'sort'='due_date' and p_filters->>'direction'='desc' then due_date end desc nulls last,
 case when p_filters->>'sort'='status' and p_filters->>'direction'='asc' then status_order end asc,
 case when p_filters->>'sort'='status' and p_filters->>'direction'='desc' then status_order end desc,
 sort_order asc nulls last,created_at desc,id asc offset p_offset limit p_limit
 )
 select jsonb_build_object('ids',coalesce((select jsonb_agg(id) from page),'[]'::jsonb),
 'total',(select count(*) from base),'filtered_total',(select count(*) from filtered),
 'stats',(select jsonb_build_object('active',count(*) filter(where stage<>'done'),
 'inReview',count(*) filter(where stage='review'),
 'overdue',count(*) filter(where stage not in('done','blocked') and due_date::date<p_today),
 'expiring',count(*) filter(where stage not in('done','blocked') and due_date::date>=p_today and due_date::date<p_today+2),
 'completedThisWeek',count(*) filter(where stage='done' and (completed_at at time zone timezone_name)>=date_trunc('week',p_today::timestamp) and (completed_at at time zone timezone_name)<date_trunc('week',p_today::timestamp)+interval '7 days')) from counters),
 'columns',case when p_filters->>'columns'='true' then
   (select coalesce(jsonb_object_agg(k,n),'{}') from (select status k,count(*) n from filtered where status is not null group by status) q) end,
 'report',case when p_filters->>'report'='true' then (
   select jsonb_build_object(
     'total',count(*),'completed',count(*) filter(where stage='done'),
     'avgHours',round(avg(extract(epoch from completed_at-created_at)/3600)
        filter(where stage='done' and completed_at>=created_at)),
     'sample',count(*) filter(where stage='done' and completed_at>=created_at),
     'days',(select coalesce(jsonb_object_agg(k,n),'{}') from (
       select (completed_at at time zone timezone_name)::date k,count(*) n from scoped
        where stage='done' and (completed_at at time zone timezone_name)::date between p_today-13 and p_today group by 1) q),
     'statuses',(select coalesce(jsonb_object_agg(k,n),'{}') from (select status k,count(*) n from scoped where status is not null group by status) q),
     'priorities',(select coalesce(jsonb_object_agg(k,n),'{}') from (select coalesce(priority,'normale') k,count(*) n from scoped group by 1) q),
     'categories',(select coalesce(jsonb_object_agg(k,n),'{}') from (select coalesce(category,'generale') k,count(*) n from scoped group by 1 order by 2 desc,1 limit 6) q)
   ) from scoped
 ) end,
 'statuses',coalesce((select jsonb_agg(status order by status) from(select distinct status from base where status is not null)x),'[]'::jsonb),
 'assignees',coalesce((select jsonb_agg(jsonb_build_object('id',assigned_to,'name',assignee_name) order by assignee_name) from(select distinct assigned_to,assignee_name from base where assigned_to is not null and assignee_name<>'')x),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.attivita_elenco_pagina(uuid,jsonb,integer,integer,boolean,date) from public,anon;
grant execute on function public.attivita_elenco_pagina(uuid,jsonb,integer,integer,boolean,date) to authenticated;
