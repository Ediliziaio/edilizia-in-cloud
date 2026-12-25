-- Attività: la posta (attivita_posta) e l'elenco (attivita_elenco_pagina).
--
-- Misurato il 24/12/2026 in produzione, 1.420 attività: posta 0,7 s, elenco 1,0 s; le stesse funzioni senza
-- regole di accesso impiegano 21 e 71 ms.
--   · posta: commenti, allegati, spunte, richieste e avvisi hanno ognuno regole che rileggono l'attività madre
--     con le sue. Postgres preparava oltre 2.500 sottopiani a ogni chiamata, anche per 50 righe. Ora le attività
--     visibili si leggono una volta sola con le regole di chi chiama, e il resto si legge solo per quelle.
--   · elenco: la commessa di ogni attività si rileggeva con tutte le regole (0,48 s) solo per la ricerca, anche
--     senza cercare; e «è mia o del mio ufficio» rileggeva la stessa attività una seconda volta.
-- Stesse firme, stessi permessi, stesse risposte.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La definizione che si sostituisce resta qui: supabase/rollback/20300130100400_attivita_posta_ed_elenco_rapidi.sql rimette esattamente quella.
create table if not exists private.definizioni_sostituite(
  versione text not null, oggetto text not null, definizione text not null, conservata_il timestamptz not null default now(),
  primary key(versione,oggetto));
alter table private.definizioni_sostituite enable row level security;
revoke all on private.definizioni_sostituite from public,anon,authenticated;
insert into private.definizioni_sostituite(versione,oggetto,definizione)
  select '20300130100400',p.oid::regprocedure::text,pg_get_functiondef(p.oid) from pg_proc p
   where p.oid in ('public.attivita_posta(uuid,text,integer,uuid[])'::regprocedure,'public.attivita_elenco_pagina(uuid,jsonb,integer,integer,boolean,date)'::regprocedure)
     and to_regprocedure('private.attivita_posta_dati(uuid,text,integer,boolean,uuid[],uuid[])') is null
  on conflict do nothing;

do $guardia$
declare v_posta text; v_elenco text;
begin
  select md5(prosrc) into v_posta from pg_proc where oid='public.attivita_posta(uuid,text,integer,uuid[])'::regprocedure;
  select md5(prosrc) into v_elenco from pg_proc where oid='public.attivita_elenco_pagina(uuid,jsonb,integer,integer,boolean,date)'::regprocedure;
  if to_regprocedure('private.attivita_posta_dati(uuid,text,integer,boolean,uuid[],uuid[])') is null
     and (v_posta<>'f1c86cbd721423b87c04de2641ff0b8b' or v_elenco<>'b5a4be2faea13399999e3507b9e602d4') then
    raise exception 'attivita_posta o attivita_elenco_pagina sono cambiate: questa correzione va riscritta sul testo nuovo';
  end if;
end $guardia$;

