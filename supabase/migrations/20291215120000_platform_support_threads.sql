-- Le chat aziendali precedenti rimangono in support_messages.
create table public.platform_support_threads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  subject text not null check (length(btrim(subject)) between 1 and 150),
  owner_id uuid references auth.users(id) on delete set null,
  status text not null default 'open' check(status in ('open','pending','resolved')),
  priority text not null default 'normal' check(priority in ('normal','high','urgent')),
  version integer not null default 1,
  last_role text not null check(last_role in ('company','super_admin')),
  opened_by text not null check(opened_by in ('company','super_admin')),
  last_event text not null default 'create',
  first_response_at timestamptz,
  resolved_at timestamptz,
  rating smallint check(rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index platform_support_queue on public.platform_support_threads(company_id, updated_at desc);
create index platform_support_owner on public.platform_support_threads(owner_id);
create table public.platform_support_posts (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.platform_support_threads(id) on delete cascade,
  author_role text not null check(author_role in ('company','super_admin')),
  body text not null check (length(btrim(body)) between 1 and 8000),
  attachment text,
  created_at timestamptz not null default clock_timestamp()
);
create index platform_support_history on public.platform_support_posts(thread_id, created_at desc);

alter table public.platform_support_threads enable row level security;
alter table public.platform_support_posts enable row level security;
revoke all on public.platform_support_threads,public.platform_support_posts from public,anon,authenticated;
grant select on public.platform_support_threads,public.platform_support_posts to authenticated;

create policy platform_thread_read on public.platform_support_threads for select to authenticated using (
  not (select public.utente_bloccato()) and (
    ((select public.admin_ha_uno_di(array['can_manage_tickets'])) and public.admin_azienda_consentita(company_id))
    or (company_id = (select public.get_user_company_id(auth.uid())) and
      ((select public.has_role(auth.uid(),'company_admin'::public.app_role)) or (select public.has_permission(auth.uid(),'can_view_tickets'))))
  )
);
create policy platform_post_read on public.platform_support_posts for select to authenticated using (
  exists(select 1 from public.platform_support_threads t where t.id=thread_id)
);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('platform-support-files','platform-support-files',false,10485760,
  array['image/jpeg','image/png','image/webp','application/pdf','audio/webm','audio/mp4','audio/ogg','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

create policy platform_support_upload on storage.objects for insert to authenticated with check (
  bucket_id='platform-support-files' and split_part(name,'/',2)=(select auth.uid())::text
  and exists(select 1 from public.platform_support_threads t where t.id::text=split_part(name,'/',1)
    and ((public.admin_ha_uno_di(array['can_manage_tickets']) and public.admin_azienda_consentita(t.company_id)
      and (t.owner_id is null or t.owner_id=auth.uid()))
      or (public.has_role(auth.uid(),'company_admin'::public.app_role) and public.get_user_company_id(auth.uid())=t.company_id)))
);
create policy platform_support_download on storage.objects for select to authenticated using (
  bucket_id='platform-support-files' and exists(select 1 from public.platform_support_posts p
     where p.thread_id::text=split_part(name,'/',1) and p.attachment=name)
);

-- Solo questa funzione privata può scrivere. Ruolo e azienda non sono dedotti dal payload.
create schema if not exists support_internal;
revoke all on schema support_internal from public,anon;
grant usage on schema support_internal to authenticated;
create function support_internal.change_thread(p_company uuid,p_action text,p_thread uuid,p_version integer,
 p_subject text,p_body text,p_attachment text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  staff boolean := coalesce(public.admin_ha_uno_di(array['can_manage_tickets']) and public.admin_azienda_consentita(p_company),false);
  sender text := case when staff then 'super_admin' else 'company' end;
  item public.platform_support_threads;
begin
  if actor is null or coalesce(public.utente_bloccato(),true) or not (staff or coalesce(
    public.get_user_company_id(actor)=p_company and public.has_role(actor,'company_admin'::public.app_role),false))
    then raise exception 'forbidden' using errcode='42501'; end if;

  if p_action='create' then
    if p_attachment is not null then raise exception 'attachment_requires_thread'; end if;
    insert into public.platform_support_threads(company_id,subject,opened_by,last_role,status,owner_id)
      values(p_company,btrim(p_subject),sender,sender,case when staff then 'pending' else 'open' end,case when staff then actor end)
      returning * into item;
  else
    select * into item from public.platform_support_threads where id=p_thread and company_id=p_company for update;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
    if item.version is distinct from p_version then raise exception 'thread_changed'; end if;
    if staff and item.owner_id is not null and item.owner_id<>actor then raise exception 'already_assigned'; end if;
    if p_action='reply' then
      item.status:=case when staff then 'pending' else 'open' end;
      item.last_role:=sender;
      item.rating:=null;
      item.resolved_at:=null;
      if staff and item.opened_by='company' and item.first_response_at is null and exists (
        select 1 from public.platform_support_posts p where p.thread_id=item.id and p.author_role='company'
      ) then
        item.first_response_at:=clock_timestamp();
      end if;
      item.updated_at:=clock_timestamp();
      if staff then item.owner_id:=actor; end if;
    elsif staff and p_action='claim' then item.owner_id:=actor;
    elsif staff and p_action='release' then item.owner_id:=null;
    elsif staff and p_action='resolve' then item.status:='resolved'; item.resolved_at:=coalesce(item.resolved_at,clock_timestamp());
    elsif staff and p_action='priority' and p_body in ('normal','high','urgent') then item.priority:=p_body;
    elsif not staff and p_action='rate' and item.status='resolved' and item.rating is null and p_body ~ '^[1-5]$' then item.rating:=p_body::smallint;
    else raise exception 'forbidden' using errcode='42501'; end if;
    update public.platform_support_threads set status=item.status,owner_id=item.owner_id,
      last_event=p_action,first_response_at=item.first_response_at,resolved_at=item.resolved_at,
      last_role=item.last_role,version=version+1,priority=item.priority,updated_at=item.updated_at,rating=item.rating where id=item.id;
  end if;
  if p_action in ('create','reply') then
    if p_attachment is not null and (not starts_with(p_attachment,item.id::text||'/'||actor::text||'/')
      or not exists(select 1 from storage.objects where bucket_id='platform-support-files' and name=p_attachment))
      then raise exception 'invalid_attachment'; end if;
    insert into public.platform_support_posts(thread_id,author_role,body,attachment)
    values(item.id,sender,btrim(p_body),p_attachment);
  end if;
  return item.id;
end;
$$;
revoke all on function support_internal.change_thread(uuid,text,uuid,integer,text,text,text) from public,anon;
grant execute on function support_internal.change_thread(uuid,text,uuid,integer,text,text,text) to authenticated;
create function public.platform_support_change(p_company uuid,p_action text,p_thread uuid default null,
 p_version integer default null,p_subject text default null,p_body text default null,p_attachment text default null)
returns uuid language sql security invoker set search_path='' as $$
 select support_internal.change_thread(p_company,p_action,p_thread,p_version,p_subject,p_body,p_attachment);
$$;
revoke all on function public.platform_support_change(uuid,text,uuid,integer,text,text,text) from public,anon;
grant execute on function public.platform_support_change(uuid,text,uuid,integer,text,text,text) to authenticated;
alter publication supabase_realtime add table public.platform_support_threads;
