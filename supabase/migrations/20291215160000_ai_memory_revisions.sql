-- Only changes in knowledge, not counters. Deletion also erases previous versions.
create table if not exists public.ai_memory_revisions (
  revision bigint generated always as identity primary key,
  memory_id uuid not null references public.ai_persona_memory(id) on delete cascade,
  company_id uuid not null,
  user_id uuid,
  persona_key text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  event text not null check (event in ('baseline','created','changed')),
  content text not null,
  source text,
  enabled boolean,
  confidence numeric,
  memory_type text,
  expires_at timestamptz,
  shared_with_assistants boolean
);
create index if not exists ai_memory_revisions_company_idx on public.ai_memory_revisions(company_id,revision desc);
create index if not exists ai_memory_revisions_memory_idx on public.ai_memory_revisions(memory_id);
alter table public.ai_memory_revisions enable row level security;
revoke all on public.ai_memory_revisions from public, anon, authenticated;
grant select on public.ai_memory_revisions to authenticated;
drop policy if exists read_visible_revisions on public.ai_memory_revisions;
create policy read_visible_revisions on public.ai_memory_revisions for select to authenticated using (
  (user_id is null or user_id = (select auth.uid())) and
  exists (select 1 from public.ai_persona_memory m
    where m.id = ai_memory_revisions.memory_id and m.company_id = ai_memory_revisions.company_id
      and m.user_id is not distinct from ai_memory_revisions.user_id)
);

create or replace function public.track_ai_memory_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if row(new.content,new.persona_key,new.memory_type,new.confidence,new.enabled,new.expires_at,new.source,new.shared_with_assistants,new.company_id,new.user_id)
      is not distinct from row(old.content,old.persona_key,old.memory_type,old.confidence,old.enabled,old.expires_at,old.source,old.shared_with_assistants,old.company_id,old.user_id)
    then return new; end if;
  end if;
  insert into public.ai_memory_revisions(memory_id, company_id, user_id, persona_key, event, content, source, enabled, confidence, memory_type, expires_at, shared_with_assistants)
  values(new.id,new.company_id,new.user_id,new.persona_key,case when tg_op='INSERT' then 'created' else 'changed' end,
    new.content,new.source,new.enabled,new.confidence,new.memory_type,new.expires_at,new.shared_with_assistants);
  return new;
end;
$$;
revoke execute on function public.track_ai_memory_revision() from public, anon, authenticated;
drop trigger if exists track_ai_memory_revision on public.ai_persona_memory;
create trigger track_ai_memory_revision after insert or update on public.ai_persona_memory
for each row execute function public.track_ai_memory_revision();
insert into public.ai_memory_revisions(memory_id, company_id, user_id, persona_key, event, content, source, enabled, confidence, memory_type, expires_at, shared_with_assistants)
select m.id,m.company_id,m.user_id,m.persona_key,'baseline',m.content,m.source,m.enabled,m.confidence,m.memory_type,m.expires_at,m.shared_with_assistants
from public.ai_persona_memory m where not exists (select from public.ai_memory_revisions r where r.memory_id=m.id);
