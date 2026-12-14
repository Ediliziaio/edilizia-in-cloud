-- Identità stabili solo lato server. Nessun IBAN o saldo.
create table public.distyra_renewals (
  company_id uuid not null references public.companies(id) on delete cascade,
  connection_id uuid not null references public.bank_connections(id) on delete cascade,
  provider_id text not null,
  account_ids jsonb not null,
  requested_at timestamptz,
  expected_id text,
  bank_id text,
  bank_name text,
  primary key(company_id,connection_id,provider_id)
);
alter table public.distyra_renewals enable row level security;
revoke all on public.distyra_renewals from public, anon, authenticated;
grant select,insert,update,delete on public.distyra_renewals to service_role;

-- Cambia solo gli identificativi esterni, in un'unica transazione.
create function public.distyra_renew(p_company uuid,p_conn uuid,p_old text,p_new text,
  p_start timestamptz,p_accounts jsonb,p_expiry timestamptz)
returns int language plpgsql security invoker set search_path = '' as $$
declare
  previous_ids jsonb;
  n integer;
  changed integer;
begin
  perform 1 from public.bank_connections where company_id=p_company and id=p_conn
    and provider_slug='distyra' and provider_connection_id=p_old and status in ('linked','expired','error') for update;
  if not found or p_new=p_old then raise exception 'Connection changed'; end if;
  select account_ids into strict previous_ids from public.distyra_renewals
    where company_id=p_company and connection_id=p_conn and provider_id=p_old and requested_at=p_start for update;
  select count(*) into n from public.bank_accounts where company_id=p_company and connection_id=p_conn;
  if n=0 or n<>(select count(*) from jsonb_object_keys(previous_ids))
    or n<>(select count(distinct value) from jsonb_each_text(p_accounts))
    or n<>(select count(*) from jsonb_object_keys(p_accounts))
    or not (p_accounts ?& array(select jsonb_object_keys(previous_ids)))
    then raise exception 'Different accounts'; end if;
  update public.bank_accounts a set external_account_id=p_accounts->>x.key
    from jsonb_each_text(previous_ids) x
    where a.company_id=p_company and a.connection_id=p_conn and a.external_account_id=x.value;
  get diagnostics changed = row_count;
  if changed<>n then raise exception 'Incomplete update'; end if;
  update public.bank_connections set status='linked',provider_connection_id=p_new,expires_at=p_expiry,error_message=null,
    accounts_count=n where company_id=p_company and id=p_conn;
  update public.distyra_renewals set provider_id=p_new,account_ids=p_accounts,requested_at=null,expected_id=null
    where company_id=p_company and connection_id=p_conn and provider_id=p_old;
  return n;
end $$;
revoke all on function public.distyra_renew(uuid,uuid,text,text,timestamptz,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.distyra_renew(uuid,uuid,text,text,timestamptz,jsonb,timestamptz) to service_role;
