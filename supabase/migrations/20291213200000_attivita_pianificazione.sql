-- Sessioni personali. Nessuna riscrittura automatica del consuntivo manuale.
create table public.task_sessions(
 id bigint generated always as identity primary key, company_id uuid not null, task_id uuid not null references public.tasks on delete cascade,
 user_id uuid not null, started_at timestamptz not null default clock_timestamp(), ended_at timestamptz,
 finished boolean not null default false, check(ended_at is null or ended_at>=started_at)
);
create unique index task_session_running on public.task_sessions(user_id) where ended_at is null;
create index task_session_range on public.task_sessions(company_id,user_id,started_at desc);
alter table public.task_sessions enable row level security;
revoke all on public.task_sessions from public,anon,authenticated;
grant select on public.task_sessions to authenticated;
create policy session_read on public.task_sessions for select to authenticated using(
 company_id=public.get_effective_company_id() and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and (user_id=auth.uid() or ((public.e_amministratore_di(company_id) or public.has_permission_for_company(auth.uid(),'can_view_team_tasks',company_id))
 and exists(select from public.tasks t where t.id=task_id and t.company_id=task_sessions.company_id))));

create function public.attivita_timer(p_company uuid,p_task uuid,p_command text,p_session bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); lastrow public.task_sessions; running uuid; seconds numeric;
begin
 if u is null or p_company is null or p_company is distinct from public.get_effective_company_id() or
 public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false then raise insufficient_privilege;end if;
 if p_command is null then raise invalid_parameter_value;end if;
 if p_command<>'read' then
 if public.utente_sola_lettura(p_company) is not false then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 select * into lastrow from public.task_sessions where company_id=p_company and user_id=u and task_id=p_task order by id desc limit 1 for update;
 if lastrow.id is distinct from p_session then raise exception 'Timer cambiato. Aggiorna la scheda.';end if;
 if p_command='start' then
 perform 1 from public.tasks t where t.id=p_task and t.company_id=p_company and t.assigned_to=u and t.completed_at is null
 and t.status not in ('completata','in_attesa') and not exists(select from public.company_task_statuses s where s.company_id=t.company_id and s.value=t.status and s.stage in ('done','blocked')) for update;
 if not found then raise insufficient_privilege;end if;
 if exists(select from public.task_sessions where user_id=u and ended_at is null) then raise exception 'Ferma prima il timer attivo.';end if;
 insert into public.task_sessions(company_id,task_id,user_id) values(p_company,p_task,u);
 elsif p_command in ('pause','finish') and lastrow.id is not null and not lastrow.finished and (lastrow.ended_at is null or p_command='finish') then
 update public.task_sessions set ended_at=coalesce(ended_at,clock_timestamp()),finished=p_command='finish' where id=lastrow.id;
 else raise invalid_parameter_value;end if;
 end if;
 select * into lastrow from public.task_sessions where company_id=p_company and user_id=u and task_id=p_task order by id desc limit 1;
 select task_id into running from public.task_sessions where user_id=u and company_id=p_company and ended_at is null;
 select coalesce(sum(extract(epoch from ended_at-started_at)),0) into seconds from public.task_sessions where company_id=p_company and user_id=u and task_id=p_task;
 return jsonb_build_object('id',lastrow.id,'start',case when lastrow.ended_at is null then lastrow.started_at end,'finished',lastrow.finished,'running',running,'seconds',seconds);
end $$;
revoke all on function public.attivita_timer(uuid,uuid,text,bigint) from public,anon;
grant execute on function public.attivita_timer(uuid,uuid,text,bigint) to authenticated;
create function public.task_close_clock() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.assigned_to is distinct from new.assigned_to or new.completed_at is not null or new.status in ('completata','in_attesa') or exists(select from public.company_task_statuses where company_id=new.company_id and value=new.status and stage in ('done','blocked')) then
 update public.task_sessions set ended_at=clock_timestamp(),finished=true where task_id=new.id and ended_at is null;
 end if;return new;
