set local lock_timeout='3s';
-- Tutte le automazioni sono facoltative e specifiche dell'assistente.
create table public.centralino_assistenza_config (
 company_id uuid not null, agent_id uuid not null, primary key(company_id,agent_id),
 foreign key(company_id,agent_id) references public.ai_agents_v2(company_id,id) on delete cascade,
 assign_staff boolean not null default false, triage boolean not null default false,
 change_booking boolean not null default false, wa_template uuid references public.wa_meta_templates(id) on delete set null,
 template_signature text, revision uuid not null default gen_random_uuid()
);
alter table public.centralino_assistenza_config enable row level security;
revoke all on public.centralino_assistenza_config from public,anon,authenticated;
grant select on public.centralino_assistenza_config to authenticated, service_role;
create policy centralino_assistenza_admin on public.centralino_assistenza_config for select to authenticated using
 (company_id=public.get_my_company_id() and public.has_role(auth.uid(),'company_admin') and not public.utente_bloccato());

create function public.centralino_assistenza_save(p_company uuid,p_agent uuid,p_assign boolean,p_triage boolean,p_change boolean,p_template uuid,p_revision uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(p_company=public.get_my_company_id() and public.has_role(auth.uid(),'company_admin')
   and not public.utente_bloccato() and not public.utente_sola_lettura(p_company),false) then raise exception 'Accesso negato'; end if;
 perform 1 from public.ai_agents_v2 where company_id=p_company and id=p_agent and tools_config#>>'{fish,flow_id}'='support_appointment' for update;
 if not found then raise exception 'Assistente non valido'; end if;
 if (select revision from public.centralino_assistenza_config where company_id=p_company and agent_id=p_agent) is distinct from p_revision then raise exception 'Ricaricare le impostazioni'; end if;
 if p_template is not null and not exists(select from public.wa_meta_templates t join public.ai_whatsapp_numbers n on n.company_id=t.company_id and n.id=t.wa_number_id
 where t.company_id=p_company and t.id=p_template and upper(t.category)='UTILITY' and upper(t.status)='APPROVED' and t.variables_count=2
 and exists(select from jsonb_array_elements(t.components_json) b where b->>'type'='BODY' and b->>'text' like '%{{1}}%' and b->>'text' like '%{{2}}%')
 and n.stato='active' and n.deleted_at is null and coalesce(n.provider,'meta')='meta') then raise exception 'Modello non disponibile'; end if;
 insert into public.centralino_assistenza_config(company_id,agent_id,assign_staff,triage,change_booking,wa_template,template_signature)
 values(p_company,p_agent,p_assign,p_triage,p_change,p_template,
 (select md5(concat_ws('|',t.wa_number_id,t.template_name,t.template_language,t.components_json)) from public.wa_meta_templates t where t.id=p_template and t.company_id=p_company))
 on conflict(company_id,agent_id) do update set assign_staff=p_assign,triage=p_triage,change_booking=p_change,wa_template=p_template,template_signature=excluded.template_signature,revision=gen_random_uuid();
end $$;
revoke all on function public.centralino_assistenza_save from public,anon;
grant execute on function public.centralino_assistenza_save to authenticated;

-- Un tecnico scelto manualmente non viene sostituito.
create function public.centralino_ticket_sync() returns trigger language plpgsql security definer set search_path='' as $$
declare cfg public.centralino_assistenza_config; staff uuid;
begin
 select * into cfg from public.centralino_assistenza_config where company_id=new.company_id and agent_id=new.agent_id;
 if not found or new.identity_verified_at is null then return new; end if;
 if cfg.triage and new.ticket_action='created' and old.ticket_id is null then
   update public.tickets set priority='alta',priorita='alta',updated_at=now()
    where id=new.ticket_id and company_id=new.company_id and customer_id=new.customer_id and priority='normale'
    and status::text='aperto' and descrizione ~* '(inutilizzabile|accesso bloccato|servizio interrotto|non si chiude|non si apre)'
    and descrizione !~* '(non (è|e) inutilizzabile|risolt|ripristinat|nessun problema)';
 end if;
 if cfg.assign_staff and new.ticket_action is not null and new.appointment_id is not null and old.appointment_id is null then
   select a.assigned_to into staff from public.appointments a join public.employees e on e.company_id=a.company_id and e.user_id=a.assigned_to and e.is_active
   where a.id=new.appointment_id and a.company_id=new.company_id and a.calendar_id=new.calendar_id and a.status='confermato' and e.area<>'commerciale';
   if staff is not null then
     update public.tickets set assigned_to=staff,updated_at=now()
      where id=new.ticket_id and company_id=new.company_id and customer_id=new.customer_id and assigned_to is null and squadra_id is null
      and status::text not in ('chiuso','risolto','annullato');
   end if;
 end if;
 return new;
end $$;
revoke all on function public.centralino_ticket_sync from public,anon,authenticated;
create trigger centralino_ticket_sync after update of ticket_id,appointment_id on public.ai_fish_assistance
 for each row when (new.ticket_id is not null) execute function public.centralino_ticket_sync();

-- Coda riservata al servizio. Nessun testo della chiamata o numero viene copiato.
create table public.centralino_wa_jobs(
 id uuid primary key default gen_random_uuid(), case_id uuid not null references public.ai_fish_assistance(id) on delete cascade,
 appointment_id uuid not null references public.appointments(id) on delete cascade,
 contact_id uuid not null references public.marketing_contacts(id) on delete cascade,
 scheduled timestamptz not null, kind text not null check(kind in ('conferma','promemoria')),
 consent_at timestamptz not null default now(), revision uuid not null, due_at timestamptz not null,
 state text not null default 'pending' check(state in ('pending','processing','sent','review','stopped')),
 unique(appointment_id,scheduled,kind)
);
create index centralino_wa_due on public.centralino_wa_jobs(due_at) where state='pending';
alter table public.centralino_wa_jobs enable row level security;
revoke all on public.centralino_wa_jobs from public,anon,authenticated;
grant all on public.centralino_wa_jobs to service_role;

-- Il riferimento resta legato alla telefonata per dieci minuti. Nessun token di gestione esce dal server.
create table public.centralino_booking_review(
 case_id uuid primary key references public.ai_fish_assistance(id) on delete cascade,
 appointment_id uuid not null references public.appointments(id) on delete cascade,
 offered_date date, slots text[], stamp timestamptz not null, nonce uuid not null default gen_random_uuid(),
 checked_at timestamptz not null default now(), action text, done_at timestamptz
);
alter table public.centralino_booking_review enable row level security;
revoke all on public.centralino_booking_review from public,anon,authenticated;
grant all on public.centralino_booking_review to service_role;
create function public.centralino_manage_booking(p_company uuid,p_case uuid,p_phone text,p_action text,p_original date,p_time time,p_nonce uuid default null,p_date date default null,p_start time default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ai_fish_assistance; a public.appointments; cal public.marketing_calendars; review public.centralino_booking_review;
 source_case public.ai_fish_assistance; reserved jsonb; target uuid; previous_staff uuid; duration int; free_slots text[];
begin
 select * into strict c from public.ai_fish_assistance where company_id=p_company and id=p_case for update;
 if c.identity_verified_at is null or c.customer_id is null or c.ticket_id is not null or
 not exists(select from public.centralino_assistenza_config where company_id=p_company and agent_id=c.agent_id and change_booking)
 or (public.fish_match_customer(p_company,p_phone)#>>'{customer,id}')::uuid is distinct from c.customer_id
 or not exists(select from public.profiles where company_id=p_company and id=c.customer_id and updated_at=c.customer_updated_at and deleted_at is null)
 then return null; end if;
 select * into strict cal from public.marketing_calendars where id=c.calendar_id and company_id=p_company and is_active and booking_settings is null for update;
 select s.* into strict source_case from public.ai_fish_assistance s join public.appointments b on b.id=s.appointment_id and b.company_id=s.company_id and b.calendar_id=s.calendar_id
 join public.tickets t on t.id=s.ticket_id and t.company_id=s.company_id and t.customer_id=s.customer_id
 where s.company_id=p_company and s.customer_id=c.customer_id and s.agent_id=c.agent_id and s.calendar_id=c.calendar_id and s.stage='scheduled' and s.ticket_action is not null
 and b.appointment_date=p_original and b.appointment_time=p_time and b.status='confermato' and not coalesce(b.is_completed,false)
 and t.status::text not in ('chiuso','annullato','risolto') for update of s,b,t;
 select * into strict a from public.appointments where id=source_case.appointment_id and company_id=p_company;
 if (a.appointment_date+a.appointment_time) at time zone 'Europe/Rome' < now()+interval '1 hour' or a.updated_at is null then return null; end if;
 if exists(select from public.tickets t where t.id=source_case.ticket_id and t.company_id=p_company and
 (t.squadra_id is not null or (t.assigned_to is not null and t.assigned_to is distinct from a.assigned_to))) then return null; end if;
 if p_action='verifica' then
   if p_date is not null then
     if p_date not between (now() at time zone 'Europe/Rome')::date and (now() at time zone 'Europe/Rome')::date+60 then return null; end if;
     select coalesce(array_agg(s order by s),'{}') into free_slots from unnest(public.calendar_booking_slots(cal.id,p_date,a.id)) s
      where (p_date<>p_original or s::time<>p_time)
      and (select k.user_id from public.calendar_booking_candidates(cal.id,p_date,s::time,a.id) k limit 1) is not distinct from a.assigned_to;
   end if;
   insert into public.centralino_booking_review(case_id,appointment_id,stamp,offered_date,slots) values(c.id,a.id,a.updated_at,p_date,free_slots)
   on conflict(case_id) do update set appointment_id=a.id,stamp=a.updated_at,offered_date=p_date,slots=free_slots,nonce=gen_random_uuid(),checked_at=now()
   where centralino_booking_review.done_at is null returning * into review;
   if not found then return null; end if;
   return jsonb_build_object('verifica',review.nonce,'slot',free_slots);
 end if;
 select * into strict review from public.centralino_booking_review where case_id=c.id and nonce=p_nonce and appointment_id=a.id
 and stamp=a.updated_at and done_at is null and checked_at>now()-interval '10 minutes' for update;
 previous_staff:=a.assigned_to;
 if p_action='annulla' then
   update public.appointments set status='annullato',cancelled_at=now(),cancelled_by='cliente',cancelled_reason='Richiesta telefonica confermata',updated_at=now()
    where id=a.id and company_id=p_company;
   update public.ai_fish_assistance set stage='needs_office',reason='booking',updated_at=now() where id=source_case.id;
   perform public.fish_assistance_sync(source_case.id);
 elsif p_action='sposta' then
   duration:=cal.duration_minutes;
   if p_date is null or p_start is null or p_date is distinct from review.offered_date
    or not coalesce(to_char(p_start,'HH24:MI')=any(review.slots),false) or duration is null or p_start+make_interval(mins=>duration)<=p_start
    or p_date>(now() at time zone 'Europe/Rome')::date+60 or (p_date+p_start) at time zone 'Europe/Rome'<=now()
    or (p_original=p_date and p_start=p_time) then return null; end if;
   reserved:=public.reserve_calendar_booking(cal.id,p_company,p_date,p_start,(p_start+make_interval(mins=>duration))::time,
    coalesce(cal.buffer_before_min,0),coalesce(cal.buffer_after_min,0),duration,jsonb_build_object('appointment_id',a.id));
   if reserved is null then return null; end if;
   select assigned_to into target from public.appointments where id=a.id and company_id=p_company and appointment_date=p_date and appointment_time=p_start;
   if not found or target is distinct from previous_staff or (reserved->>'id')::uuid is distinct from a.id then raise exception 'Cambio di responsabile da concordare'; end if;
 else return null; end if;
 update public.centralino_wa_jobs set state='stopped' where appointment_id=a.id and state='pending';
 update public.centralino_booking_review set action=p_action,done_at=now() where case_id=c.id;
 update public.ai_fish_assistance set updated_at=now() where id=source_case.id;
 update public.ai_fish_assistance set ticket_id=source_case.ticket_id,appointment_id=a.id,
   stage=case when p_action='sposta' then 'scheduled' else 'needs_office' end,
   reason=case when p_action='annulla' then 'booking' end, updated_at=now() where id=c.id;
 perform public.fish_assistance_sync(c.id);
 return jsonb_build_object('ok',true,'appointment',a.id,'staff',previous_staff);
exception when no_data_found or too_many_rows then return null;
end $$;
revoke all on function public.centralino_manage_booking from public,anon,authenticated;
grant execute on function public.centralino_manage_booking to service_role;

create function public.centralino_wa_consent(p_company uuid,p_case uuid,p_phone text,p_allow boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.ai_fish_assistance; a public.appointments; cfg public.centralino_assistenza_config; stamp timestamptz;
begin
 select * into strict c from public.ai_fish_assistance where id=p_case and company_id=p_company and identity_verified_at is not null for update;
 if c.customer_id is null or (public.fish_match_customer(p_company,p_phone)#>>'{customer,id}')::uuid is distinct from c.customer_id then return false; end if;
 if p_allow is false then
   update public.centralino_wa_jobs j set state='stopped' from public.ai_fish_assistance x
   where x.id=j.case_id and x.company_id=p_company and x.customer_id=c.customer_id and j.state='pending';
   return true;
 end if;
 if p_allow is not true then return false; end if;
 select * into strict cfg from public.centralino_assistenza_config where company_id=p_company and agent_id=c.agent_id and wa_template is not null;
 select b.* into strict a from public.appointments b join public.marketing_contacts m on m.id=b.contact_id and m.company_id=b.company_id
 where b.id=c.appointment_id and c.stage='scheduled' and b.calendar_id=c.calendar_id and b.company_id=p_company and b.status='confermato' and not coalesce(b.is_completed,false)
 and m.deleted_at is null and not coalesce(m.optout_whatsapp,false) and not coalesce(m.unsubscribed,false)
 and regexp_replace(m.phone,'[^0-9]','','g')=substr(p_phone,2) for update of b;
 stamp:=(a.appointment_date+a.appointment_time) at time zone 'Europe/Rome';
 if stamp is null or stamp<=now() then return false; end if;
 insert into public.centralino_wa_jobs(case_id,appointment_id,contact_id,scheduled,kind,revision,due_at)
 select c.id,a.id,a.contact_id,stamp,k,cfg.revision,case when k='conferma' then now() else stamp-interval '24 hours' end
 from unnest(array['conferma','promemoria']) k where k='conferma' or stamp>now()+interval '25 hours'
 on conflict do nothing;
 return exists(select from public.centralino_wa_jobs where appointment_id=a.id and scheduled=stamp and kind='conferma' and state in ('pending','sent') and revision=cfg.revision);
exception when no_data_found then return false;
end $$;

create function public.centralino_wa_claim() returns jsonb language plpgsql security invoker set search_path='' as $$
declare job public.centralino_wa_jobs; payload jsonb;
begin
 select * into job from public.centralino_wa_jobs where state='pending' and due_at<=now() order by due_at limit 1 for update skip locked;
 if not found then return null; end if;
 select jsonb_build_object('id',job.id,'company',c.company_id,'contact',m.id,'phone',public.fish_customer_phone(p.phone,p.country),
 'number',n.id,'template',t.template_name,'language',t.template_language,'date',to_char(a.appointment_date,'DD/MM/YYYY'),'time',to_char(a.appointment_time,'HH24:MI'))
 into payload from public.ai_fish_assistance c
 join public.centralino_assistenza_config cfg on cfg.company_id=c.company_id and cfg.agent_id=c.agent_id and cfg.revision=job.revision
 join public.wa_meta_templates t on t.id=cfg.wa_template and t.company_id=c.company_id
 join public.ai_whatsapp_numbers n on n.id=t.wa_number_id and n.company_id=c.company_id
 join public.profiles p on p.id=c.customer_id and p.company_id=c.company_id and p.deleted_at is null and p.updated_at=c.customer_updated_at
 join public.appointments a on a.id=c.appointment_id and a.company_id=c.company_id and a.calendar_id=c.calendar_id
 join public.marketing_contacts m on m.id=a.contact_id and m.company_id=c.company_id
 where c.id=job.case_id and c.stage='scheduled' and c.identity_verified_at is not null and a.id=job.appointment_id and m.id=job.contact_id
 and a.status='confermato' and not coalesce(a.is_completed,false) and job.scheduled>now() and job.due_at>now()-interval '2 hours'
 and (a.appointment_date+a.appointment_time) at time zone 'Europe/Rome'=job.scheduled
 and upper(t.category)='UTILITY' and upper(t.status)='APPROVED' and t.variables_count=2
 and cfg.template_signature=md5(concat_ws('|',t.wa_number_id,t.template_name,t.template_language,t.components_json))
 and n.stato='active' and n.deleted_at is null and coalesce(n.provider,'meta')='meta'
 and m.deleted_at is null and not coalesce(m.optout_whatsapp,false) and not coalesce(m.unsubscribed,false)
 and regexp_replace(m.phone,'[^0-9]','','g')=substr(public.fish_customer_phone(p.phone,p.country),2)
 and (public.fish_match_customer(c.company_id,public.fish_customer_phone(p.phone,p.country))#>>'{customer,id}')::uuid=p.id;
 update public.centralino_wa_jobs set state=case when payload is null then 'stopped' else 'processing' end where id=job.id;
 return coalesce(payload,'{}'::jsonb);
end $$;
revoke all on function public.centralino_wa_consent,public.centralino_wa_claim from public,anon,authenticated;
grant execute on function public.centralino_wa_consent,public.centralino_wa_claim to service_role;

create function public.centralino_assistenza_flags(p_company uuid,p_agent uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('modifiche_abilitate',change_booking,'avvisi_abilitati',wa_template is not null)
 from public.centralino_assistenza_config where company_id=p_company and agent_id=p_agent
$$;
revoke all on function public.centralino_assistenza_flags from public,anon,authenticated;
grant execute on function public.centralino_assistenza_flags to service_role;
grant select(case_id,kind,state,due_at,consent_at) on public.centralino_wa_jobs to authenticated;
create policy centralino_wa_status on public.centralino_wa_jobs for select to authenticated using
 (exists(select from public.ai_fish_assistance c where c.id=case_id and c.company_id=public.get_effective_company_id()
    and public.has_permission(auth.uid(),'can_view_calendar')));
