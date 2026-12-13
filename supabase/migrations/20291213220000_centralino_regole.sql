set local lock_timeout='3s';
-- Le regole sono facoltative e legate alla configurazione effettiva della linea.
create table public.centralino_rules (
 company_id uuid not null references public.companies(id) on delete cascade,
 line_id uuid not null, route text not null, numero text not null, office text not null default '' check(length(office)<=80),
 mode text not null check(mode in ('always','office','closed','overflow','paused')),
 weekdays int[] not null check(weekdays <@ array[1,2,3,4,5,6,7] and cardinality(weekdays)>0),
 starts int not null check(starts between 0 and 1439), ends int not null check(ends between 0 and 1439 and starts<>ends),
 ring_seconds int not null check(ring_seconds between 5 and 90), holidays date[] not null default '{}',
 missed_task boolean not null default false, owner_id uuid not null, updated_at timestamptz not null default now(),
 primary key(company_id,line_id)
);
alter table public.centralino_rules enable row level security;
revoke all on public.centralino_rules from public,anon,authenticated;
grant select on public.centralino_rules to authenticated, service_role;
create policy centralino_view_rules on public.centralino_rules for select to authenticated using
 (public.has_permission_for_company((select auth.uid()),'can_view_marketing_ai_agent',company_id));

create function public.centralino_save_rule(p_company uuid,p_line uuid,p_route text,p_rule jsonb,p_version timestamptz default null)
returns public.centralino_rules language plpgsql security definer set search_path='' as $$
declare l record; old_version timestamptz; result public.centralino_rules;
begin
 if not coalesce(public.centralino_can_dial(p_company) and public.get_my_company_id()=p_company
   and public.has_role(auth.uid(),'company_admin'),false) then raise exception 'Accesso negato'; end if;
 select * into strict l from public.centralino_lines(p_company) where line_id=p_line and route=p_route;
 perform pg_advisory_xact_lock(hashtextextended(p_line::text,0));
 select updated_at into old_version from public.centralino_rules where company_id=p_company and line_id=p_line;
 if old_version is distinct from p_version then raise exception 'Configurazione modificata. Ricaricare.'; end if;
 if (p_rule->>'missed_task')::boolean and not public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company)
 then raise exception 'Permesso attività necessario'; end if;
 insert into public.centralino_rules(company_id,line_id,route,numero,office,mode,weekdays,starts,ends,ring_seconds,holidays,missed_task,owner_id)
 values(p_company,p_line,l.route,l.numero,trim(p_rule->>'office'),p_rule->>'mode',
 array(select jsonb_array_elements_text(p_rule->'weekdays')::int),(p_rule->>'starts')::int,(p_rule->>'ends')::int,
 (p_rule->>'ring_seconds')::int,array(select jsonb_array_elements_text(p_rule->'holidays')::date),
 (p_rule->>'missed_task')::boolean,auth.uid())
 on conflict(company_id,line_id) do update set route=excluded.route,numero=excluded.numero,office=excluded.office,
 mode=excluded.mode,weekdays=excluded.weekdays,starts=excluded.starts,ends=excluded.ends,ring_seconds=excluded.ring_seconds,
 holidays=excluded.holidays,missed_task=excluded.missed_task,owner_id=excluded.owner_id,updated_at=clock_timestamp()
 returning * into result;
 return result;
end $$;
revoke all on function public.centralino_save_rule from public,anon;
grant execute on function public.centralino_save_rule to authenticated;

-- Risposta in ingresso Fish. Lo squillo e il ritorno agli interni sono di competenza del PBX.
create function public.centralino_fish_open(p_company uuid,p_line uuid,p_now timestamptz default now())
returns boolean language plpgsql stable security definer set search_path='' as $$
declare r public.centralino_rules; local_time timestamp:=p_now at time zone 'Europe/Rome';
 minute_no int:=extract(hour from local_time)::int*60+extract(minute from local_time)::int;
 work_date date:=local_time::date; working boolean; fingerprint text;
begin
 select * into r from public.centralino_rules where company_id=p_company and line_id=p_line;
 if not found then return true; end if;
 select md5(concat_ws('|',n.id,n.numero,n.agent_id,n.provider,n.elevenlabs_phone_id,f.fish_phone_id,f.supports_outbound,n.capacita))
 into fingerprint from public.ai_phone_numbers_v2 n join public.ai_fish_numbers f
 on f.phone_id=n.id and f.company_id=n.company_id and f.agent_id=n.agent_id
 where n.id=p_line and n.company_id=p_company and n.attivo;
 if r.route is distinct from fingerprint or r.mode='paused' then return false; end if;
 if r.mode in ('always','overflow') then return true; end if;
 if r.starts>r.ends and minute_no<r.ends then work_date:=work_date-1; end if;
 working:=extract(isodow from work_date)::int=any(r.weekdays) and not(work_date=any(r.holidays))
   and not(local_time::date=any(r.holidays)) and
   case when r.starts<r.ends then minute_no>=r.starts and minute_no<r.ends
   else minute_no>=r.starts or minute_no<r.ends end;
 return case when r.mode='office' then working else not working end;
end $$;
revoke all on function public.centralino_fish_open from public,anon,authenticated;
grant execute on function public.centralino_fish_open to service_role;

