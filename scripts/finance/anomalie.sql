-- Solo conteggi. Da eseguire con un ruolo di controllo autorizzato.
begin transaction isolation level repeatable read read only;
select 'marcature_con_rate_aperte' controllo, count(*) posizioni
from public.fatture_ricevute f join public.fatture_ricevute_pagamento p using(company_id,id)
where f.pagata_il is not null and p.rate_totali>p.rate_pagate
union all select 'rate_coperte_aperte',count(*) from private.v_rate_coperte_ma_aperte
union all select 'rate_automatiche_scoperte',count(*)
from public.rate_fornitori r cross join lateral private.rate_costo_copertura(r.company_cost_id) k
where r.stato_prima_prove is not null and r.stato='pagata' and k.rata_id=r.id and k.scoperto>0
union all select 'quote_senza_movimento',count(*) from public.bank_reconciliations b
left join public.bank_transactions t on t.company_id=b.company_id and t.id=b.transaction_id
where b.unmatched_at is null and t.id is null
union all select 'scritture_vuote_o_sbilanciate',count(*) from (
  select s.id from public.contabilita_scritture s left join public.contabilita_righe r
    on r.company_id=s.company_id and r.scrittura_id=s.id group by s.id
  having count(r.scrittura_id)<2 or sum(r.dare)<>sum(r.avere)
) q
union all select 'righe_senza_conto_o_testata',count(*) from public.contabilita_righe r
left join public.contabilita_scritture s on s.company_id=r.company_id and s.id=r.scrittura_id
left join public.contabilita_conti c on c.company_id=r.company_id and c.id=r.conto_id
where s.id is null or c.id is null;
rollback;
