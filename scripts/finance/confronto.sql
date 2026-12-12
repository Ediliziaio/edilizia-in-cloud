-- Simulazione per ruolo DBA autorizzato nel clone. Soli identificativi locali.
-- Nessuna modifica o disposizione. Evitare di esportare l'elenco nel repository.
begin transaction isolation level repeatable read read only;
with costi as (
  select distinct company_id,company_cost_id from public.rate_fornitori
  where company_cost_id is not null and stato<>'stornata'
), prove as (
  select c.company_id,c.company_cost_id,k.* from costi c
  cross join lateral private.rate_costo_copertura(c.company_cost_id) k
)
select r.company_id,r.company_cost_id,r.fattura_ricevuta_id,r.id rata_id,
  r.numero,r.scadenza,r.stato,r.importo,r.pagata_il,f.pagata_il marcatura_documento,
  p.coperto,p.scoperto,p.data_prova,
  case when r.stato='pagata' then 0 else r.importo end nominale_aperto,
  p.scoperto-case when r.stato='pagata' then 0 else r.importo end delta_nominale,
  case when r.importo is null or p.scoperto is null then 'verifica importo e collegamento'
       when r.stato='pagata' and p.scoperto>0 then 'verifica quietanza, compensazioni e marcatura'
       when r.stato<>'pagata' and f.pagata_il is not null then 'confronta estratto e saldo documento'
       when r.stato<>'pagata' and p.scoperto=0 then 'verifica chiusura e stato operativo'
       else 'pagamento parziale' end proposta
from public.rate_fornitori r left join prove p on p.company_id=r.company_id and p.rata_id=r.id
left join public.fatture_ricevute f on f.id=r.fattura_ricevuta_id and f.company_id=r.company_id
where r.stato<>'stornata' and (p.scoperto is null or (r.stato='pagata' and p.scoperto>0)
  or (r.stato<>'pagata' and (p.coperto>0 or f.pagata_il is not null)))
order by r.company_id,r.company_cost_id,r.numero,r.id;
rollback;