-- Legge ciò che sta attorno alle attività già passate dalle regole. Non decide chi vede cosa: p_visibili e
-- p_delegate arrivano da attivita_posta, che le legge con i permessi di chi chiama. Le condizioni che le regole
-- mettono in più sulle tabelle collegate sono riscritte qui, una per una.
create or replace function private.attivita_posta_dati(p_company uuid,p_mode text,p_offset integer,p_richieste boolean,p_visibili uuid[],p_delegate uuid[])
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_uid uuid:=auth.uid(); v_membro boolean;
begin
 if v_uid is null or p_company is null or p_company is distinct from public.get_effective_company_id()
 or public.utente_bloccato() or public.utente_e_cliente_esterno() then return '[]'::jsonb; end if;
 -- Stati, commenti, allegati e spunte li vede chi ha questa azienda nel proprio profilo.
 v_membro:=exists(select 1 from public.profiles p where p.id=v_uid and p.company_id=p_company);
 return (
with base as (
 select t.id,t.title,t.status,t.priority,t.due_date,t.assigned_to,t.order_id,
 coalesce(s.stage,case when t.status='completata' then 'done' else 'active' end) stage,
 (select max(n.created_at) from public.notifications n
  where n.company_id=t.company_id and n.user_id=v_uid and n.type='task_assigned'
  and n.entity_type='task' and n.entity_id=t.id and not n.is_read and not n.is_dismissed
  and t.assigned_to=v_uid
  and (n.programmazione_dedup is null or coalesce(n.programmazione_visibile,true))
  and public.commercial_row_access(n.company_id,to_jsonb(n.*))) assignment_at,
 t.assigned_to=v_uid as assigned, t.created_by=v_uid as creator,
 (select max(a.created_at) from public.task_actions a where a.task_id=t.id and a.company_id=p_company and a.actor=v_uid and a.kind='read') seen,
 (select a.kind from public.task_actions a where a.task_id=t.id and a.company_id=p_company and a.recipient=v_uid and a.kind in ('follow','unfollow','invite','watch','remove')
  and (a.kind not in ('follow','unfollow') or a.actor=v_uid) order by a.created_at desc limit 1) following
 from public.tasks t left join public.company_task_statuses s on v_membro and s.company_id=t.company_id and s.value=t.status
 where t.company_id=p_company and t.id=any(p_visibili)
), facts as (
 select b.*,x.*,y.*,
 coalesce(b.assignment_at>coalesce(b.seen,'-infinity'),false) new_assignment,
 (select count(*) from public.task_attachments f where v_membro and f.task_id=b.id and f.company_id=p_company
  and public.commercial_ancestor_access(f.company_id,to_jsonb(f.*))) files,
 (select count(*) from public.task_checklist_items v where v_membro and v.task_id=b.id
  and public.commercial_ancestor_access(null::uuid,to_jsonb(v.*))) checks,
 (select count(*) from public.task_checklist_items v where v_membro and v.task_id=b.id and v.is_completed
  and public.commercial_ancestor_access(null::uuid,to_jsonb(v.*))) checked,coalesce(b.following in ('follow','invite','watch'),false) followed,
 coalesce(b.id=any(p_delegate),false) delegated
 from base b
 cross join lateral (select count(*) messages,max(c.created_at) latest,
 count(*) filter(where c.user_id<>v_uid and c.created_at>coalesce(b.seen,'-infinity')) unread,
 bool_or(c.user_id=v_uid) participated,
 bool_or(c.mention_user_id=v_uid or v_uid=any(c.notify_ids) or exists(select from public.task_office_mentions om where om.comment_id=c.id and om.user_id=v_uid)) mentioned
 from public.task_comments c where v_membro and c.task_id=b.id and public.commercial_ancestor_access(null::uuid,to_jsonb(c.*))) x
 cross join lateral (select max(a.created_at) changed,
 count(*) filter(where a.kind='delegate') children,
 coalesce(bool_or(a.recipient=v_uid and a.kind in ('review','request')
 and a.created_at>coalesce(b.seen,'-infinity')),false) new_request,
 bool_or(a.recipient=v_uid and a.kind='review') review,
 bool_or(a.recipient=v_uid and a.kind='request') requested,
 bool_or(a.actor=v_uid and a.kind in ('review','request')) waiting
 from public.task_actions a where a.task_id=b.id and a.company_id=p_company and a.kind<>'read'
 and (a.kind not in ('follow','unfollow') or a.actor=v_uid)
 and not exists(select from public.task_actions r where r.task_id=b.id and r.company_id=p_company and r.reference_id=a.id and r.kind in ('approve','reject','answer','cancel'))) y
), chosen as (
 select *,count(*) over() as total from facts where case p_mode
 when 'mine' then assigned and stage<>'done'
 when 'review' then review when 'request' then requested when 'waiting' then waiting
 when 'mentions' then mentioned when 'following' then followed when 'delegated' then delegated
 when 'late' then (assigned or delegated) and stage not in ('done','blocked') and status<>'in_attesa' and due_date<(now() at time zone 'Europe/Rome')::date
 when 'unread' then new_assignment or new_request or (unread>0 and (assigned or creator or followed or participated or mentioned))
 when 'rows' then p_richieste else false end
 order by greatest(latest,changed,assignment_at) desc nulls last,due_date,id limit 50 offset greatest(0,p_offset)
) select coalesce(jsonb_agg(chosen),'[]'::jsonb) from chosen);
end $function$;

revoke all on function private.attivita_posta_dati(uuid,text,integer,boolean,uuid[],uuid[]) from public,anon;
grant execute on function private.attivita_posta_dati(uuid,text,integer,boolean,uuid[],uuid[]) to authenticated,service_role;