end $$;
create trigger task_close_clock after update of status,completed_at,assigned_to on public.tasks for each row execute function public.task_close_clock();

-- Stato effettivo alla fine di un giorno. Le schede non più autorizzate rimangono escluse.
create table public.task_day_versions(
 id bigint generated always as identity primary key,company_id uuid not null,task_id uuid not null references public.tasks on delete cascade,
 recorded_at timestamptz not null default clock_timestamp(),assigned_to uuid,due_day date,status text,closed boolean not null
);
create index task_day_lookup on public.task_day_versions(company_id,task_id,recorded_at desc,id desc);
alter table public.task_day_versions enable row level security;
revoke all on public.task_day_versions from public,anon,authenticated;
grant select on public.task_day_versions to authenticated;
create policy task_versions_visible on public.task_day_versions for select to authenticated using(
 company_id=public.get_effective_company_id() and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and (public.e_amministratore_di(company_id) or public.has_permission_for_company(auth.uid(),'can_view_team_tasks',company_id))
 and exists(select from public.tasks t where t.id=task_id and t.company_id=task_day_versions.company_id));
create function public.record_task_version() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and (old.assigned_to,old.due_date,old.status,old.completed_at) is not distinct from (new.assigned_to,new.due_date,new.status,new.completed_at) then return new; end if;
 if new.company_id is not null then
 insert into public.task_day_versions(company_id,task_id,assigned_to,due_day,status,closed)
 values(new.company_id,new.id,new.assigned_to,new.due_date::date,new.status,new.completed_at is not null or coalesce(new.status='completata',false) or exists(select from public.company_task_statuses s where s.company_id=new.company_id and s.value=new.status and s.stage='done'));
 end if;return new;
end $$;
create trigger record_task_version after insert or update of assigned_to,due_date,status,completed_at on public.tasks for each row execute function public.record_task_version();
insert into public.task_day_versions(company_id,task_id,assigned_to,due_day,status,closed)
select t.company_id,t.id,t.assigned_to,t.due_date::date,t.status,t.completed_at is not null or coalesce(t.status='completata',false) or exists(select from public.company_task_statuses s where s.company_id=t.company_id and s.value=t.status and s.stage='done')
from public.tasks t where company_id is not null;

-- Le date sono confermate insieme oppure viene annullata l’intera ripianificazione.
create function public.attivita_piano(p_company uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r jsonb; result jsonb; d date; a timestamptz; b timestamptz; uid uuid;
begin
 if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id() or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false then raise insufficient_privilege;end if;
 if p_action='day' then
 d:=(p_data->>'day')::date;uid:=(p_data->>'person')::uuid;
 a:=d::timestamp at time zone 'Europe/Rome';b:=(d+1)::timestamp at time zone 'Europe/Rome';
 with versions as (select distinct on(task_id) * from public.task_day_versions where company_id=p_company and recorded_at<b order by task_id,recorded_at desc,id desc)
 select jsonb_build_object('available',exists(select from versions where assigned_to=uid),
 'open',coalesce((select jsonb_agg(jsonb_build_object('id',v.task_id,'title',t.title,'due',v.due_day,'status',v.status) order by v.due_day) from versions v join public.tasks t on t.id=v.task_id where v.assigned_to=uid and v.closed=false and v.due_day<=d),'[]'::jsonb),
 'sessions',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'title',t.title,'start',greatest(s.started_at,a),'end',least(coalesce(s.ended_at,now()),b),'live',s.ended_at is null) order by s.started_at) from public.task_sessions s join public.tasks t on t.id=s.task_id where s.company_id=p_company and s.user_id=uid and s.started_at<b and coalesce(s.ended_at,now())>a),'[]'::jsonb)) into result;
 return result;
 elsif p_action='edges' then
 select coalesce(jsonb_agg(jsonb_build_array(x.depends_on_id,x.task_id)),'[]'::jsonb) into result from public.task_dependencies x join public.tasks t on t.id=x.task_id join public.tasks p on p.id=x.depends_on_id where t.company_id=p_company and p.company_id=p_company;
 return result;
 elsif p_action='move' then
 if public.e_amministratore_di(p_company) is not true or public.utente_sola_lettura(p_company) is not false or p_data is null or jsonb_array_length(p_data) not between 1 and 100 then raise insufficient_privilege; end if;
 for r in select value from jsonb_array_elements(p_data) order by value->>'id' loop
 if (r->>'start' is null and r->>'end' is null) or (r->>'start')::date > (r->>'end')::date then raise invalid_parameter_value;end if;
 update public.tasks t set planned_start=(r->>'start')::date,due_date=(r->>'end')::date,updated_at=clock_timestamp()
 where t.id=(r->>'id')::uuid and t.company_id=p_company and t.updated_at=(r->>'version')::timestamptz and t.completed_at is null and t.status not in ('completata','in_attesa')
 and not exists(select from public.company_task_statuses s where s.company_id=p_company and s.value=t.status and s.stage in ('blocked','done'));
 if not found then raise exception 'Piano cambiato o attività non modificabile. Aggiorna e riprova.';end if;
 end loop;return 'true'::jsonb;
 end if;raise invalid_parameter_value;
