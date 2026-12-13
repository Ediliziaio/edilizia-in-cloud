-- Gli aggregati e la ricerca rispettano le stesse RLS dello storico.
create or replace function public.centralino_history(p_company uuid, p_kind text default null,
 p_agent uuid default null, p_search text default '', p_outcome text default 'all',
 p_offset int default 0, p_today boolean default false,p_stats boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
with bounds as (
 select (now() at time zone 'Europe/Rome')::date as d
), calls as (
 select h.id, 'human' as kind,h.started_at as stamp,h.status as state,h.duration_seconds as seconds,
 h.contact_id,h.customer_id,h.contact_name as fallback,h.user_name as who,
 case when h.direction='inbound' then h.from_number else h.to_number end as phone,
 null::text as summary,to_jsonb(h) as payload
 from public.human_call_logs h
 where h.company_id=p_company and p_agent is null and (p_kind is null or p_kind='human')
 union all
 select a.id,'ai',coalesce(a.iniziata_il,a.creato_il),a.stato::text,a.durata_secondi,
 a.contact_id,a.customer_id,null,'Agente AI',
 case when a.direzione='outbound' then a.numero_chiamato else a.numero_chiamante end,
 a.riassunto,to_jsonb(a)
 from (select id,agent_id,voice_provider,direzione,numero_chiamante,numero_chiamato,stato,
 durata_secondi,iniziata_il,creato_il,contact_id,customer_id,audio_url,riassunto,
 elevenlabs_conversation_id,sentiment,costo_crediti from public.ai_conversations_v2
 where company_id=p_company and canale='voce' and (p_kind is null or p_kind='ai')
 and (p_agent is null or agent_id=p_agent)) a
), filtered as not materialized (
 select c.*,coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name,p.business_name)),''),
 nullif(trim(concat_ws(' ',m.first_name,m.last_name)),''),c.fallback,'') as party
 from calls c cross join bounds b
 left join public.profiles p on p.company_id=p_company and p.id=c.customer_id
 left join public.marketing_contacts m on m.company_id=p_company and m.id=c.contact_id
 where (not p_today or (stamp>=b.d::timestamp at time zone 'Europe/Rome'
 and stamp<(b.d+1)::timestamp at time zone 'Europe/Rome'))
 and case p_outcome when 'all' then true when 'missed' then state in ('no_answer','no_risposta','occupato','busy','missed')
 when 'Completata' then state in ('completed','completata')
 when 'In corso' then state in ('active','in_progress','in_corso')
 when 'Fallita' then state in ('failed','fallita') else false end
)
select case when p_stats then (select jsonb_build_object('total',count(*),
 'missed',count(*) filter(where state in ('no_answer','no_risposta','occupato','busy','missed')),
 'completed',count(*) filter(where state in ('completed','completata')),
 'seconds',coalesce(sum(seconds),0)) from filtered)
else (select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'name',party,'row',payload) order by stamp desc,kind,id),'[]'::jsonb)
 from (select * from filtered where coalesce(trim(p_search),'')='' or
 strpos(lower(concat_ws(' ',phone,party,who,summary)),lower(trim(p_search)))>0
 order by stamp desc,kind,id limit 100 offset greatest(0,p_offset)) page) end
$$;
revoke all on function public.centralino_history from public,anon;
grant execute on function public.centralino_history to authenticated;

-- Solo metadati delle linee. Le associazioni Fish e le credenziali rimangono private.
create or replace function public.centralino_can_dial(p_company uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_permission_for_company(auth.uid(),'can_view_marketing_ai_agent',p_company)
 and not public.utente_sola_lettura(p_company)
$$;
revoke all on function public.centralino_can_dial from public,anon;
grant execute on function public.centralino_can_dial to authenticated;

create or replace function public.centralino_lines(p_company uuid)
returns table(line_id uuid, numero text, agent_id uuid, browser boolean, fish boolean, eleven boolean, route text)
language sql stable security definer set search_path='' as $$
 select l.* from (
 select n.id,n.numero,n.agent_id,
 coalesce(lower(n.provider)='telnyx' and n.capacita && array['voice','voce','outbound']::text[],false),
 coalesce(f.supports_outbound,false), n.elevenlabs_phone_id is not null,
 md5(concat_ws('|',n.id,n.numero,n.agent_id,n.provider,n.elevenlabs_phone_id,f.fish_phone_id,f.supports_outbound,n.capacita))
 from public.ai_phone_numbers_v2 n left join public.ai_fish_numbers f
 on f.phone_id=n.id and f.company_id=n.company_id and f.agent_id=n.agent_id
 where n.company_id=p_company and n.attivo
 union all
 select v.id,v.phone_number,null::uuid,true,false,false,md5(concat_ws('|',v.id,v.phone_number,v.telnyx_phone_id))
 from public.virtual_phone_numbers v where v.company_id=p_company and v.is_active
 and v.capabilities->>'voice'='true' and v.telnyx_phone_id is not null
 and (v.assigned_to is null or v.assigned_to=auth.uid())
 ) l where public.centralino_can_dial(p_company)
 order by 2,1
$$;
revoke all on function public.centralino_lines from public,anon;
grant execute on function public.centralino_lines to authenticated;

create table public.centralino_line_checks(
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 line_id uuid not null,route text not null,channel text not null check(channel in ('inbound','transfer','browser','ai')),
 passed boolean not null,checked_at timestamptz not null default now(),checked_by uuid default auth.uid(),
 note text not null default '' check(length(note)<=250));
create index centralino_checks_latest on public.centralino_line_checks(company_id,line_id,route,channel,checked_at desc);
alter table public.centralino_line_checks enable row level security;
revoke all on public.centralino_line_checks from public,anon,authenticated;
grant select,insert(company_id,line_id,route,channel,passed,note) on public.centralino_line_checks to authenticated;
create policy centralino_read on public.centralino_line_checks for select to authenticated using
 (public.has_permission_for_company((select auth.uid()),'can_view_marketing_ai_agent',company_id));
create policy centralino_record on public.centralino_line_checks for insert to authenticated with check
 (company_id=public.get_my_company_id() and public.has_role((select auth.uid()),'company_admin')
 and not public.utente_sola_lettura(company_id) and exists(select from public.centralino_lines(company_id) l
 where l.line_id=centralino_line_checks.line_id and l.route=centralino_line_checks.route));
