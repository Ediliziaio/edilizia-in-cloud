-- Service-only. The edge resolves actor/company and checks channel permissions.
create table public.company_openwa_team (
 company_id uuid not null references public.companies on delete cascade,
 session_id uuid not null references public.company_openwa_sessions on delete cascade,
 chat_id text not null,
 assignee uuid references public.profiles on delete set null,
 paused boolean not null default false,
 primary key(company_id,session_id,chat_id)
);
create table public.company_openwa_marks (
 company_id uuid not null references public.companies on delete cascade,
 session_id uuid not null references public.company_openwa_sessions on delete cascade,
 chat_id text not null,
 actor_id uuid not null references public.profiles on delete cascade,
 pinned boolean not null default false,
 archived uuid,
 primary key(company_id,session_id,chat_id,actor_id)
);
alter table public.company_openwa_team enable row level security;
alter table public.company_openwa_marks enable row level security;
revoke all on public.company_openwa_team,public.company_openwa_marks from public,anon,authenticated;
grant select,insert,update on public.company_openwa_team,public.company_openwa_marks to service_role;

-- Enqueue and set the earliest dispatch instant in one transaction, before workers can claim it.
create function public.company_openwa_schedule(
 p_company uuid,p_session uuid,p_contact uuid,p_actor uuid,p_source text,p_fingerprint text,
 p_purpose text,p_body text,p_start time,p_end time,p_timezone text,p_at timestamptz,p_chat text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare job jsonb;
begin
 if p_at is null or not isfinite(p_at) or p_at<=now() or p_at>now()+interval '365 days'
   or p_chat is null or p_chat !~ '^[0-9]+@c[.]us$' then raise exception 'invalid_schedule'; end if;
 if not exists(select from public.company_openwa_messages m where m.company_id=p_company and m.session_id=p_session
    and m.chat_id=p_chat and m.contact_id=p_contact and private.commercial_actor_row_allowed(p_actor,p_company,to_jsonb(m),'view'))
 then raise insufficient_privilege; end if;
 job:=public.company_openwa_enqueue_job(p_company,p_session,p_contact,p_actor,p_source,p_fingerprint,
      p_purpose,p_body,p_start,p_end,p_timezone,null,null,null,null);
 if (job->>'duplicate')::boolean is false then
   update public.company_openwa_jobs set available_at=p_at where company_id=p_company and id=(job->>'id')::uuid
     and recipient_phone=split_part(p_chat,'@',1);
   if not found then raise exception 'recipient_changed'; end if;
 end if;
 return job;
end $$;
revoke all on function public.company_openwa_schedule(uuid,uuid,uuid,uuid,text,text,text,text,time,time,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.company_openwa_schedule(uuid,uuid,uuid,uuid,text,text,text,text,time,time,text,timestamptz,text) to service_role;