end $$;
revoke all on function public.attivita_piano(uuid,text,jsonb) from public,anon;
grant execute on function public.attivita_piano(uuid,text,jsonb) to authenticated;
-- Risposte e menzioni limitate alle persone coinvolte. Nessun testo nella notifica.
alter table public.task_comments add column reply_to uuid references public.task_comments(id) on delete set null,
 add column notify_ids uuid[] not null default '{}';
create function public.task_replies_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare t public.tasks; u uuid;
begin
 if tg_op='UPDATE' and new.notify_ids is distinct from old.notify_ids then raise insufficient_privilege;end if;
 if new.reply_to is not null and not exists(select from public.task_comments c where c.id=new.reply_to and c.task_id=new.task_id) then raise insufficient_privilege;end if;
 if tg_op='INSERT' and cardinality(new.notify_ids)>0 then
 select * into t from public.tasks where id=new.task_id;
 if auth.uid() is distinct from new.user_id or auth.uid() is null or t.company_id is distinct from public.get_effective_company_id() or cardinality(new.notify_ids)>10 then raise insufficient_privilege;end if;
 for u in select distinct unnest(new.notify_ids) loop
 if not exists(select from public.profiles where id=u and company_id=t.company_id and deleted_at is null and not coalesce(is_blocked,false))
 or (u is distinct from t.assigned_to and u is distinct from t.created_by and not exists(select from public.task_comments c where c.user_id=u and c.task_id=t.id)) then raise insufficient_privilege;end if;
 if u<>auth.uid() and u is distinct from new.mention_user_id then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(t.company_id,u,'task_mention','Menzione in una conversazione','Apri l’attività','/azienda/attivita?vista=progetti&commenti='||t.id);
 end if;
 end loop;
 end if;return new;
