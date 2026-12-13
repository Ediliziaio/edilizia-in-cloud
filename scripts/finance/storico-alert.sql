-- Eseguire via psql -X -qAt -v ON_ERROR_STOP=1 su clone autorizzato.
begin transaction isolation level repeatable read read only;
with eventi as (
  select f.company_id, 'marcatura' tipo, f.id posizione
    from public.fatture_ricevute f join public.fatture_ricevute_pagamento p using(company_id,id)
    where f.pagata_il is not null and p.rate_totali>p.rate_pagate
  union all
  select company_id,'coperta_aperta',rata_id from private.v_rate_coperte_ma_aperte
  union all
  select r.company_id,'saldo_automatico_scoperto',r.id
    from public.rate_fornitori r cross join lateral private.rate_costo_copertura(r.company_cost_id) k
    where r.stato_prima_prove is not null and r.stato='pagata' and k.rata_id=r.id and k.scoperto>0
  union all
  select b.company_id,'quota_orfana',b.id from public.bank_reconciliations b
    left join public.bank_transactions t on t.company_id=b.company_id and t.id=b.transaction_id
    where b.unmatched_at is null and t.id is null
  union all
  select s.company_id,'scrittura',s.id from public.contabilita_scritture s
    left join public.contabilita_righe r on r.company_id=s.company_id and r.scrittura_id=s.id
    group by s.company_id,s.id having count(r.scrittura_id)<2 or sum(r.dare)<>sum(r.avere)
  union all
  select r.company_id,'riga_orfana',r.scrittura_id from public.contabilita_righe r
    left join public.contabilita_scritture s on s.company_id=r.company_id and s.id=r.scrittura_id
    left join public.contabilita_conti c on c.company_id=r.company_id and c.id=r.conto_id
    where s.id is null or c.id is null
), aziende as (
  select company_id from public.company_costs union select company_id from public.fatture_ricevute
  union select company_id from public.contabilita_scritture union select company_id from eventi
)
select json_build_object('versione',1,'istante',transaction_timestamp(),
  'aziende',(select json_agg(company_id order by company_id) from aziende),
  'eventi',coalesce((select json_agg(distinct jsonb_build_array(company_id,tipo,posizione)) from eventi),'[]'));
rollback;
