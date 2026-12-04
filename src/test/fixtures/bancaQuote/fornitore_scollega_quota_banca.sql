CREATE OR REPLACE FUNCTION private.fornitore_scollega_quota_banca(p_quota bank_reconciliations)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  r public.rate_fornitori%rowtype;
  chiusura public.bank_reconciliations%rowtype;
  segnata public.bank_reconciliations%rowtype;
  riapri_fattura boolean;
begin
  -- Chi paga dalla fattura prende prima la fattura e poi le rate.
  perform f.id from public.fatture_ricevute f
  where f.id=p_quota.fattura_ricevuta_id and f.company_id=p_quota.company_id for update;
  select * into r from public.rate_fornitori
  where id=p_quota.rata_fornitore_id and company_id=p_quota.company_id for update;

  select x.* into chiusura from public.bank_reconciliations x
  where x.company_id=p_quota.company_id and x.unmatched_at is null
    and x.payment_source->>'tipo'='quota_fornitore' and x.payment_source->>'chiude'='true'
    and ((r.id is not null and x.rata_fornitore_id=r.id)
      or (r.id is null and x.rata_fornitore_id is null and x.fattura_ricevuta_id=p_quota.fattura_ricevuta_id))
  order by x.matched_at desc,x.id limit 1;

  select x.* into segnata from public.bank_reconciliations x
  join public.fatture_ricevute f on f.id=x.fattura_ricevuta_id and f.company_id=x.company_id
    and f.pagamento_segnato_at=x.matched_at and f.pagata_il=(x.payment_source->>'data')::date
  where x.company_id=p_quota.company_id and x.fattura_ricevuta_id=p_quota.fattura_ricevuta_id
    and x.unmatched_at is null and x.payment_source->>'tipo'='quota_fornitore' and x.payment_source->>'fattura_segnata'='true'
  order by x.matched_at desc,x.id limit 1;

  update public.bank_reconciliations set unmatched_at=now(),unmatch_reason='Riga scollegata'
  where id=p_quota.id and company_id=p_quota.company_id and unmatched_at is null;

  riapri_fattura:=r.id is null and chiusura.id is not null;
  if r.id is not null and chiusura.id is not null and r.stato='pagata'
    and r.pagata_il=(chiusura.payment_source->>'data')::date
    and r.stato_cambiato_il is not distinct from (chiusura.payment_source->>'stato_rata_il')::timestamptz
    and private.fornitore_residuo_rata(r)>0 then
    update public.rate_fornitori set stato=coalesce(chiusura.payment_source->>'stato_prima','da_pagare'),pagata_il=null
    where id=r.id and company_id=p_quota.company_id;
    riapri_fattura:=true;
  end if;
  if riapri_fattura and segnata.id is not null then
    update public.fatture_ricevute set pagata_il=null,pagamento_segnato_da=null,pagamento_segnato_at=null
    where id=segnata.fattura_ricevuta_id and company_id=segnata.company_id
      and pagamento_segnato_at=segnata.matched_at;
    if segnata.payment_source->>'costo_segnato'='true' then
      update public.company_costs set is_paid=false,paid_date=null,updated_at=now()
      where id=(select company_cost_id from public.fatture_ricevute where id=segnata.fattura_ricevuta_id)
        and company_id=segnata.company_id and paid_date=(segnata.payment_source->>'data')::date;
    end if;
  end if;
  return jsonb_build_object('tipo','quota_fornitore');
end
$function$
