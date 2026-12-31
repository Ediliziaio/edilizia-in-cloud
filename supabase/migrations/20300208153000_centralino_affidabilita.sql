-- Una riga per tratta Telnyx. Nessun audio, recapito o trascrizione nel registro.
create table if not exists public.centralino_tratte (
 control_id text primary key, session_id text, company_id uuid references public.companies on delete cascade,
 sip_agent text, log_id uuid, interno boolean, answered boolean not null default false,
 bridged boolean not null default false, ended text, seconds integer,
 command_sent text, fault text, updated_at timestamptz not null default now()
);
alter table public.centralino_tratte enable row level security;
revoke all on public.centralino_tratte from public, anon, authenticated;
create index if not exists centralino_tratte_azienda on public.centralino_tratte(company_id,updated_at desc);

create or replace function public.centralino_evento(p_id text,p_event text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 r public.centralino_tratte;
 m jsonb := p_data->'metadata';
 agente uuid := (p_data->>'agent')::uuid;
 contatto uuid := (p_data->>'contact')::uuid;
 stato text;
 comando text;
begin
 if nullif(p_id,'') is null then raise exception 'Tratta mancante'; end if;
 insert into public.centralino_tratte(control_id,session_id) values(p_id,p_data->>'session')
 on conflict(control_id) do nothing;
 select * into strict r from public.centralino_tratte where control_id=p_id for update;
 if p_event='call.initiated' and r.company_id is null then
   r.company_id := (p_data->>'company')::uuid;
   r.sip_agent := p_data->>'sip';
   r.interno := m->>'agent_type'='internal';
   if p_data ? 'reject' then
     r.fault := p_data->>'reject';
   elsif r.interno then
     insert into public.internal_call_logs(agent_id,company_id,contact_id,call_direction,status,caller_phone,metadata)
     values(agente,r.company_id,contatto,'inbound','ringing',m->>'from_number',m) returning id into r.log_id;
   else
     insert into public.ai_agent_conversations(agent_id,agent_v2_id,company_id,contact_id,call_direction,status,metadata)
     values(case when m->>'agent_type'<>'v2' then agente end,case when m->>'agent_type'='v2' then agente end,
       r.company_id,contatto,'inbound','ringing',m) returning id into r.log_id;
   end if;
 elsif p_event='call.answered' then r.answered:=true;
 elsif p_event='call.bridged' then r.bridged:=true;
 elsif p_event='call.hangup' and r.ended is null then
   r.ended:=p_data->>'status';
   r.seconds:=(p_data->>'seconds')::integer;
 elsif p_event='sent' then
   if r.command_sent is distinct from 'transfer' then r.command_sent:=p_data->>'command'; end if;
   if r.log_id is not null and (p_data->>'command'='transfer' or not r.answered) then r.fault:=null; end if;
 elsif p_event='error' and r.command_sent is distinct from (p_data->>'command') and not r.bridged then
   r.fault:=p_data->>'fault';
 end if;
 stato:=case
   when r.ended='completed' and not r.bridged and (r.sip_agent is not null or not r.answered) then 'no_answer'
   when r.ended is not null then r.ended
   when r.bridged or (r.answered and r.sip_agent is null) then 'active'
   when r.fault is not null then 'failed'
   else 'ringing' end;
 if r.log_id is not null then
   if r.interno then
     update public.internal_call_logs set status=stato,duration_seconds=coalesce(r.seconds,duration_seconds)
      where id=r.log_id and company_id=r.company_id and (status is distinct from stato or (r.seconds is not null and duration_seconds is distinct from r.seconds));
   else
     update public.ai_agent_conversations set status=stato,duration_seconds=coalesce(r.seconds,duration_seconds)
      where id=r.log_id and company_id=r.company_id and (status is distinct from stato or (r.seconds is not null and duration_seconds is distinct from r.seconds));
   end if;
 end if;
 update public.centralino_tratte set company_id=r.company_id,session_id=coalesce(r.session_id,p_data->>'session'),
 sip_agent=r.sip_agent,log_id=r.log_id,interno=r.interno,answered=r.answered,bridged=r.bridged,ended=r.ended,
 seconds=r.seconds,command_sent=r.command_sent,fault=r.fault,updated_at=now() where control_id=p_id;
 if r.company_id is not null and r.ended is null and not r.bridged then
   comando:=case when r.log_id is null then 'reject' when r.sip_agent is null then null
                 when r.answered then 'transfer' else 'answer' end;
   if comando=r.command_sent or r.command_sent='transfer' then comando:=null; end if;
 end if;
 return jsonb_build_object('command',comando,'sip',r.sip_agent);
end $$;
revoke all on function public.centralino_evento(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.centralino_evento(text,text,jsonb) to service_role;

-- Mantiene sia il perimetro commerciale sia i wrapper installati nelle diverse versioni.
do $patch$
declare f regprocedure; def text;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('private','public') and p.pronargs=3
 and (p.proname='get_callcenter_coda' or p.proname like 'commercial_rls_rpc_%' or p.proname like 'commercial_raw_rpc_%')
 and p.prosrc like '%callcenter_fase_fuori_coda%' and p.prosrc like '%appuntati as (%' and p.prosrc like '%v_limite%' loop
 def:=pg_get_functiondef(f);
 if position('eic_coda_v2' in def)>0 then continue; end if;
 if position('when (c.ultimo_esito' in def)=0 or position('appuntati a where a.contact_id = l.id)' in def)=0
 or position('a.status is distinct from ''annullato''' in def)=0 then raise exception 'Versione coda inattesa'; end if;
 def:=replace(def,'when (c.ultimo_esito',$rule$-- eic_coda_v2
             when c.ultimo_esito='wrong_number' then null
             when c.ultimo_esito='callback' and c.richiamo_il>v_oggi then null
             when c.ultimo_esito in ('no_answer','busy') and (c.tentativi>=5 or c.ultima_at>now()-interval '4 hours') then null
             when c.ultimo_esito='answered' and op.richiamo_il <= (c.ultima_at at time zone 'Europe/Rome')::date then null
             when (c.ultimo_esito$rule$);
 def:=replace(def,'a.status is distinct from ''annullato''',$rule$a.cancelled_at is null and coalesce(a.status,'') not in ('annullato','cancelled','canceled')$rule$);
 def:=replace(def,'appuntati as (
    select distinct coalesce','appuntati as (
    select distinct a.appointment_date, coalesce');
 def:=replace(def,'appuntati a where a.contact_id = l.id)', $rule$appuntati a where a.contact_id = l.id
       and (a.appointment_date>=v_oggi or a.appointment_date is null or
         (c.ultimo_esito is distinct from 'callback' and op.richiamo_il is null)))$rule$);
 if position('select distinct a.appointment_date, coalesce' in def)=0 then raise exception 'Appuntamenti non aggiornati'; end if;
 execute def;
 end loop;
 if f is null then raise exception 'Coda assente'; end if;
end $patch$;

create table if not exists public.centralino_prese (
 company_id uuid references public.companies on delete cascade, contact_id uuid references public.marketing_contacts on delete cascade,
 operatore uuid not null, scadenza timestamptz not null, primary key(company_id,contact_id)
);
alter table public.centralino_prese enable row level security;
revoke all on public.centralino_prese from public,anon,authenticated;

grant select,insert,delete on public.centralino_prese to authenticated;
drop policy if exists prenota_contatto on public.centralino_prese;
create policy prenota_contatto on public.centralino_prese for all to authenticated
 using (operatore=auth.uid()) with check (operatore=auth.uid() and scadenza<=now()+interval '15 minutes'
 and not public.utente_bloccato() and not public.utente_sola_lettura(company_id) and exists(select 1 from public.marketing_contacts m
 where m.id=centralino_prese.contact_id and m.company_id=centralino_prese.company_id));

create or replace function public.centralino_scadenza() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.centralino_prese where company_id=new.company_id and contact_id=new.contact_id and scadenza<=now();
 return new;
end $$;
drop trigger if exists centralino_scadenza on public.centralino_prese;
create trigger centralino_scadenza before insert on public.centralino_prese for each row execute function public.centralino_scadenza();

create or replace function public.centralino_prendi(p_company uuid,p_contact uuid,p_operator uuid,p_phone text,p_release boolean default false)
returns boolean language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or public.utente_bloccato() or public.utente_sola_lettura(p_company) then return false; end if;
 if p_release then
   delete from public.centralino_prese where company_id=p_company and contact_id=p_contact and operatore=u;
   return found;
 end if;
 if not exists(select 1 from jsonb_array_elements(public.get_callcenter_coda(p_company,p_operator,200)->'righe') r
      where r->>'contact_id'=p_contact::text and r->>'telefono'=p_phone) then return false; end if;
 insert into public.centralino_prese values(p_company,p_contact,u,now()+interval '15 minutes')
 on conflict(company_id,contact_id) do nothing;
 return found;
end $$;
revoke all on function public.centralino_prendi(uuid,uuid,uuid,text,boolean) from public,anon;
grant execute on function public.centralino_prendi(uuid,uuid,uuid,text,boolean) to authenticated;

-- Recupero della durata se il browser si disconnette prima dell'evento finale.
create or replace function public.centralino_durata() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='completed' and old.status='active' and new.ended_at is not null and coalesce(new.duration_seconds,0)=0 then
   new.duration_seconds:=greatest(0,round(extract(epoch from new.ended_at-new.started_at)));
 end if;
 return new;
end $$;
drop trigger if exists centralino_durata on public.human_call_logs;
create trigger centralino_durata before update of ended_at on public.human_call_logs for each row execute function public.centralino_durata();

-- Registro di eventi, non KPI: una telefonata può avere anche una nota CRM distinta.
create or replace function public.centralino_registro(p_company uuid,p_offset integer default 0,p_contact uuid default null)
returns table(origine text,evento uuid,istante timestamptz,esito text,secondi integer,contatto uuid,nome text)
language sql stable security invoker set search_path='' as $$
 with eventi as (
 select 'CRM' fonte,id,started_at ts,outcome::text stato,duration_sec durata,contact_id from public.call_logs where company_id=p_company
 union all select 'Operatore',id,started_at,status,duration_seconds,contact_id from public.human_call_logs where company_id=p_company
 union all select coalesce(voice_provider,'AI'),id,coalesce(iniziata_il,creato_il),stato,durata_secondi,contact_id
   from public.ai_conversations_v2 where company_id=p_company and canale='voce'
 union all select 'AI · linea',l.id,l.started_at,l.status,l.duration_seconds,l.contact_id from public.ai_agent_conversations l
   where company_id=p_company and not exists(select 1 from public.ai_conversations_v2 v
    where v.company_id=p_company and v.canale='voce' and v.elevenlabs_conversation_id=l.elevenlabs_conversation_id)
 union all select 'Interno',id,started_at,status,duration_seconds,contact_id from public.internal_call_logs where company_id=p_company
 union all select 'Passaggio',id,creato_il,stato,null,contact_id from public.passaggi_chiamata where company_id=p_company
 )
 select e.fonte,e.id,e.ts,e.stato::text,e.durata::int,m.id,concat_ws(' ',m.first_name,m.last_name)
 from eventi e left join public.marketing_contacts m on m.company_id=p_company and m.id=e.contact_id and m.deleted_at is null
 where p_contact is null or m.id=p_contact
 order by e.ts desc nulls last,e.fonte,e.id limit 51 offset greatest(0,p_offset);
$$;
revoke all on function public.centralino_registro(uuid,integer,uuid) from public,anon;
grant execute on function public.centralino_registro(uuid,integer,uuid) to authenticated;

create or replace function public.centralino_supervisione()
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare dal timestamptz:=now()-interval '30 days';
begin
 if auth.uid() is null or not public.has_role(auth.uid(),'super_admin') or public.utente_bloccato() then
   raise exception 'Accesso negato' using errcode='42501';
 end if;
 return query
 with inventario as (
   select n.company_id,n.id, n.attivo, n.agent_id is not null and n.elevenlabs_phone_id is null and f.phone_id is null da_verificare,
    md5(concat_ws('|',n.id,n.numero,n.agent_id,n.provider,n.elevenlabs_phone_id,f.fish_phone_id,f.supports_outbound,n.capacita)) route
   from public.ai_phone_numbers_v2 n left join public.ai_fish_numbers f on f.company_id=n.company_id and f.phone_id=n.id and f.agent_id=n.agent_id
   union all
   select v.company_id,v.id,true,false,md5(concat_ws('|',v.id,v.phone_number,v.telnyx_phone_id))
   from public.virtual_phone_numbers v where v.is_active and v.capabilities->>'voice'='true' and v.telnyx_phone_id is not null
 ), linee as (
   select n.company_id,count(*) filter(where n.attivo) attive,
    count(*) filter(where n.attivo and n.da_verificare) da_verificare,
    count(*) filter(where n.attivo and t.ok) provate
   from inventario n
   left join lateral (select bool_and(latest.passed and latest.checked_at>=dal) ok from
     (select distinct on(channel) passed,checked_at from public.centralino_line_checks where company_id=n.company_id and line_id=n.id
      and route=n.route order by channel,checked_at desc) latest) t on true
   group by 1
 ), agenti as (
   select company_id,count(*) tot,count(*) filter(where stato='attivo') attivi from public.ai_agents_v2 where tipo in ('vocale','campagna') group by 1
 ), eventi as (
   select company_id,max(updated_at) ultimo,count(*) filter(where fault is not null and updated_at>=dal) anomalie
   from public.centralino_tratte group by 1
 ), traffico as (
   select company_id,count(*) voce,max(iniziata_il) ultimo,
    round(avg(extract(epoch from risposta_il-iniziata_il)) filter(where risposta_il>=iniziata_il),1) risposta
   from public.ai_conversations_v2 where canale='voce' and iniziata_il>=dal group by 1
 ), costi as (
   select company_id,sum(duration_sec) secondi,sum(cost_real_total) costo,sum(cost_billed_total) addebiti,sum(margin_total) margine,
    count(*) registrazioni from public.ai_credit_usage where created_at>=dal group by 1
 ), passaggi as (
   select company_id,count(*) passaggi,count(*) filter(where stato='persa') persi from public.passaggi_chiamata where creato_il>=dal group by 1
 ), perse as (
   select company_id,count(*) mancate from public.centralino_missed where created_at>=dal group by 1
 ), appuntamenti as (
   select company_id,count(*) fissati from public.ai_agent_conversations where started_at>=dal and appointment_created is true group by 1
 )
 select jsonb_build_object('id',c.id,'azienda',c.name,'linee',coalesce(l.attive,0),'verificate',coalesce(l.provate,0),
 'controllare',coalesce(l.da_verificare,0),'agenti',coalesce(a.tot,0),'attivi',coalesce(a.attivi,0),'ultima',greatest(e.ultimo,t.ultimo),
 'errori',coalesce(e.anomalie,0),'conversazioni',coalesce(t.voce,0),'risposta',t.risposta,'passaggi',coalesce(p.passaggi,0),
 'persi',coalesce(p.persi,0),'mancate',coalesce(m.mancate,0),'saldo',b.total_available_eur,'blocco',b.calls_blocked,
 'costo',k.costo,'addebiti',k.addebiti,'margine',k.margine,'minuto',60*k.costo/nullif(k.secondi,0),
 'media',k.costo/nullif(k.registrazioni,0),'appuntamenti',coalesce(ap.fissati,0),'per_appuntamento',k.costo/nullif(ap.fissati,0))
 from public.companies c left join linee l on l.company_id=c.id left join agenti a on a.company_id=c.id
 left join eventi e on e.company_id=c.id left join traffico t on t.company_id=c.id left join costi k on k.company_id=c.id
 left join passaggi p on p.company_id=c.id left join perse m on m.company_id=c.id left join appuntamenti ap on ap.company_id=c.id
 left join public.ai_credits b on b.company_id=c.id
 where coalesce(l.company_id,a.company_id,e.company_id,t.company_id,k.company_id,p.company_id,m.company_id,ap.company_id) is not null
 order by e.anomalie desc nulls last,c.name;
end $$;
revoke all on function public.centralino_supervisione() from public, anon;
grant execute on function public.centralino_supervisione() to authenticated;

-- Stessa verifica anche con il solo numero e con schede duplicate.
create or replace function public.centralino_escluso(p_company uuid,p_phone text,p_campaign boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.marketing_contacts m
  left join lateral (select outcome,richiamo_il from public.call_logs c where c.company_id=m.company_id
   and c.contact_id=m.id order by started_at desc,id desc limit 1) ultimo on true
  where m.company_id=p_company and
   (public.fish_customer_phone(m.phone,coalesce(nullif(m.country,''),'IT'))=p_phone
    or regexp_replace(m.phone,'[^0-9]','','g')=substr(p_phone,2))
  and (m.opt_out or m.optout_call or m.ricontatta_dopo>now() or ultimo.outcome='wrong_number'
   or exists(select 1 from public.centralino_prese p where p.company_id=m.company_id and p.contact_id=m.id and p.scadenza>now())
   or (p_campaign and (
     (ultimo.outcome='callback' and ultimo.richiamo_il>(now() at time zone 'Europe/Rome')::date)
     or exists(select 1 from public.appointments a where a.company_id=m.company_id and a.contact_id=m.id
      and a.cancelled_at is null and not coalesce(a.is_blocked_slot,false) and coalesce(a.status,'') not in ('annullato','cancelled','canceled')
      and a.appointment_date>=(now() at time zone 'Europe/Rome')::date)
   )))
 )
$$;
revoke all on function public.centralino_escluso(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.centralino_escluso(uuid,text,boolean) to service_role;