-- Una sola attività per sessione e azienda. Non scatta sui tentativi in uscita.
create table public.centralino_missed (
 company_id uuid not null references public.companies(id) on delete cascade,
 event_key text not null, task_id uuid references public.tasks(id) on delete set null,
 created_at timestamptz not null default now(),primary key(company_id,event_key)
);
alter table public.centralino_missed enable row level security;
revoke all on public.centralino_missed from public,anon,authenticated;
grant select on public.centralino_missed to authenticated;
create policy centralino_read_missed on public.centralino_missed for select to authenticated using
 (public.has_permission_for_company((select auth.uid()),'can_view_orders',company_id)
 and public.has_permission_for_company((select auth.uid()),'can_view_marketing_ai_agent',company_id));

create function public.centralino_missed_action() returns trigger
language plpgsql security definer set search_path='' as $$
declare r public.centralino_rules; k text; task uuid; dest text; caller text;
begin
 if tg_table_name='human_call_logs' then
   if auth.uid() is not null and (new.user_id is distinct from auth.uid()
      or public.centralino_can_dial(new.company_id) is not true) then return new; end if;
   if new.direction is distinct from 'inbound' or coalesce(new.status,'') not in ('no_answer','busy','missed') then return new; end if;
   dest:=new.to_number; caller:=new.from_number; k:='web:'||coalesce(nullif(new.telnyx_session_id,''),new.id::text);
 else
   if new.canale is distinct from 'voce' or new.direzione is distinct from 'inbound'
     or coalesce(new.stato,'') not in ('no_answer','no_risposta','occupato','busy','missed') then return new; end if;
   dest:=new.numero_chiamato;caller:=new.numero_chiamante;k:='ai:'||new.id::text;
 end if;
 if caller is null or caller !~ '^\+[1-9][0-9]{6,14}$' then return new; end if;
 select * into r from public.centralino_rules where company_id=new.company_id and numero=dest and missed_task order by updated_at desc limit 1;
 if not found or not public.has_permission_for_company(r.owner_id,'can_view_marketing_ai_agent',r.company_id)
 or not public.has_permission_for_company(r.owner_id,'can_edit_orders',r.company_id) then return new; end if;
 if not exists(select from public.ai_phone_numbers_v2 n left join public.ai_fish_numbers f
    on f.phone_id=n.id and f.company_id=n.company_id and f.agent_id=n.agent_id
    where n.company_id=r.company_id and n.id=r.line_id and n.attivo
    and md5(concat_ws('|',n.id,n.numero,n.agent_id,n.provider,n.elevenlabs_phone_id,f.fish_phone_id,f.supports_outbound,n.capacita))=r.route)
 and not exists(select from public.virtual_phone_numbers v where v.company_id=r.company_id and v.id=r.line_id and v.is_active
    and v.capabilities->>'voice'='true' and md5(concat_ws('|',v.id,v.phone_number,v.telnyx_phone_id))=r.route) then return new; end if;
 insert into public.centralino_missed(company_id,event_key) values(r.company_id,k) on conflict do nothing;
 if not found then return new; end if;
 insert into public.tasks(company_id,title,notes,created_by,assigned_to,due_date,priority,status)
 values(r.company_id,'Richiamare · chiamata persa','Numero: '||caller||E'\nLinea: '||r.numero,
 r.owner_id,r.owner_id,(now() at time zone 'Europe/Rome')::date,'normale','da_fare') returning id into task;
 update public.centralino_missed set task_id=task where company_id=r.company_id and event_key=k;
 begin
   if not exists (select from public.user_notification_preferences where user_id=r.owner_id and task_assigned_in_app=false) then
     perform public.create_notification(r.company_id,r.owner_id,'task_assigned','Chiamata persa',
       'Apri le attività per richiamare oggi.','task',task,'/azienda/attivita');
   end if;
 exception when others then
   raise warning 'Centralino: notifica non generata (%)',sqlstate;
 end;
 return new;
exception when others then
 raise warning 'Centralino: attività non generata (%)',sqlstate;
 return new;
end $$;
revoke all on function public.centralino_missed_action from public,anon,authenticated;
create trigger centralino_web_missed after insert or update of status on public.human_call_logs
 for each row execute function public.centralino_missed_action();
create trigger centralino_ai_missed after insert or update of stato on public.ai_conversations_v2
 for each row execute function public.centralino_missed_action();

create function public.centralino_metrics(p_company uuid,p_days int)
returns jsonb language sql stable security invoker set search_path='' as $$
 with days as (select (now() at time zone 'Europe/Rome')::date-i as d from generate_series(0,least(greatest(p_days,1),90)-1) i),
 events as (
 select started_at as stamp,false as ai,status as state,duration_seconds as seconds,null::numeric as cost
 from public.human_call_logs where company_id=p_company and started_at>=(select min(d) from days)::timestamp at time zone 'Europe/Rome'
 union all
 select coalesce(iniziata_il,creato_il),true,stato,durata_secondi,costo_crediti
 from public.ai_conversations_v2 where company_id=p_company and canale='voce'
 and coalesce(iniziata_il,creato_il)>=(select min(d) from days)::timestamp at time zone 'Europe/Rome'
 ), totals as (
 select d,count(stamp) as total,count(stamp) filter(where ai) as ai,
 count(stamp) filter(where state in ('missed','no_answer','no_risposta','busy','occupato')) as missed,
 count(stamp) filter(where state in ('completed','completata')) as completed,
 coalesce(sum(seconds) filter(where ai),0) as ai_seconds,
 coalesce(sum(cost),0) as cost,count(stamp) filter(where ai and cost is null) as unpriced
 from days left join events on (stamp at time zone 'Europe/Rome')::date=d group by d
 ) select jsonb_agg(to_jsonb(totals) order by d) from totals
$$;
revoke all on function public.centralino_metrics from public,anon;
grant execute on function public.centralino_metrics to authenticated;