create or replace function public.attivita_posta(p_company uuid,p_mode text,p_offset integer default 0,p_ids uuid[] default null::uuid[])
returns jsonb language plpgsql stable set search_path to ''
as $function$
declare v_visibili uuid[]; v_delegate uuid[]; v_ids uuid[]:=p_ids[1:100];
begin
 if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
 or public.utente_bloccato() or public.utente_e_cliente_esterno() then return '[]'::jsonb; end if;
 -- execute … using: il piano si fa sui valori veri. Un piano generico, qui, dopo la quinta chiamata rileggerebbe tutto.
 if p_ids is null then
  execute 'select array_agg(t.id) from public.tasks t where t.company_id=$1' into v_visibili using p_company;
  execute 'select array_agg(d.id) from public.task_actions d where d.company_id=$1 and d.actor=$2 and d.kind=''delegate''' into v_delegate using p_company,auth.uid();
 else
  execute 'select array_agg(t.id) from public.tasks t where t.company_id=$1 and t.id=any($2)' into v_visibili using p_company,v_ids;
  execute 'select array_agg(d.id) from public.task_actions d where d.company_id=$1 and d.actor=$2 and d.kind=''delegate'' and d.id=any($3)' into v_delegate using p_company,auth.uid(),v_ids;
 end if;
 if v_visibili is null then return '[]'::jsonb; end if;
 return private.attivita_posta_dati(p_company,p_mode,p_offset,p_ids is not null,v_visibili,v_delegate);
end $function$;

revoke all on function public.attivita_posta(uuid,text,integer,uuid[]) from public,anon;
grant execute on function public.attivita_posta(uuid,text,integer,uuid[]) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.attivita_elenco_pagina(p_company uuid, p_filters jsonb DEFAULT '{}'::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50, p_team boolean DEFAULT false, p_today date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare result jsonb; team boolean; timezone_name text;
begin
 if auth.uid() is null or p_company is distinct from public.get_effective_company_id()
 or public.utente_bloccato() or public.utente_e_cliente_esterno() then
 raise exception 'Azienda non disponibile' using errcode='42501';end if;
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>1000000 or p_limit<1 or p_limit>100 then
 raise exception 'Pagina non valida' using errcode='22023';end if;
 p_filters:=jsonb_build_object('status','active')||coalesce(p_filters,'{}'::jsonb);
 timezone_name:=coalesce(p_filters->>'timezone','Europe/Rome');
 -- L'elenco dei fusi si legge dal disco a ogni chiamata (decine di ms): quello di tutti i giorni si conosce già.
 if timezone_name<>'Europe/Rome' and not exists(select 1 from pg_catalog.pg_timezone_names where name=timezone_name) then raise exception 'Fuso orario non valido' using errcode='22023';end if;
 team:=coalesce(p_team,false) and (public.e_amministratore_di(p_company)
 or public.has_permission_for_company(auth.uid(),'can_view_team_tasks',p_company));
 with commesse as materialized (
 -- Servono solo alla ricerca. Prima si rileggevano per ogni attività, con tutte le regole, anche senza cercare.
 select o.id,coalesce(o.order_code,'')||' '||coalesce(o.description,'') testo
 from public.orders o where o.company_id=p_company and coalesce(trim(p_filters->>'search'),'')<>''
 ), base as materialized (
 select t.id,t.title,t.notes,t.status,case when t.priority in ('bassa','alta','urgente') then t.priority else 'normale' end as priority,t.category,t.assigned_to,t.due_date,t.completed_at,
 t.sort_order,t.created_at,
 coalesce(s.stage,case t.status when 'completata' then 'done' when 'in_attesa' then 'blocked'
 when 'in_revisione' then 'review' when 'da_fare' then 'todo' else 'active' end) stage,
 coalesce(s.order_index,case t.status when 'in_attesa' then 5 when 'da_fare' then 10
 when 'in_corso' then 20 when 'in_revisione' then 30 when 'completata' then 40 else 1000 end) status_order,
 trim(coalesce(p.first_name,'')||' '||coalesce(p.last_name,'')) assignee_name,
 trim(coalesce(p.last_name,'')||' '||coalesce(p.first_name,'')) assignee_sort,
 coalesce(o.testo,' ') order_search
 from public.tasks t
 left join public.company_task_statuses s on s.company_id=t.company_id and s.value=t.status
 left join public.profiles p on p.id=t.assigned_to and p.company_id=t.company_id
 left join commesse o on o.id=t.order_id
 where t.company_id=p_company
 -- La stessa condizione della vista tasks_personali_e_aree, senza rileggere la riga che si ha già in mano.
 and (team or t.assigned_to=(select auth.uid()) or (t.ufficio_id is not null and public.utente_in_ufficio((select auth.uid()),t.ufficio_id)))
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
end $function$;

revoke all on function public.attivita_elenco_pagina(uuid,jsonb,integer,integer,boolean,date) from public,anon;
grant execute on function public.attivita_elenco_pagina(uuid,jsonb,integer,integer,boolean,date) to authenticated,service_role;
