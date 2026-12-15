-- Le installazioni storiche ricevono rate_copertura_visibile solo dopo il 20290902092000.
set local lock_timeout = '1s';
set local statement_timeout = '12s';
do $migration$
declare
  fn regprocedure := to_regprocedure('private.rate_copertura_visibile(uuid)');
  prev text := $prev$  select b.*,t.booking_date,b.payment_source->>'tipo' tipo
  from public.bank_reconciliations b
  join public.bank_transactions t on t.id=b.transaction_id and t.company_id=b.company_id
  where b.unmatched_at is null and exists (
    select 1 from rate r where r.company_id=b.company_id
      and (r.id=b.rata_fornitore_id or (b.rata_fornitore_id is null and r.fattura_ricevuta_id=b.fattura_ricevuta_id))
  )
$prev$;
  nuovo text := $next$  -- Ogni riconciliazione appartiene a un solo ramo. Una fattura può
  -- avere più rate: deduplica il documento prima di leggere la banca.
  select b.*,t.booking_date,b.payment_source->>'tipo' tipo
  from (
    select b.* from rate r
    join public.bank_reconciliations b on b.company_id=r.company_id and b.rata_fornitore_id=r.id
    where b.unmatched_at is null
    union all
    select b.* from (select distinct company_id,fattura_ricevuta_id from rate
                     where fattura_ricevuta_id is not null) d
    join public.bank_reconciliations b on b.company_id=d.company_id and b.fattura_ricevuta_id=d.fattura_ricevuta_id
    where b.unmatched_at is null and b.rata_fornitore_id is null
  ) b
  join public.bank_transactions t on t.id=b.transaction_id and t.company_id=b.company_id
$next$;
  body text;
begin
  if fn is null then return; end if;
  select pg_get_functiondef(fn) into body;
  if position(prev in body)=0 and position(nuovo in body)=0 then
    raise exception 'Definizione copertura rate diversa dalla versione verificata';
  end if;
  create index if not exists eic_riconciliazioni_attive_rata
    on public.bank_reconciliations (rata_fornitore_id,company_id)
    where unmatched_at is null and rata_fornitore_id is not null;
  create index if not exists eic_riconciliazioni_attive_ricevuta
    on public.bank_reconciliations (fattura_ricevuta_id,company_id)
    where unmatched_at is null and rata_fornitore_id is null and fattura_ricevuta_id is not null;
  if position(prev in body)>0 then execute replace(body,prev,nuovo); end if;
end
$migration$;
