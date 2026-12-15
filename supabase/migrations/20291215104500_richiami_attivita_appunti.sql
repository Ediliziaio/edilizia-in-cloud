set local lock_timeout='3s';
set local statement_timeout='30s';
alter table public.tasks add column if not exists callback_overdue_at timestamptz;
alter table public.marketing_contact_notes add column if not exists callback_source text;
alter table public.tasks add column if not exists callback_minutes smallint not null default 10 check(callback_minutes in (5,10,15,30));
alter table public.tasks add column if not exists callback_moves integer not null default 0;
-- Solo le attività generate da un richiamo hanno callback_at.
alter table public.tasks add column if not exists callback_at timestamptz;
alter table public.tasks add column if not exists callback_label text;
alter table public.tasks add column if not exists callback_notified_at timestamptz;
create unique index if not exists tasks_richiamo_aperto on public.tasks(company_id,opportunity_id)
 where callback_at is not null and status not in ('completata','annullata');
create index if not exists tasks_richiamo_avviso on public.tasks(callback_at)
 where callback_at is not null and callback_notified_at is null and status not in ('completata','annullata');

-- Se l'operatore conclude l'attività non cancellare una nuova azione già impostata.
create or replace function public.allinea_task_richiamo() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  chiusa boolean := tg_op='DELETE';
  v_name text;
begin
  if old.callback_at is not null and old.status in ('completata','annullata') and tg_op='UPDATE'
    and new.status not in ('completata','annullata') then
    raise exception 'Pianifica un nuovo richiamo dalla trattativa';
  end if;
  if old.callback_at is null or old.status in ('completata','annullata') then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if tg_op='UPDATE' then
    -- Le FK possono scollegare l'attività quando viene eliminato il contatto o la trattativa.
    if (new.opportunity_id is null and not exists(select 1 from public.marketing_opportunities where id=old.opportunity_id))
      or (new.contact_id is null and not exists(select 1 from public.marketing_contacts where id=old.contact_id)) then
      new.callback_at:=null;
      new.callback_label:=null;
      new.status:='completata';
      new.completed_at:=now();
      return new;
    end if;
    if new.company_id is distinct from old.company_id or new.opportunity_id is distinct from old.opportunity_id
      or new.contact_id is distinct from old.contact_id then
      raise exception 'Modifica il richiamo dalla trattativa di origine';
    end if;
    chiusa:=new.status in ('completata','annullata');
    if not chiusa and (new.assigned_to is distinct from old.assigned_to or new.due_date is distinct from old.due_date or new.callback_at is distinct from old.callback_at) then
      if new.due_date is null or new.assigned_to is null then raise exception 'Data e incaricato richiesti'; end if;
      select trim(concat_ws(' ',first_name,last_name)) into v_name from public.profiles
        where id=new.assigned_to and company_id=old.company_id;
      if not found or v_name='' then raise exception 'Incaricato non disponibile'; end if;
      new.callback_at:=(new.due_date + (new.callback_at at time zone 'Europe/Rome')::time) at time zone 'Europe/Rome';
      new.callback_label:='Richiamare (tel) · '||to_char(new.callback_at at time zone 'Europe/Rome','HH24:MI')||' · '||v_name;
      if new.callback_at is distinct from old.callback_at then
        new.callback_moves:=old.callback_moves+1;
      end if;
      new.callback_notified_at:=null; new.callback_overdue_at:=null;
      if new.title like 'Richiamare alle __:__ · %' then
        new.title:='Richiamare alle '||to_char(new.callback_at at time zone 'Europe/Rome','HH24:MI')||substring(new.title from length('Richiamare alle 00:00')+1);
      end if;
    elsif not chiusa then return new; end if;
  end if;
  update public.marketing_opportunities
    set next_action=case when not chiusa then new.callback_label end,
        next_action_date=case when not chiusa then new.due_date end
    where company_id=old.company_id and id=old.opportunity_id and contact_id=old.contact_id
      and next_action=old.callback_label and next_action_date=old.due_date and deleted_at is null;
  if not found and exists(select 1 from public.marketing_opportunities where id=old.opportunity_id and company_id=old.company_id and deleted_at is null and next_action=old.callback_label and next_action_date=old.due_date) then
    raise exception 'Non puoi aggiornare il richiamo della trattativa';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists allinea_task_richiamo on public.tasks;
