-- Solo risultati effimeri. Nessun trigger o aggiornamento sulle tabelle gestionali.
create table private.precalcolo_cassa (
  azienda uuid not null, utente uuid not null, sessione text not null,
  giorno date not null, creato timestamptz not null default now(),
  versioni jsonb not null, risultato jsonb not null, fonti jsonb not null,
  primary key (azienda, utente, sessione)
);
alter table private.precalcolo_cassa enable row level security;
revoke all on private.precalcolo_cassa from public, anon, authenticated;
create index precalcolo_cassa_scadenza on private.precalcolo_cassa(creato);

-- Le impronte MVCC includono modifiche, eliminazioni e spostamenti di azienda.
-- Anche un cambio di ctid senza variazioni contabili causa solo un ricalcolo.
create function private.versioni_cassa(p_company uuid,p_user uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'accesso',concat_ws('|',p.xmin::text,c.xmin::text,
      (select string_agg(u.xmin::text || u.ctid::text,',' order by u.ctid) from public.user_permissions u where u.user_id=p_user),
      (select string_agg(u.xmin::text || u.ctid::text,',' order by u.ctid) from public.user_roles u where u.user_id=p_user)),
    'ordini', encode(sha256(convert_to(concat_ws('|',
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.orders r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.order_installments r join public.orders o on o.id=r.order_id where o.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.ordini_variazione r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.unita_immobiliari r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.unita_movimenti r where r.company_id=p_company), '')), 'UTF8')), 'hex'),
    'articoli', encode(sha256(convert_to(concat_ws('|',
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.order_items r join public.orders o on o.id=r.order_id where o.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.suppliers r where r.company_id=p_company), '')), 'UTF8')), 'hex'),
    'acquisti', encode(sha256(convert_to(concat_ws('|',
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.purchase_orders r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.purchase_order_items r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.company_costs r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.rate_fornitori r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.fatture_ricevute r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.bank_reconciliations r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.contabilita_scritture r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from private.compensazioni_anticipi_fornitori r where r.company_id=p_company), '')), 'UTF8')), 'hex'),
    'fatture', encode(sha256(convert_to(concat_ws('|',
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.documenti_fiscali r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.fattura_allegati r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.fattura_ordine r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.invoices r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.movimenti_cassa_native r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from private.fattura_commessa_quote r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.scadenze r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.ritenute_garanzia r where r.company_id=p_company), '')), 'UTF8')), 'hex'),
    'pagamenti', encode(sha256(convert_to(concat_ws('|',
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.prima_nota_entries r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.effetti_pagamento r where r.company_id=p_company), '')), 'UTF8')), 'hex'),
    'banca', encode(sha256(convert_to(concat_ws('|',
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.bank_accounts r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.bank_transactions r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.cg_loans r where r.company_id=p_company), '')), 'UTF8')), 'hex'),
    'personale', encode(sha256(convert_to(concat_ws('|',
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.employees r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.hr_cedolini r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.f24_entries r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.fiscal_reports r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.fiscalita_impostazioni_iva r where r.company_id=p_company), '')), 'UTF8')), 'hex'),
    'extra', encode(sha256(convert_to(concat_ws('|',
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.order_external_teams r join public.orders o on o.id=r.order_id where o.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.order_salespeople r join public.orders o on o.id=r.order_id where o.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.external_teams r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.subappaltatori r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.salespeople r where r.company_id=p_company), ''),
      coalesce((select string_agg(r.xmin::text || ':' || r.ctid::text, ',' order by r.ctid) from public.blocca_prezzo r where r.company_id=p_company), '')), 'UTF8')), 'hex')
  )
  from public.profiles p join public.companies c on c.id=p_company
  where p.id=p_user and exists (select 1 from public.user_roles u where u.user_id=p_user
    and ((p.company_id=p_company and u.role='company_admin') or u.role='super_admin'))
$$;
revoke all on function private.versioni_cassa(uuid,uuid) from public,anon,authenticated;

create function public.precalcolo_cassa_edge(p_company uuid,p_user uuid,p_session text,p_day date,
  p_expected jsonb default null,p_result jsonb default null,p_sources jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v jsonb;
  r private.precalcolo_cassa%rowtype;
begin
  if auth.role() is distinct from 'service_role' or p_day <> (now() at time zone 'Europe/Rome')::date
     or length(p_session) <> 64 then return null; end if;
  v := private.versioni_cassa(p_company,p_user);
  if v is null then return null; end if;
  if p_expected is not null then
    if v <> p_expected then return null; end if;
    if octet_length(p_sources::text)+octet_length(p_result::text) < 8000000 then
      insert into private.precalcolo_cassa(azienda,utente,sessione,giorno,versioni,risultato,fonti)
        values(p_company,p_user,p_session,p_day,v,p_result,p_sources)
      on conflict (azienda,utente,sessione) do update set giorno=p_day,creato=now(),
        versioni=v,risultato=p_result,fonti=p_sources;
    end if;
    return 'true'::jsonb;
  end if;
  select * into r from private.precalcolo_cassa where azienda=p_company and utente=p_user
    and sessione=p_session and giorno=p_day and creato>now()-interval '5 minutes';
  if found and r.versioni=v then return jsonb_build_object('result',r.risultato); end if;
  if r.versioni->>'accesso'=v->>'accesso' then
    return jsonb_build_object('versions',v,'previous',r.versioni,'sources',r.fonti);
  end if;
  return jsonb_build_object('versions',v);
end $$;
revoke all on function public.precalcolo_cassa_edge(uuid,uuid,text,date,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.precalcolo_cassa_edge(uuid,uuid,text,date,jsonb,jsonb,jsonb) to service_role;
select cron.schedule('precalcolo-cassa-scadenza','*/5 * * * *',
  $job$delete from private.precalcolo_cassa where creato < now()-interval '5 minutes'$job$);
