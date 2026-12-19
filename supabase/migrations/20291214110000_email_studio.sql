create table public.email_studio_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  campaign_id uuid references public.email_campaigns(id) on delete cascade,
  kind text not null check (kind in ('section','blocks','html')),
  name text not null check(length(btrim(name)) between 1 and 150),
  content jsonb not null check(octet_length(content::text) <= 2000000),
  created_at timestamptz not null default now(),
  check ((kind = 'section') = (campaign_id is null))
);
create index email_studio_index on public.email_studio_items(company_id,owner_id,kind,created_at desc);
alter table public.email_studio_items enable row level security;
revoke all on public.email_studio_items from public, anon, authenticated;
grant select,insert,delete on public.email_studio_items to authenticated;
create policy personal_studio on public.email_studio_items for all to authenticated
using (owner_id = (select auth.uid()) and company_id = (select public.get_user_company_id(auth.uid()))
  and (campaign_id is null or exists(select from public.email_campaigns c where c.id=email_studio_items.campaign_id and c.company_id=email_studio_items.company_id)));

-- Una versione precedente per sessione di modifiche ravvicinate, massimo 20 automatiche per editor.
alter table public.email_studio_items add column automatic boolean not null default false;
create function public.capture_email_draft() returns trigger language plpgsql security invoker set search_path='' as $$
declare
  editor text := case when jsonb_typeof(old.json_content::jsonb)='array' then 'blocks' else 'html' end;
  snapshot jsonb := case when editor='blocks' then old.json_content::jsonb else to_jsonb(old.html_content) end;
begin
  if auth.uid() is null or old.company_id is distinct from public.get_user_company_id(auth.uid())
     or snapshot is null or snapshot in ('[]'::jsonb,'""'::jsonb) or octet_length(snapshot::text)>2000000 then return new; end if;
  if not exists (select from public.email_studio_items where owner_id=auth.uid() and campaign_id=old.id and kind=editor and automatic and created_at > now()-interval '5 minutes') then
    insert into public.email_studio_items (company_id,campaign_id,kind,name,content,automatic)
      values(old.company_id,old.id,editor,left(coalesce(nullif(btrim(old.name),''),'Email'),150),snapshot,true);
    delete from public.email_studio_items where id in (
      select id from public.email_studio_items where owner_id=auth.uid() and campaign_id=old.id and kind=editor and automatic
      order by created_at desc,id offset 20);
  end if;
  return new;
end $$;
create trigger email_draft_versions after update of html_content,json_content on public.email_campaigns
  for each row when (old.status='draft' and (old.html_content is distinct from new.html_content or old.json_content::jsonb is distinct from new.json_content::jsonb))
  execute function public.capture_email_draft();

create function public.email_month_results(p_company uuid,p_start timestamptz,p_end timestamptz)
returns table(id uuid,name text,subject text,status text,run_at timestamptz,sent bigint,opened bigint,clicked bigint)
language sql stable security invoker set search_path='' as $$
  select c.id,c.name::text,c.subject::text,c.status::text,
    case when c.status='scheduled' then c.scheduled_at else c.sent_at end,
    coalesce(c.sent_count,0)::bigint, count(distinct l.contact_id) filter(where l.opened_at is not null),
    count(distinct l.contact_id) filter(where l.clicked_at is not null)
  from public.email_campaigns c left join public.email_logs l on l.campaign_id=c.id and l.company_id=c.company_id
  where c.company_id=p_company and c.status in ('scheduled','sent','completed','sending','failed')
    and (case when c.status='scheduled' then c.scheduled_at else c.sent_at end) >= p_start
    and (case when c.status='scheduled' then c.scheduled_at else c.sent_at end) < p_end
  group by c.id order by 5,c.id
$$;
create function public.email_click_paths(p_company uuid,p_campaign uuid)
returns table(destination text,clicks bigint,contacts bigint)
language sql stable security invoker set search_path='' as $$
  select left(split_part(split_part(payload->>'link_url','?',1),'#',1),300),
    count(*), count(distinct entity_id)
  from public.automation_trigger_events
  where company_id=p_company and trigger_event='email_clicked' and payload->>'campaign_id'=p_campaign::text
    and payload->>'link_url' ~* '^https?://' and exists(select from public.email_campaigns where id=p_campaign and company_id=p_company)
  group by 1 order by 2 desc,1 limit 50
$$;
create function public.flow_step_results(p_company uuid,p_flow uuid)
returns table(node_id uuid,ok bigint,errors bigint,skipped bigint)
language sql stable security invoker set search_path='' as $$
  select l.node_id,count(*) filter(where status='success'),count(*) filter(where status='error'),count(*) filter(where status='skipped')
  from public.automation_execution_log l where l.company_id=p_company and l.flow_id=p_flow
    and l.created_at>=now()-interval '30 days' and l.node_id is not null group by l.node_id
$$;
revoke all on function public.email_month_results(uuid,timestamptz,timestamptz), public.email_click_paths(uuid,uuid),public.flow_step_results(uuid,uuid) from public,anon;
grant execute on function public.email_month_results(uuid,timestamptz,timestamptz), public.email_click_paths(uuid,uuid),public.flow_step_results(uuid,uuid) to authenticated;