create trigger allinea_task_richiamo before update of status,due_date,assigned_to,callback_at,company_id,opportunity_id,contact_id or delete
 on public.tasks for each row execute function public.allinea_task_richiamo();

-- Aggiorna la prossima azione e il registro nella stessa transazione.
-- La coda legge next_action_date. Non duplichiamo la scadenza in call_logs:
-- una data storica continuerebbe a prevalere anche dopo uno spostamento.
drop function if exists public.esito_opportunita(uuid,uuid,uuid,uuid,text,date,text,text,date,time,uuid);
create or replace function public.esito_opportunita(
 p_company uuid, p_opp uuid, p_contact uuid, p_request uuid,
 p_before text, p_before_date date, p_outcome text, p_notes text,
 p_date date, p_time time, p_owner uuid, p_minutes integer default 10
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_name text;
  v_task uuid;
  v_title text;
  v_at timestamptz;
  v_note text := nullif(trim(p_notes),'');
  v_esito text := case p_outcome when 'callback' then 'Da richiamare' when 'answered' then 'Risposto'
    when 'no_answer' then 'Non risponde' when 'busy' then 'Occupato' when 'wrong_number' then 'Numero errato'
    when 'schedule' then 'Richiamo pianificato' when 'complete' then 'Richiamo completato' end;
  v_action text;
  v_callback boolean := p_outcome in ('callback','schedule') or (p_date is not null and p_outcome <> 'complete');
  v_previous boolean := coalesce(p_before ilike 'Richiamare (tel)%',false);
begin
  if auth.uid() is null or p_outcome is null or p_outcome not in
    ('callback','answered','no_answer','busy','wrong_number','schedule','complete') then
    raise exception 'Esito non valido';
  end if;
  if p_request is null or p_contact is null then raise exception 'Contatto richiesto'; end if;
  select id into v_task from public.tasks where company_id=p_company and opportunity_id=p_opp
    and callback_at is not null and status not in ('completata','annullata') for update;
  select name into v_title from public.marketing_opportunities
    where id=p_opp and company_id=p_company and contact_id=p_contact and deleted_at is null
    and next_action is not distinct from p_before and next_action_date is not distinct from p_before_date
    for update;
  if not found then raise exception 'Riapri la scheda per verificare la prossima azione'; end if;
  if v_callback then
    if p_minutes is null or p_minutes not in (5,10,15,30) then raise exception 'Preavviso non valido'; end if;
    if p_date is null or p_time is null or p_date + p_time <= now() at time zone 'Europe/Rome' then
      raise exception 'Scegli una data e ora future';
    end if;
    select trim(concat_ws(' ', first_name,last_name)) into v_name from public.profiles
      where company_id=p_company and id=p_owner;
    if not found or v_name='' then raise exception 'Incaricato non disponibile'; end if;
    v_at:=(p_date+p_time) at time zone 'Europe/Rome';
    if v_at at time zone 'Europe/Rome' <> p_date+p_time then raise exception 'Orario non valido'; end if;
    v_action := 'Richiamare (tel) · ' || to_char(p_time,'HH24:MI') || ' · ' || v_name;
  elsif p_outcome='complete' and not v_previous then
    raise exception 'Nessun richiamo da completare';
  end if;
  if v_callback then
    if v_task is null then
      insert into public.tasks(id,company_id,opportunity_id,contact_id,title,assigned_to,due_date,callback_at,callback_label,created_by,callback_minutes)
      values(p_request,p_company,p_opp,p_contact,'Richiamare alle '||to_char(v_at at time zone 'Europe/Rome','HH24:MI')||' · '||coalesce(nullif(v_title,''),'Contatto'),p_owner,p_date,v_at,v_action,auth.uid(),p_minutes);
    else
      update public.tasks set assigned_to=p_owner,due_date=p_date,callback_at=v_at,callback_label=v_action,callback_minutes=p_minutes
        where id=v_task and company_id=p_company and contact_id=p_contact;
      if not found then raise exception 'Attività non aggiornata'; end if;
    end if;
  elsif v_previous and v_task is not null then
    update public.tasks set status='completata',completed_at=now() where id=v_task and company_id=p_company and contact_id=p_contact;
    if not found then raise exception 'Attività non completata'; end if;
  end if;
  if (v_callback or v_previous) and not exists(
    select 1 from public.marketing_opportunities where id=p_opp and company_id=p_company
      and next_action is not distinct from v_action
      and next_action_date is not distinct from (case when v_callback then p_date end)
  ) then
    update public.marketing_opportunities set next_action=v_action,
      next_action_date=case when v_callback then p_date end
      where company_id=p_company and id=p_opp;
    if not found then raise exception 'Richiamo non aggiornato'; end if;
  end if;
  if v_note is not null then
    insert into public.marketing_contact_notes(id,company_id,contact_id,opportunity_id,content,created_by,automatica,callback_source)
      values(p_request,p_company,p_contact,p_opp,
        v_esito||case when v_callback then ' · '||to_char(p_date,'DD/MM/YYYY')||' · '||to_char(p_time,'HH24:MI')||' · '||v_name else '' end
        ||chr(10)||v_note,auth.uid(),false,case when p_outcome in ('schedule','complete') then 'richiamo' else 'chiamata' end);
  end if;
  if p_outcome not in ('schedule','complete') then
    insert into public.call_logs(id,company_id,contact_id,user_id,outcome,notes,started_at,duration_sec,commercial_opportunity_id)
    values(p_request,p_company,p_contact,auth.uid(),p_outcome,
      nullif(concat_ws(' — ',case when v_callback then v_action || ' · ' || to_char(p_date,'DD/MM/YYYY') end,
      nullif(trim(p_notes),'')),''),now(),0,p_opp);
  end if;
  return case when v_callback or v_previous then v_action else p_before end;
end;
$$;
revoke all on function public.esito_opportunita(uuid,uuid,uuid,uuid,text,date,text,text,date,time,uuid,integer) from public,anon;
grant execute on function public.esito_opportunita(uuid,uuid,uuid,uuid,text,date,text,text,date,time,uuid,integer) to authenticated;

-- Un avviso in-app per scadenza, anche dopo uno spostamento.
create or replace function public.avvisa_richiami_crm() returns void
language sql security invoker set search_path='' as $$
  with avvisi as (
    update public.tasks t set callback_notified_at=now()
      where t.callback_at between now()-interval '5 minutes' and now()+make_interval(mins=>t.callback_minutes)
      and t.callback_notified_at is null and t.status not in ('completata','annullata')
      and exists(select 1 from public.profiles p where p.id=t.assigned_to and p.company_id=t.company_id)
      and exists(select 1 from public.marketing_opportunities o where o.company_id=t.company_id and o.id=t.opportunity_id
        and o.deleted_at is null and o.next_action=t.callback_label and o.next_action_date=t.due_date)
      and not exists(select 1 from public.user_notification_preferences p where p.user_id=t.assigned_to and not p.task_due_soon_in_app)
      returning t.*
  )
  insert into public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
    select company_id,assigned_to,'task_due','Richiamo alle '||to_char(callback_at at time zone 'Europe/Rome','HH24:MI'),
      title,'task',id,'/azienda/marketing/opportunita?apri='||opportunity_id from avvisi;
  with avvisi as (
    update public.tasks t set callback_overdue_at=now()
      where t.callback_at between now()-interval '1 day' and now()-interval '10 minutes'
      and t.callback_overdue_at is null and t.status not in ('completata','annullata')
      and not exists(select 1 from public.notifications n where n.entity_id=t.id and n.user_id=t.assigned_to and n.type='task_overdue' and n.created_at>=t.callback_at)
      and exists(select 1 from public.profiles p where p.id=t.assigned_to and p.company_id=t.company_id)
      and exists(select 1 from public.marketing_opportunities o where o.company_id=t.company_id and o.id=t.opportunity_id
        and o.deleted_at is null and o.next_action=t.callback_label and o.next_action_date=t.due_date)
      and not exists(select 1 from public.user_notification_preferences p where p.user_id=t.assigned_to and not p.task_overdue_in_app)
      returning t.*
  )
  insert into public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
    select company_id,assigned_to,'task_overdue','Richiamo scaduto · '||to_char(callback_at at time zone 'Europe/Rome','HH24:MI'),
      title,'task',id,'/azienda/marketing/opportunita?apri='||opportunity_id from avvisi;
$$;
revoke all on function public.avvisa_richiami_crm() from public,anon,authenticated;
select cron.schedule('richiami-crm','* * * * *','select public.avvisa_richiami_crm()');
