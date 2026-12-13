-- I progetti interni non sono ordini e non generano documenti di commessa.
create table public.task_projects (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 name text not null check(name=btrim(name) and char_length(name) between 1 and 90),
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 unique(company_id,id)
);
create unique index task_projects_name_idx on public.task_projects(company_id,lower(name));
alter table public.tasks add column internal_project_id uuid,
 add constraint task_project_company foreign key(company_id,internal_project_id) references public.task_projects(company_id,id),
 add constraint task_one_project check(internal_project_id is null or (company_id is not null and order_id is null));
create index task_project_tasks_idx on public.tasks(company_id,internal_project_id) where internal_project_id is not null;

alter table public.task_projects enable row level security;
revoke all on public.task_projects from public,anon,authenticated;
grant select,insert(company_id,name) on public.task_projects to authenticated;
create policy project_read on public.task_projects for select to authenticated using(
 company_id=public.get_effective_company_id() and public.utente_bloccato() is false
 and public.utente_e_cliente_esterno() is false and (
 public.e_amministratore_di(company_id) is true or exists(
 select 1 from public.tasks t where t.company_id=task_projects.company_id and t.internal_project_id=task_projects.id
 )));
create policy project_insert on public.task_projects for insert to authenticated with check(
 company_id=public.get_effective_company_id() and public.utente_bloccato() is false
 and public.utente_e_cliente_esterno() is false and public.e_amministratore_di(company_id) is true
 and created_by=auth.uid());

create function public.task_project_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' and new.internal_project_id is null then return new; end if;
 if tg_op='UPDATE' and new.internal_project_id is not distinct from old.internal_project_id then return new; end if;
 if new.company_id is distinct from public.get_effective_company_id() or public.e_amministratore_di(new.company_id) is not true
 or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false or auth.uid() is null then
 raise exception 'Progetto non modificabile' using errcode='42501'; end if;
 return new;
end $$;
create trigger task_project_guard before insert or update of internal_project_id on public.tasks
 for each row execute function public.task_project_guard();

-- Anche gli id delle schede sono filtrati dalle policy sulle attività.
create function public.attivita_progetti(p_company uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(p) order by p.name),'[]'::jsonb) from (
 select a.id,a.name,coalesce(array_agg(t.id) filter(where t.id is not null),'{}'::uuid[]) as tasks
 from public.task_projects a left join public.tasks t on t.company_id=a.company_id and t.internal_project_id=a.id
 where a.company_id=p_company group by a.id
 ) p
$$;
create function public.attivita_nuovo_progetto(p_company uuid,p_name text) returns uuid language sql security invoker set search_path='' as $$
 insert into public.task_projects(company_id,name) values(p_company,btrim(p_name)) returning id
$$;
revoke all on function public.attivita_progetti(uuid),public.attivita_nuovo_progetto(uuid,text) from public,anon;
grant execute on function public.attivita_progetti(uuid),public.attivita_nuovo_progetto(uuid,text) to authenticated;