end $$;
create trigger task_replies_guard before insert or update on public.task_comments for each row execute function public.task_replies_guard();
-- Regole facoltative e coda persistente. Nessuna attività retroattiva.
create table public.task_quote_rules(company_id uuid primary key,steps jsonb not null);
create table public.task_quote_queue(company_id uuid not null,quote_id uuid primary key references public.quotes on delete cascade, steps jsonb not null,accepted_on date not null,processed_at timestamptz);
alter table public.task_quote_rules enable row level security;
alter table public.task_quote_queue enable row level security;
revoke all on public.task_quote_rules,public.task_quote_queue from public,anon,authenticated;
create function public.attivita_regole(p_company uuid,p_action text,p_steps jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.task_quote_queue; s jsonb; n integer:=0;
begin
 if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id() or public.e_amministratore_di(p_company) is not true or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false or public.utente_sola_lettura(p_company) is not false then raise insufficient_privilege;end if;
 if p_action='save' then
 if p_steps is null or jsonb_typeof(p_steps)<>'array' or jsonb_array_length(p_steps)>12 then raise invalid_parameter_value;end if;
 for s in select value from jsonb_array_elements(p_steps) loop
 if coalesce(length(trim(s->>'title')),0) not between 1 and 150 or coalesce((s->>'days')::int,-1) not between 0 and 365 or not exists(select from public.profiles p join public.user_roles r on r.user_id=p.id where p.company_id=p_company and p.id=(s->>'owner')::uuid and r.role::text in ('company_admin','company_staff') and p.deleted_at is null and not coalesce(p.is_blocked,false)) then raise invalid_parameter_value;end if;
 end loop;
 insert into public.task_quote_rules values(p_company,p_steps) on conflict(company_id) do update set steps=excluded.steps;
 elsif p_action='run' then
 for job in select * from public.task_quote_queue where company_id=p_company and processed_at is null order by accepted_on limit 20 for update skip locked loop
 if not exists(select from public.quotes where id=job.quote_id and company_id=p_company and status::text in ('accettato','accettata','accepted','firmata','firmato')) then continue;end if;
 for s in select value from jsonb_array_elements(job.steps) loop
 if not exists(select from public.profiles p join public.user_roles r on r.user_id=p.id where p.company_id=p_company and p.id=(s->>'owner')::uuid and r.role::text in ('company_admin','company_staff') and p.deleted_at is null and not coalesce(p.is_blocked,false)) then raise exception 'Responsabile non disponibile';end if;
 insert into public.tasks(company_id,title,assigned_to,created_by,priority,category,status,source_kind,source_id,due_date)
 values(p_company,s->>'title',(s->>'owner')::uuid,auth.uid(),'normale','altro','da_fare','quotes',job.quote_id,job.accepted_on+(s->>'days')::int);
 n:=n+1;
 end loop;
 update public.task_quote_queue set processed_at=clock_timestamp() where quote_id=job.quote_id;
 end loop;
 elsif p_action<>'read' then raise invalid_parameter_value;
 end if;
 return jsonb_build_object('steps',coalesce((select steps from public.task_quote_rules where company_id=p_company),'[]'::jsonb),'created',n,'pending',(select count(*) from public.task_quote_queue where company_id=p_company and processed_at is null));
end $$;
revoke all on function public.attivita_regole(uuid,text,jsonb) from public,anon;
grant execute on function public.attivita_regole(uuid,text,jsonb) to authenticated;
create function public.task_quote_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if coalesce(new.status::text,'') not in ('accettato','accettata','accepted','firmata','firmato') then
 delete from public.task_quote_queue where quote_id=new.id and company_id=new.company_id and processed_at is null;
 return new;
 end if;
 if new.status::text in ('accettato','accettata','accepted','firmata','firmato') and (tg_op='INSERT' or old.status::text is distinct from new.status::text) then
 insert into public.task_quote_queue(company_id,quote_id,steps,accepted_on) select new.company_id,new.id,steps,(now() at time zone 'Europe/Rome')::date from public.task_quote_rules where company_id=new.company_id and jsonb_array_length(steps)>0 on conflict do nothing;
 if found and auth.uid() is not null and public.e_amministratore_di(new.company_id) then
 begin perform public.attivita_regole(new.company_id,'run');exception when others then raise warning 'Generazione attività rinviata';end;
 end if;end if;return new;
end $$;
create trigger task_quote_event after insert or update of status on public.quotes for each row execute function public.task_quote_event();
revoke all on function public.task_close_clock(),public.record_task_version(),public.task_replies_guard(),public.task_quote_event() from public,anon,authenticated;
