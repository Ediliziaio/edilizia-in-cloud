-- Aggiorna anche le installazioni che hanno già eseguito le migrazioni iniziali.
-- CREATE OR REPLACE conserva le autorizzazioni delle funzioni esistenti.

alter policy centralino_record on public.centralino_line_checks with check
 (company_id=public.get_my_company_id() and public.e_amministratore_di(company_id)
 and not public.utente_sola_lettura(company_id) and exists(select from public.centralino_lines(company_id) l
 where l.line_id=centralino_line_checks.line_id and l.route=centralino_line_checks.route));

alter policy centralino_assistenza_admin on public.centralino_assistenza_config using
 (company_id=public.get_my_company_id() and public.e_amministratore_di(company_id) and not public.utente_bloccato());

create or replace function public.centralino_save_rule(p_company uuid,p_line uuid,p_route text,p_rule jsonb,p_version timestamptz default null)
returns public.centralino_rules language plpgsql security definer set search_path='' as $$
declare l record; old_version timestamptz; result public.centralino_rules;
begin
 if not coalesce(public.centralino_can_dial(p_company) and public.get_my_company_id()=p_company
   and public.e_amministratore_di(p_company),false) then raise exception 'Accesso negato'; end if;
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

create or replace function public.centralino_assistenza_save(p_company uuid,p_agent uuid,p_assign boolean,p_triage boolean,p_change boolean,p_template uuid,p_revision uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(p_company=public.get_my_company_id() and public.e_amministratore_di(p_company)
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

create or replace function public.wa_assistenza_coda_admin(p_line uuid,p_close uuid default null,p_last uuid default null,p_action text default 'close')
returns table(ticket uuid,contact uuid,topic text,state text,urgent boolean,received timestamptz,last_id uuid,ownership text,subject text)
language plpgsql security definer set search_path='' as $$
declare c uuid:=public.get_my_company_id();
begin
 if not coalesce(public.e_amministratore_di(c) and not public.utente_bloccato()
  and exists(select from public.ai_whatsapp_numbers where id=p_line and company_id=c and purpose='assistenza' and deleted_at is null),false)
 then raise exception 'Accesso negato'; end if;
 if p_close is not null then
   if coalesce(public.utente_sola_lettura(c),true) then raise exception 'Sola lettura'; end if;
   if p_action is null or p_action not in ('take','release','close') then raise exception 'Azione non valida'; end if;
   perform 1 from public.support_tickets where id=p_close and company_id=c for update;
   update public.support_tickets s set
    stato=case p_action when 'take' then 'in_lavorazione' when 'release' then 'aperto' else 'risolto' end,
    assigned_to=case p_action when 'take' then auth.uid() when 'release' then null else s.assigned_to end,
    resolved_at=case when p_action='close' then now() else null end,updated_at=now()
    where s.company_id=c and s.id=p_close and s.source='whatsapp' and s.stato in ('aperto','in_lavorazione')
    and case p_action when 'take' then s.assigned_to is null and s.stato='aperto'
      when 'release' then s.assigned_to=auth.uid()
      else s.assigned_to=auth.uid() or (s.assigned_to is null and s.stato='aperto') end
    and not exists(select from public.wa_assistenza_turni w where w.ticket_id=s.id and w.state='pending'
       and w.created_at>now()-interval '1 minute')
    and p_last=(select a.message_id from public.wa_assistenza_turni a where a.ticket_id=s.id and a.company_id=c
     and a.line_id=p_line and a.contact_id=s.contact_id order by a.created_at desc,a.message_id desc limit 1);
   if not found then raise exception 'Aggiornare la coda'; end if;
 end if;
 return query select s.id,s.contact_id,a.topic,a.state,s.urgenza='alta',a.created_at,a.message_id,
  case when s.assigned_to=auth.uid() then 'mine' when s.assigned_to is null and s.stato='aperto' then 'free' else 'other' end,
  (select y.topic from public.wa_assistenza_turni y where y.ticket_id=s.id and y.company_id=c
   and y.line_id=p_line and y.contact_id=s.contact_id
   order by case y.topic when 'urgenza' then 0 when 'reclamo' then 1 when 'priorita' then 2
     when 'saluto' then 5 when 'grazie' then 5 when 'verifica' then 4 else 3 end,y.created_at,y.message_id limit 1)
 from public.support_tickets s join lateral (select x.* from public.wa_assistenza_turni x
   where x.company_id=c and x.line_id=p_line and x.contact_id=s.contact_id and x.ticket_id=s.id
   order by x.created_at desc,x.message_id desc limit 1) a on true
 where s.company_id=c and s.source='whatsapp' and s.stato in ('aperto','in_lavorazione')
 order by (s.urgenza='alta') desc,a.created_at limit 50;
end $$;

create or replace function public.wa_care_desk(p_line uuid,p_action text default 'list',p_args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare c uuid:=public.get_my_company_id(); u uuid:=auth.uid(); admin boolean:=coalesce(public.e_amministratore_di(c),false);
 t public.support_tickets; latest public.wa_assistenza_turni; who uuid:=(p_args->>'owner')::uuid;
 customer uuid; deal uuid:=(p_args->>'order')::uuid; call_ticket uuid:=(p_args->>'call')::uuid;
 cal uuid:=(p_args->>'calendar')::uuid; day date:=(p_args->>'day')::date; slot text:=p_args->>'slot';
 today date:=(now() at time zone 'Europe/Rome')::date; slots text[]; payload jsonb:='{}';
 category text:=p_args->>'topic'; criteria text:=coalesce(p_args->>'filter','all'); result jsonb;
 categories text[]:=array['saluto','grazie','urgenza','operatore','reclamo','priorita','riservato','garanzia','preventivo','modifica','agenda','lavori','assistenza','allegato','verifica'];
begin
 if not coalesce(u is not null and not public.utente_bloccato() and (admin or public.wa_care_staff(u,c))
  and exists(select from public.ai_whatsapp_numbers where id=p_line and company_id=c and purpose='assistenza' and deleted_at is null),false)
 then raise exception 'Accesso negato'; end if;
 if p_action not in ('list','history','context','answers','slots') and coalesce(public.utente_sola_lettura(c),true)
 then raise exception 'Sola lettura'; end if;
 if p_action='list' then
  with items as (
   select s.id ticket,s.contact_id contact,s.assigned_to owner,s.urgenza='alta' urgent,
    trim(concat_ws(' ',m.first_name,m.last_name)) person,trim(concat_ws(' ',p.first_name,p.last_name)) operator,
    case when s.assigned_to=u then 'mine' when s.assigned_to is null and s.stato='aperto' then 'free' else 'other' end ownership,
    s.created_at + case when s.urgenza='alta' then interval '30 minutes' else interval '1 day' end due,
    a.created_at received,a.message_id last_id,a.topic,a.state,a.response_text,a.response_version,
    case when w.read_at is not null then 'read' when w.delivered_at is not null then 'delivered' else w.delivery_status end delivery,
    coalesce((select e.detail->>'topic' from public.wa_care_events e where e.ticket=s.id and e.action='correct' and e.message=a.message_id order by e.id desc limit 1),
    (select y.topic from public.wa_assistenza_turni y where y.ticket_id=s.id and y.company_id=c and y.line_id=p_line
      order by case y.topic when 'urgenza' then 0 when 'reclamo' then 1 when 'priorita' then 2 when 'saluto' then 5 when 'grazie' then 5 when 'verifica' then 4 else 3 end,y.created_at,y.message_id limit 1)) subject
   from public.support_tickets s join lateral (select x.* from public.wa_assistenza_turni x
    where x.ticket_id=s.id and x.company_id=c and x.line_id=p_line and x.contact_id=s.contact_id
    order by x.created_at desc,x.message_id desc limit 1) a on true
   join public.marketing_contacts m on m.id=s.contact_id and m.company_id=c and m.deleted_at is null
   left join public.profiles p on p.id=s.assigned_to and p.company_id=c
   left join public.whatsapp_messages w on w.company_id=c and w.wa_number_id=p_line and w.wa_message_id=a.outbound_id and w.direction='outbound'
   where s.company_id=c and s.source='whatsapp' and s.stato in ('aperto','in_lavorazione') and (admin or s.assigned_to=u)
  ), matches as (select * from items where (criteria='all' or criteria=ownership or (criteria='urgent' and urgent)
   or (criteria='late' and due<now()) or (criteria='check' and (state in ('pending','failed') or delivery='failed')))
   and strpos(lower(concat_ws(' ',person,operator,subject,topic,ticket)),lower(left(coalesce(p_args->>'search',''),100)))>0)
  select jsonb_build_object('total',(select count(*) from matches),'admin',admin,
   'urgent',(select count(*) from items where urgent),'late',(select count(*) from items where due<now()),
   'alerts',case when admin then (select jsonb_agg(to_jsonb(x)) from
    (select z.contact_id contact,z.created_at received,i.issue,i.stop from public.wa_care_inbox i join public.whatsapp_messages z on z.id=i.id
      where z.company_id=c and z.wa_number_id=p_line and i.issue is not null order by i.stop desc,z.created_at limit 10) x) end,
   'issues',case when admin then (select count(*) from public.wa_care_inbox i join public.whatsapp_messages z on z.id=i.id
    where z.company_id=c and z.wa_number_id=p_line and i.issue is not null) else 0 end,
   'operators',case when admin then (select jsonb_agg(jsonb_build_object('id',p.id,'name',concat_ws(' ',p.first_name,p.last_name)))
     from public.profiles p where p.company_id=c and public.wa_care_staff(p.id,c)) else '[]'::jsonb end,
   'rows',coalesce((select jsonb_agg(to_jsonb(q)) from (select * from matches order by urgent desc,due,ticket
      limit 25 offset greatest(0,(p_args->>'page')::int)*25) q),'[]'::jsonb)) into result;
  return result;
 end if;

 -- Library entries remain suggestions. No path from these tables to the send processor.
 if p_action in ('draft','approve','retire','answers') then
   if p_action<>'answers' and not admin then raise exception 'Accesso negato'; end if;
   if p_action='draft' then
     if not coalesce(category=any(categories) and (p_args->>'expires')::date between today and today+365,false)
       then raise exception 'Controllare categoria e scadenza'; end if;
     insert into public.wa_care_answers(line,topic,site,lang,body,author,expires)
      values(p_line,category,trim(p_args->>'site'),lower(p_args->>'lang'),trim(p_args->>'body'),u,(p_args->>'expires')::date);
   elsif p_action='approve' then
     update public.wa_care_answers set reviewer=u,approved=now() where id=(p_args->>'id')::uuid and line=p_line
       and author<>u and reviewer is null and expires>=today;
     if not found then raise exception 'Serve un secondo amministratore'; end if;
   elsif p_action='retire' then
     update public.wa_care_answers set expires=today-1 where id=(p_args->>'id')::uuid and line=p_line;
   end if;
   return coalesce((select jsonb_agg(to_jsonb(q)) from (select id,topic,site,lang,body,created,expires,approved,reviewer,author=u own
     from public.wa_care_answers where line=p_line and expires>=today and (admin or approved is not null)
     order by created desc) q),'[]'::jsonb);
 end if;
 select * into t from public.support_tickets where id=(p_args->>'ticket')::uuid and company_id=c
   and source='whatsapp' and (admin or assigned_to=u) and stato in ('aperto','in_lavorazione') for update;
 if not found then raise exception 'Richiesta non disponibile'; end if;
 select * into latest from public.wa_assistenza_turni where ticket_id=t.id and company_id=c and line_id=p_line
  and contact_id=t.contact_id order by created_at desc,message_id desc limit 1;
 if not found or latest.message_id is distinct from (p_args->>'last')::uuid then raise exception 'Aggiornare la coda'; end if;
 if p_action='history' then
   return jsonb_build_object('turns',(select jsonb_agg(jsonb_build_object('topic',a.topic,'state',a.state,
    'text',a.response_text,'version',a.response_version,'received',a.created_at,'media',m.message_type,
    'delivery',case when w.read_at is not null then 'read' when w.delivered_at is not null then 'delivered' else w.delivery_status end)
    order by a.created_at desc) from public.wa_assistenza_turni a join public.whatsapp_messages m on m.id=a.message_id and m.company_id=c
    left join public.whatsapp_messages w on w.wa_message_id=a.outbound_id and w.company_id=c and w.wa_number_id=p_line
    where a.company_id=c and a.line_id=p_line and a.ticket_id=t.id),
    'events',(select jsonb_agg(jsonb_build_object('action',e.action,'at',e.happened,'detail',e.detail,
      'actor',concat_ws(' ',p.first_name,p.last_name)) order by e.id desc) from public.wa_care_events e
      left join public.profiles p on p.id=e.actor and p.company_id=c where e.ticket=t.id));
 end if;
 if p_action in ('context','link','slots','preference') then
   if not admin then raise exception 'Accesso negato'; end if;
   select p.id into customer from public.marketing_contacts m join public.profiles p on p.id=m.customer_profile_id
    and p.company_id=c and p.deleted_at is null where m.company_id=c and m.id=t.contact_id and m.deleted_at is null;
   if p_action='context' then
     return jsonb_build_object('linked',customer is not null,
     'orders',(select jsonb_agg(jsonb_build_object('id',id,'name',coalesce(order_code,left(description,75)))) from public.orders
       where company_id=c and customer_id=customer and deleted_at is null),
     'calls',(select jsonb_agg(jsonb_build_object('id',k.id,'name',k.subject,'order',k.order_id)) from public.tickets k
       where k.company_id=c and k.customer_id=customer and exists(select from public.ai_fish_assistance f where f.company_id=c
        and f.customer_id=customer and f.ticket_id=k.id and f.identity_verified_at is not null)),
     'appointments',(select jsonb_agg(jsonb_build_object('day',appointment_date,'time',appointment_time,'state',status)) from public.appointments
       where company_id=c and contact_id=t.contact_id and appointment_date between today and today+60 and not is_completed),
     'calendars',(select jsonb_agg(jsonb_build_object('id',id,'name',name)) from public.marketing_calendars where company_id=c and is_active));
   end if;
   if p_action='link' then
     if customer is null or (deal is null and call_ticket is null) or (p_args->>'verified') is distinct from 'true'
      or (deal is not null and not exists(select from public.orders where company_id=c and customer_id=customer and id=deal and deleted_at is null))
      or (call_ticket is not null and not exists(select from public.tickets k join public.ai_fish_assistance f
       on f.ticket_id=k.id and f.customer_id=k.customer_id and f.company_id=c and f.identity_verified_at is not null
       where k.id=call_ticket and k.company_id=c and k.customer_id=customer and (deal is null or k.order_id is null or k.order_id=deal)))
      then raise exception 'Verificare cliente e pratica'; end if;
     payload:=jsonb_build_object('order',deal,'call',call_ticket);
   else
     if not coalesce(day between today and today+60,false) then raise exception 'Data non valida'; end if;
     perform 1 from public.marketing_calendars where id=cal and company_id=c and is_active for update;
     if not found then raise exception 'Calendario non valido'; end if;
     select array_agg(v order by v) into slots from unnest(public.calendar_booking_slots(cal,day,null)) v
       where (day+v::time) at time zone 'Europe/Rome'>now();
     if p_action='slots' then return to_jsonb(coalesce(slots,'{}')); end if;
     if not coalesce(slot=any(slots),false) then raise exception 'Orario non più disponibile'; end if;
     payload:=jsonb_build_object('calendar',cal,'day',day,'slot',slot);
   end if;
 elsif p_action='correct' and category=any(categories) then
   payload:=jsonb_build_object('topic',category,'original',latest.topic);
 elsif p_action='assign' and admin then
   if not coalesce(public.wa_care_staff(who,c),false) or t.assigned_to is distinct from (p_args->>'previous')::uuid then raise exception 'Aggiornare il responsabile'; end if;
   payload:=jsonb_build_object('owner',who);
 elsif p_action='take' and admin and t.assigned_to is null then who:=u;
 elsif p_action='release' and t.assigned_to=u then who:=null;
 elsif p_action='close' and (t.assigned_to=u or (admin and t.assigned_to is null)) then null;
 else raise exception 'Azione non consentita'; end if;
 if p_action in ('assign','take','release','close') then
   if exists(select from public.wa_assistenza_turni where ticket_id=t.id and state='pending' and created_at>now()-interval '1 minute')
    then raise exception 'Invio in corso'; end if;
   update public.support_tickets set assigned_to=case when p_action='close' then assigned_to else who end,
    stato=case when p_action='close' then 'risolto' when who is null then 'aperto' else 'in_lavorazione' end,
    resolved_at=case when p_action='close' then now() else null end,updated_at=now() where id=t.id and company_id=c;
 end if;
 insert into public.wa_care_events(ticket,message,actor,action,detail) values(t.id,latest.message_id,u,p_action,payload);
 return jsonb_build_object('ok',true);
end $$;
