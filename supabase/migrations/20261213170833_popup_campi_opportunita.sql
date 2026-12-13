set local lock_timeout='3s';
alter table public.marketing_custom_fields add column if not exists anagrafica jsonb not null default '{}'
  check (jsonb_typeof(anagrafica)='object' and coalesce(anagrafica->>'ambito','entrambi') in ('entrambi','cliente','committente'));
create unique index if not exists marketing_opportunity_field_values_opp_field_uidx
  on public.marketing_opportunity_field_values(opportunity_id,field_id);
