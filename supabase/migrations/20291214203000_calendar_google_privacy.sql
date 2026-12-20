-- Le installazioni storiche hanno già questa colonna. Allinea anche il replay da zero.
alter table public.google_calendar_settings
  add column if not exists event_privacy text not null default 'full'
  check (event_privacy in ('full', 'busy_only'));

-- Conserva solo la provenienza. Lo scollegamento non deve rendere pubblici i vecchi import.
create schema if not exists private;
create table private.calendar_google_imports(
  company_id uuid not null,
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  owner_id uuid not null,
  hidden boolean not null default false,
  primary key(company_id,appointment_id,owner_id)
);
revoke all on private.calendar_google_imports from public, anon, authenticated;
alter table private.calendar_google_imports enable row level security;
create index calendar_import_owner on private.calendar_google_imports(company_id,owner_id);
create index calendar_import_hidden on private.calendar_google_imports(appointment_id) where hidden;

create function private.track_calendar_import() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.source='google' and new.appointment_id is not null and new.user_id is not null then
    insert into private.calendar_google_imports
    select new.company_id,new.appointment_id,new.user_id,exists(
      select from public.google_calendar_settings s where s.company_id=new.company_id
      and s.user_id=new.user_id and s.event_privacy='busy_only')
    from public.appointments a where a.id=new.appointment_id and a.company_id=new.company_id
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function private.track_calendar_import() from public,anon,authenticated;
create trigger track_calendar_import after insert or update of source,appointment_id on public.google_calendar_event_map
for each row execute function private.track_calendar_import();

insert into private.calendar_google_imports
select m.company_id,m.appointment_id,m.user_id,coalesce(s.event_privacy='busy_only',false)
from public.google_calendar_event_map m join public.appointments a on a.company_id=m.company_id and a.id=m.appointment_id
left join public.google_calendar_settings s on s.company_id=m.company_id and s.user_id=m.user_id
where m.source='google' and m.user_id is not null on conflict do nothing;

create function private.calendar_privacy_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and old.event_privacy is not distinct from new.event_privacy then return new; end if;
  if new.event_privacy='busy_only' then
    update public.google_calendar_busy_slots set summary=null where company_id=new.company_id and user_id=new.user_id and summary is not null;
  end if;
  if tg_op='UPDATE' or new.event_privacy='busy_only' then
    update private.calendar_google_imports set hidden=(new.event_privacy is not distinct from 'busy_only')
    where company_id=new.company_id and owner_id=new.user_id;
  end if;
  return new;
end $$;
revoke all on function private.calendar_privacy_changed() from public,anon,authenticated;
create trigger calendar_privacy_changed after insert or update of event_privacy on public.google_calendar_settings
for each row execute function private.calendar_privacy_changed();

create function private.google_calendar_hidden(aid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.calendar_google_imports where appointment_id=aid and hidden)
$$;
revoke all on function private.google_calendar_hidden(uuid) from public;
grant execute on function private.google_calendar_hidden(uuid) to anon,authenticated;
create policy calendar_private_import on public.appointments as restrictive for select to authenticated,anon
using (not private.google_calendar_hidden(id));

-- Il chiamante passa soltanto gli ID dell'elenco corrente. La prima lettura rispetta la RLS.
create function private.is_google_import(cid uuid, aid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.calendar_google_imports where company_id=cid and appointment_id=aid)
$$;
revoke all on function private.is_google_import(uuid,uuid) from public;
grant execute on function private.is_google_import(uuid,uuid) to authenticated;
create view public.calendar_google_origins with (security_invoker=true) as
select a.company_id,a.id as appointment_id from public.appointments a
where private.is_google_import(a.company_id,a.id);
revoke all on public.calendar_google_origins from public,anon;
grant select on public.calendar_google_origins to authenticated;
notify pgrst,'reload schema';
