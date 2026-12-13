begin;
create table public.wa_assistenza_turni (
 message_id uuid primary key references public.whatsapp_messages(id) on delete cascade,
 company_id uuid not null references public.companies(id) on delete cascade,
 line_id uuid not null references public.ai_whatsapp_numbers(id) on delete cascade,
 contact_id uuid not null references public.marketing_contacts(id) on delete cascade,
 ticket_id uuid references public.support_tickets(id) on delete set null,
 topic text not null, outbound_id text, state text not null default 'review', created_at timestamptz not null default now()
);
create index wa_assistenza_coda on public.wa_assistenza_turni(company_id,line_id,contact_id,created_at desc);
create index wa_assistenza_ticket on public.wa_assistenza_turni(ticket_id,created_at desc);
alter table public.wa_assistenza_turni enable row level security;
revoke all on public.wa_assistenza_turni from public,anon,authenticated;
grant select,insert,update on public.wa_assistenza_turni to service_role;

-- Serialize by conversation, never by last name or message text.
create function public.wa_assistenza_registra(p_id uuid,p_topic text,p_auto boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare m public.whatsapp_messages%rowtype; t public.support_tickets%rowtype;
 high boolean:=p_topic in ('urgenza','reclamo','priorita'); notify_admin boolean:=false;
 can_send boolean:=false; human_active boolean; recipient uuid;
begin
 select * into strict m from public.whatsapp_messages where id=p_id and direction='inbound';
 perform pg_advisory_xact_lock(hashtextextended(m.wa_number_id::text||m.contact_id::text,0));
 if exists(select from public.wa_assistenza_turni where message_id=p_id) then return false; end if;
 select s.* into t from public.support_tickets s
 where s.company_id=m.company_id and s.contact_id=m.contact_id and s.source='whatsapp'
 and s.stato in ('aperto','in_lavorazione')
 and exists(select from public.wa_assistenza_turni a where a.ticket_id=s.id and a.line_id=m.wa_number_id)
 order by s.created_at desc limit 1 for update;
 human_active:=exists(
   select from public.whatsapp_messages w where w.company_id=m.company_id and w.wa_number_id=m.wa_number_id
   and w.contact_id=m.contact_id and w.direction='outbound' and w.created_at>now()-interval '30 minutes'
   and not exists(select from public.wa_assistenza_turni a where a.line_id=m.wa_number_id and a.contact_id=m.contact_id
     and a.state='sent' and a.outbound_id=w.wa_message_id)
 );
 can_send:=p_auto and t.id is null and not human_active;
 if t.id is null and (p_topic not in ('saluto','grazie') or not p_auto) then
   insert into public.support_tickets(company_id,contact_id,titolo,descrizione,urgenza,categoria,source,channel_msg_id)
   values(m.company_id,m.contact_id,'Assistenza WhatsApp · '||p_topic,'Verificare la conversazione nella scheda del contatto.',
    case when high then 'alta' else 'media' end,case when p_topic='reclamo' then 'lamentela' when p_topic in ('urgenza','assistenza') then 'problema_tecnico' else 'richiesta_info' end,
    'whatsapp',m.id::text) returning * into t;
   notify_admin:=true;
 elsif t.id is not null then
   notify_admin:=high and t.urgenza is distinct from 'alta';
   update public.support_tickets set updated_at=now(),urgenza=case when high then 'alta' else urgenza end where id=t.id;
   can_send:=p_auto and not human_active and p_topic='urgenza' and t.stato='aperto' and not exists(
     select from public.wa_assistenza_turni where ticket_id=t.id and topic='urgenza' and state in ('pending','sent'));
 end if;
 if p_topic in ('saluto','grazie') and exists(select from public.wa_assistenza_turni where line_id=m.wa_number_id
   and contact_id=m.contact_id and created_at>now()-interval '30 minutes') then can_send:=false; end if;
 insert into public.wa_assistenza_turni(message_id,company_id,line_id,contact_id,ticket_id,topic,created_at,state)
 values(p_id,m.company_id,m.wa_number_id,m.contact_id,t.id,p_topic,coalesce(m.created_at,now()),case when can_send then 'pending' else 'review' end);
 if notify_admin then
   begin
    for recipient in select distinct p.id from public.profiles p join public.user_roles r on r.user_id=p.id
     where p.company_id=m.company_id and r.role::text='company_admin' and p.deleted_at is null and not coalesce(p.is_blocked,false)
     and not exists(select from public.user_notification_preferences pref where pref.user_id=p.id and pref.task_assigned_in_app=false)
    loop
     perform public.create_notification(m.company_id,recipient,'task_assigned',
       case when high then 'WhatsApp · priorità alta' else 'Assistenza WhatsApp' end,
       'Richiesta da verificare nella coda del numero.','support_ticket',t.id,'/azienda/whatsapp/numeri/'||m.wa_number_id);
    end loop;
   exception when others then raise warning 'Notifica assistenza non generata (%)',sqlstate; end;
 end if;
 return can_send;
end $$;
revoke all on function public.wa_assistenza_registra(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.wa_assistenza_registra(uuid,text,boolean) to service_role;

create function public.wa_assistenza_coda_admin(p_line uuid,p_close uuid default null,p_last uuid default null,p_action text default 'close')
returns table(ticket uuid,contact uuid,topic text,state text,urgent boolean,received timestamptz,last_id uuid,ownership text,subject text)
language plpgsql security definer set search_path='' as $$
declare c uuid:=public.get_my_company_id();
begin
 if not coalesce(public.has_role(auth.uid(),'company_admin') and not public.utente_bloccato()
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
revoke all on function public.wa_assistenza_coda_admin(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.wa_assistenza_coda_admin(uuid,uuid,uuid,text) to authenticated;
commit;
