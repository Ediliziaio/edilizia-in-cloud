-- Collegamenti facoltativi. Le letture dei documenti passano dalle policy del modulo.
alter table public.tasks add column source_kind text, add column source_id uuid,
 add column planned_start date,
 add constraint task_dates_ordered check (planned_start is null or due_date is null or planned_start<=due_date::date),
 add constraint task_source_pair check ((source_kind is null)=(source_id is null));
create index tasks_source_idx on public.tasks(company_id,source_kind,source_id) where source_id is not null;
create or replace function public.attivita_fonti(p_company uuid,p_kind text,p_id uuid default null,p_search text default '') returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; label_key text;
begin
 if auth.uid() is null or p_company is distinct from public.get_effective_company_id()
 or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false then raise insufficient_privilege; end if;
 label_key:=case p_kind when 'quotes' then 'quote_number' when 'purchase_orders' then 'oda_number'
 when 'invoices' then 'invoice_number' when 'ddt_ricezione' then 'numero_ddt'
 when 'tickets' then 'subject' when 'campo_rapportini' then 'descrizione_lavori' end;
 if label_key is null then raise invalid_parameter_value; end if;
 execute format('select coalesce(jsonb_agg(r),''[]''::jsonb) from (
 select d.id,left(coalesce(nullif(d.%I::text,''''),d.id::text),100) as label,%s as parent
 from public.%I d where d.company_id=$1 and ($2 is null or d.id=$2)
 and ($2 is not null or strpos(lower(coalesce(d.%I::text,'''')),lower($3))>0)
 order by d.created_at desc,d.id limit 35) r',label_key,case when p_kind='campo_rapportini' then 'd.order_id' else 'null::uuid' end,p_kind,label_key)
 into result using p_company,p_id,left(coalesce(p_search,''),90);
 return result;
end $$;
revoke all on function public.attivita_fonti(uuid,text,uuid,text) from public,anon;
grant execute on function public.attivita_fonti(uuid,text,uuid,text) to authenticated;
create function public.task_source_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.source_id is null then return new; end if;
 if tg_op='UPDATE' and (new.source_kind,new.source_id,new.company_id) is not distinct from (old.source_kind,old.source_id,old.company_id) then return new; end if;
 if jsonb_array_length(public.attivita_fonti(new.company_id,new.source_kind,new.source_id))<>1 then raise insufficient_privilege; end if;
 return new;
end $$;
create trigger task_source_guard before insert or update of source_kind,source_id,company_id on public.tasks for each row execute function public.task_source_guard();

-- Il diario conserva i passaggi anche quando il registro comprime due salvataggi.
create table public.task_transitions (
 id bigint generated always as identity primary key, company_id uuid not null,task_id uuid not null references public.tasks(id) on delete cascade,
 actor uuid not null, assigned_to uuid, created_at timestamptz not null default now(), previous_status text,next_status text, previous_project uuid,next_project uuid
);
create index task_transitions_task_idx on public.task_transitions(company_id,task_id,created_at desc);
alter table public.task_transitions enable row level security;
revoke all on public.task_transitions from public,anon,authenticated;
grant select on public.task_transitions to authenticated;
create policy read_task_transitions on public.task_transitions for select to authenticated using(
 company_id=public.get_effective_company_id() and public.utente_bloccato() is false and public.utente_e_cliente_esterno() is false and
 exists(select 1 from public.tasks t where t.id=task_id and t.company_id=task_transitions.company_id));
create function public.task_transition_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then return new;end if;
 if (old.status,old.internal_project_id,old.assigned_to) is distinct from (new.status,new.internal_project_id,new.assigned_to) then
 insert into public.task_transitions(company_id,task_id,actor,assigned_to,previous_status,next_status,previous_project,next_project)
 values(new.company_id,new.id,auth.uid(),new.assigned_to,old.status,new.status,old.internal_project_id,new.internal_project_id);
 end if;
 return new;
end $$;
create trigger task_transition_event after update of status,assigned_to,internal_project_id on public.tasks for each row execute function public.task_transition_event();

alter table public.task_comments add column mention_user_id uuid;
create function public.task_collaboration_event() returns trigger language plpgsql security definer set search_path='' as $$
declare r jsonb; c uuid; k uuid; a uuid; m uuid;
begin
 if auth.uid() is null then return null; end if;
 r:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 if tg_table_name='task_projects' then
 c:=(r->>'company_id')::uuid;k:=(r->>'id')::uuid;
 else
 k:=(r->>'task_id')::uuid;
 select company_id,assigned_to into c,a from public.tasks where id=k;
 if c is null then return null; end if;
 if tg_table_name='task_comments' and tg_op='INSERT' and r->>'mention_user_id' is not null then
 m:=(r->>'mention_user_id')::uuid;
 if m is distinct from a or auth.uid() is distinct from (r->>'user_id')::uuid or
 not exists(select 1 from public.profiles p where p.id=m and p.company_id=c and p.deleted_at is null and not coalesce(p.is_blocked,false)) then raise insufficient_privilege;end if;
 if m<>auth.uid() then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(c,m,'task_mention','Menzione in una tua attività','Apri la conversazione','/azienda/attivita?vista=progetti&commenti='||k);
 end if;
 end if;
 end if;
 insert into public.user_action_log(company_id,user_id,tabella,record_id,azione,etichetta)
 values(c,auth.uid(),tg_table_name,k::text,lower(tg_op),case when tg_table_name='task_projects' then left(r->>'name',90) else 'Attività · '||left(k::text,8) end);
 return null;
end $$;
do $$declare t text;begin
 foreach t in array array['task_projects','task_comments','task_checklist_items','task_attachments'] loop
 execute format('create trigger task_collaboration_event after insert or update or delete on public.%I for each row execute function public.task_collaboration_event()',t);
 end loop;
end$$;
revoke all on function public.task_transition_event(), public.task_collaboration_event() from public,anon,authenticated;
create or replace function public.registro_fonti() returns table(area text,tabelle text[])
language sql immutable set search_path='' as $$
  with fonti(area, tabelle) as (values
    ('attivita', array['tasks','tickets','task_projects','task_comments','task_checklist_items','task_attachments']),
    ('commerciale', array['marketing_contacts','marketing_opportunities','quotes','appointments']),
    ('cantieri', array['orders','order_work_phases','campo_rapportini','giornale_lavori','sal_records','site_deliveries','note_cantiere']),
    ('acquisti', array['suppliers','purchase_orders','ddt_ricezione','goods_receipts','warehouse_movements','warehouse_stock']),
    ('amministrazione', array['invoices','invoice_payments','fatture_ricevute','documenti_fiscali','scadenze'])
  ) select * from fonti;
$$;
revoke all on function public.registro_fonti() from public,anon,authenticated;

create or replace function public.attivita_registro_periodo(
  p_company uuid, p_day date, p_end date, p_person uuid default null,
  p_area text default '', p_search text default '', p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  dal timestamptz := p_day::timestamp at time zone 'Europe/Rome';
  fino timestamptz := (p_end + 1)::timestamp at time zone 'Europe/Rome';
begin
  if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.registro_accesso(p_company) is not true or public.utente_bloccato() is not false then
    raise exception 'Registro non disponibile' using errcode = '42501';
  end if;
  if p_end is null or p_end < p_day or p_end-p_day>365 or p_day is null or p_offset is null or p_offset < 0 or length(p_search) > 100 then
    raise exception 'Filtri non validi' using errcode = '22023';
  end if;
  with fonti as (select * from public.registro_fonti()), giorno as materialized (
    select l.id, l.created_at, l.user_id, l.volte, f.area, l.tabella, l.azione, l.etichetta,
      nullif(btrim(concat_ws(' ',p.first_name,p.last_name)), '') as persona,
      case when l.tabella in ('tasks','orders','tickets','quotes','purchase_orders','ddt_ricezione','invoices','campo_rapportini','task_comments','task_checklist_items','task_attachments','task_projects') and l.azione <> 'delete'
        and l.record_id ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then l.record_id end as record_id,
      array(select k from unnest(l.campi_modificati) k
        where k in ('status','title','due_date','assigned_to','priority','notes','stage_id','estimated_hours','actual_hours','quantity','description','completed_at','internal_project_id','source_id','planned_start','order_id')) as campi
    from public.user_action_log l
    join fonti f on l.tabella = any(f.tabelle)
    left join public.profiles p on p.id=l.user_id and p.company_id=l.company_id
    where l.company_id=p_company and l.created_at >= dal and l.created_at < fino
  ), filtrate as materialized (
    select * from giorno
    where (p_person is null or user_id = p_person)
      and (coalesce(p_area,'')='' or area=p_area)
      and (coalesce(btrim(p_search),'')='' or strpos(lower(concat_ws(' ',etichetta,persona)),lower(btrim(p_search)))>0)
  ), gruppi as (
    select user_id,persona,tabella,azione,count(*) as numero,case when count(*)=1 then min(etichetta) end as esempio
    from filtrate group by user_id,persona,tabella,azione
  ), riepilogo as (
    select user_id,persona,jsonb_agg(jsonb_build_object(
      'tabella',tabella,'azione',azione,'numero',numero,'esempio',esempio) order by tabella,azione) as operazioni
    from gruppi group by user_id,persona
  ), pagina as (
    select * from filtrate order by created_at desc, id desc offset p_offset limit 40
  )
  select jsonb_build_object(
    'persone',coalesce((select jsonb_agg(jsonb_build_object('id',user_id,'nome',persona) order by persona,user_id)
        from (select distinct user_id,persona from giorno) persone),'[]'::jsonb),
    'riepilogo',coalesce((select jsonb_agg(to_jsonb(r) order by persona,user_id) from riepilogo r),'[]'::jsonb),
    'totale',count(*),'creazioni',count(*) filter(where azione='insert'),
    'modifiche',count(*) filter(where azione='update'),'eliminazioni',count(*) filter(where azione='delete'),
    'eventi',coalesce((select jsonb_agg(to_jsonb(g) || jsonb_build_object('id',g.id::text) order by g.created_at desc,g.id desc) from pagina g),'[]'::jsonb)
  ) into result from filtrate;
  return result;
end;
$$;
revoke all on function public.attivita_registro_periodo(uuid,date,date,uuid,text,text,integer) from public, anon;
grant execute on function public.attivita_registro_periodo(uuid,date,date,uuid,text,text,integer) to authenticated;


create or replace function public.attivita_registro_giorno(p_company uuid,p_day date,p_person uuid default null,p_area text default '',p_search text default '',p_offset integer default 0)
 returns jsonb language sql stable security invoker set search_path='' as $$
 select public.attivita_registro_periodo(p_company,p_day,p_day,p_person,p_area,p_search,p_offset)
$$;

-- Il job orario esistente verifica anche la settimana conclusa, il lunedì dalle 08 di Roma.
alter table public.registro_deleghe add column settimanale boolean not null default false, add column ultima_settimana date;
create function public.registro_periodicita(p_company uuid,p_salva boolean,p_destinatario uuid,p_giornaliero boolean,p_settimanale boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare risultato jsonb;
begin
 risultato:=public.registro_configura(p_company,p_salva,p_destinatario,p_giornaliero);
 if p_salva then
  update public.registro_deleghe set settimanale=coalesce(p_settimanale,false) where company_id=p_company and destinatario=p_destinatario;
 end if;
 if risultato->'scelta' <> 'null'::jsonb then
 risultato:=jsonb_set(risultato,'{scelta,settimanale}',to_jsonb(coalesce((select settimanale from public.registro_deleghe where company_id=p_company),false)));
 end if;
 return risultato;
end $$;
revoke all on function public.registro_periodicita(uuid,boolean,uuid,boolean,boolean) from public,anon;
grant execute on function public.registro_periodicita(uuid,boolean,uuid,boolean,boolean) to authenticated;
create function public.registro_reset_settimana() returns trigger language plpgsql set search_path='' as $$
begin
 if new.destinatario is distinct from old.destinatario then new.settimanale:=false;new.ultima_settimana:=null;end if;
 return new;
end $$;
create trigger registro_reset_settimana before update of destinatario on public.registro_deleghe for each row execute function public.registro_reset_settimana();
create or replace function public.registro_consegna(istante timestamptz default now()) returns integer
language plpgsql security definer set search_path='' as $$
declare
  locale timestamp := istante at time zone 'Europe/Rome';
  giorno date := locale::date-1;
  numero integer; consegnate integer:=0;
begin
  if locale::time < time '08:00' then return 0; end if;
  with pronte as (
    update public.registro_deleghe d set ultimo_giorno=giorno
    where d.giornaliero and (d.ultimo_giorno is null or d.ultimo_giorno<giorno)
      and exists(select from public.registro_incaricabili(d.company_id) where id=d.destinatario)
    returning d.company_id,d.destinatario
  )
  insert into public.notifications(company_id,user_id,type,title,body,action_url)
  select d.company_id,d.destinatario,'registro_giorno','Report attività · '||to_char(giorno,'DD/MM/YYYY'),
    format('%s %s · %s %s. Apri il riepilogo per persona.',r.n,
      case when r.n=1 then 'operazione' else 'operazioni' end,r.persone,
      case when r.persone=1 then 'persona' else 'persone' end),
    '/azienda/attivita?tab=registro&riepilogo=persone&giorno='||to_char(giorno,'YYYY-MM-DD')
  from pronte d cross join lateral (
    select count(*) n,count(distinct l.user_id) persone from public.user_action_log l
    join public.registro_fonti() f on l.tabella=any(f.tabelle)
    where l.company_id=d.company_id and l.created_at>=giorno::timestamp at time zone 'Europe/Rome'
      and l.created_at<(giorno+1)::timestamp at time zone 'Europe/Rome'
  ) r;
  get diagnostics numero=row_count;
  if extract(isodow from locale)=1 then
  with pronte as (
    update public.registro_deleghe d set ultima_settimana=giorno
    where d.settimanale and (d.ultima_settimana is null or d.ultima_settimana<giorno)
      and exists(select from public.registro_incaricabili(d.company_id) where id=d.destinatario)
    returning d.company_id,d.destinatario
  )
  insert into public.notifications(company_id,user_id,type,title,body,action_url)
  select d.company_id,d.destinatario,'registro_settimana','Settimana fino al '||to_char(giorno,'DD/MM/YYYY'),
    format('%s %s · %s %s. Apri il riepilogo per persona.',r.n,
      case when r.n=1 then 'operazione' else 'operazioni' end,r.persone,
      case when r.persone=1 then 'persona' else 'persone' end),
    '/azienda/attivita?tab=registro&riepilogo=persone&periodo=7&giorno='||to_char(giorno,'YYYY-MM-DD')
  from pronte d cross join lateral (
    select count(*) n,count(distinct l.user_id) persone from public.user_action_log l
    join public.registro_fonti() f on l.tabella=any(f.tabelle)
    where l.company_id=d.company_id and l.created_at>=(giorno-6)::timestamp at time zone 'Europe/Rome'
      and l.created_at<(giorno+1)::timestamp at time zone 'Europe/Rome'
  ) r;
  get diagnostics consegnate=row_count;
  end if;
  return numero+consegnate;
end;
$$;
