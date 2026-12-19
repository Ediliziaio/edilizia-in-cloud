-- Filtri privati, senza elenchi di indirizzi. I dati CRM restano sotto RLS.
create table public.email_saved_segments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  filters jsonb not null check (jsonb_typeof(filters) = 'object' and filters <> '{}'::jsonb and length(filters::text) <= 8192),
  unique (company_id, owner_id, name)
);
alter table public.email_saved_segments enable row level security;
revoke all on public.email_saved_segments from public, anon, authenticated;
grant select, insert, delete on public.email_saved_segments to authenticated;
create policy own_segments on public.email_saved_segments for all to authenticated
using (owner_id = (select auth.uid()) and company_id = (select public.get_user_company_id(auth.uid())))
with check (owner_id = (select auth.uid()) and company_id = (select public.get_user_company_id(auth.uid())));

-- Una sola occorrenza per opportunità nella campagna, anche con più clic.
create function public.email_click_outcomes(p_company uuid, p_campaign uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with deals as (
    select o.id, o.status, o.value from public.marketing_opportunities o
    where o.company_id = p_company and o.deleted_at is null and exists (
      select 1 from public.email_logs l
      where l.company_id = p_company and l.campaign_id = p_campaign
        and l.contact_id = o.contact_id and l.clicked_at is not null
        and o.created_at >= l.clicked_at and o.created_at < l.clicked_at + interval '720 hours'
    )
  )
  select jsonb_build_object('total', count(*), 'won', count(*) filter (where status = 'won'),
    'value', coalesce(sum(value) filter (where status = 'won'), 0)) from deals
$$;
revoke all on function public.email_click_outcomes(uuid,uuid) from public, anon;
grant execute on function public.email_click_outcomes(uuid,uuid) to authenticated;

create function public.email_contact_history(p_company uuid, p_campaign uuid, p_log uuid, p_offset int default 0)
returns table (log_id uuid, contact_id uuid, campaign_name text, kind text, occurred_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.contact_id, c.name::text, ev.kind, ev.occurred_at
  from public.email_logs anchor_log
  join public.email_logs l on l.contact_id = anchor_log.contact_id and l.company_id = anchor_log.company_id
  join public.email_campaigns c on c.id = l.campaign_id and c.company_id = l.company_id
  cross join lateral (values
    (case when l.status = 'failed' then 'failed' else 'record' end,l.event_timestamp),
    ('delivered', l.delivered_at), ('opened', l.opened_at), ('clicked', l.clicked_at),
    ('bounced', l.bounced_at), ('complaint', l.complaint_at), ('unsubscribed', l.unsubscribed_at)
  ) ev(kind,occurred_at)
  where anchor_log.id = p_log and anchor_log.company_id = p_company and anchor_log.campaign_id = p_campaign
    and ev.occurred_at is not null
  order by ev.occurred_at desc, l.id, ev.kind
  limit 21 offset greatest(p_offset,0)
$$;
revoke all on function public.email_contact_history(uuid,uuid,uuid,int) from public, anon;
grant execute on function public.email_contact_history(uuid,uuid,uuid,int) to authenticated;
