-- Eseguire ogni blocco separatamente con timeout 3s e ruolo autorizzato.
-- Sostituire :company con il tenant richiesto. Solo aggregati, nessun nominativo.
begin read only;
set local statement_timeout='3s';
with p as (
 select invoice_id,sum(amount) pagamenti,max(payment_date) ultimo
 from public.invoice_payments where company_id=:'company'::uuid group by invoice_id
), x as (
 select i.total,i.paid_amount,i.status,i.issue_date,i.payment_date,p.pagamenti,p.ultimo
 from public.invoices i left join p on p.invoice_id=i.id
 where i.company_id=:'company'::uuid and i.deleted_at is null and i.document_type='invoice'
)
select count(*) fatture,
 count(*)filter(where status='paid' and coalesce(paid_amount,0)<coalesce(total,0)-0.005) stato_pagata_con_residuo_lordo,
 count(*)filter(where coalesce(paid_amount,0)>coalesce(total,0)+0.005) incassato_superiore_lordo,
 count(*)filter(where pagamenti is not null and abs(pagamenti-coalesce(paid_amount,0))>0.005) aggregato_diverso_da_pagamenti,
 count(*)filter(where ultimo<issue_date) incasso_antecedente_emissione_da_verificare,
 count(*)filter(where ultimo>current_date) incasso_futuro,
 count(*)filter(where ultimo is not null and payment_date is distinct from ultimo) data_ultima_diversa
from x;
rollback;
-- "Da verificare" non significa errore: esistono anticipi e storici esterni.

begin read only;
set local statement_timeout='3s';
select origine,stato,count(*) documenti,
 count(*)filter(where importo_pagato<0) pagato_negativo,
 count(*)filter(where stato='pagata' and totale_da_pagare-importo_pagato>0.005) pagata_con_residuo,
 count(*)filter(where elenco_scaduta and (data_scadenza>=(now()at time zone'Europe/Rome')::date or totale_da_pagare-importo_pagato<=0.005)) scaduta_incoerente
from public.documenti_fiscali_elenco_con_importate
where company_id=:'company'::uuid and deleted_at is null
group by origine,stato;
rollback;

begin read only;
set local statement_timeout='3s';
-- Esatta proiezione autorizzata già usata dalla lista e dal dettaglio ricevute.
select count(*) fatture,
 count(*)filter(where segnata_non_registrata>0.005) da_verificare_senza_registrazione,
 count(*)filter(where residuo>0.005 and (pagata_il is not null or data_saldo is not null)) date_saldo_con_residuo,
 count(*)filter(where pagato<0) pagato_negativo,
 count(*)filter(where dovuto is null or residuo is null or pagato is null) importi_non_determinabili,
 sum(coalesce(dovuto,0)) dovuto,sum(coalesce(pagato,0)) pagato,sum(coalesce(residuo,0)) residuo
from public.fatture_ricevute_saldi(:'company'::uuid,2026);
rollback;

begin read only;
set local statement_timeout='3s';
-- Indizio, non prova di doppione: possono esistere acconti identici legittimi.
select count(*) gruppi_simili,coalesce(sum(n-1),0) registrazioni_aggiuntive
from(select invoice_id,amount,payment_date,payment_method,count(*)n
 from public.invoice_payments where company_id=:'company'::uuid
 group by invoice_id,amount,payment_date,payment_method having count(*)>1)s;
rollback;

begin read only;
set local statement_timeout='3s';
-- Solo ruolo tecnico già autorizzato al primitivo privato; nessun nuovo GRANT.
-- La presenza dell'anomalia non autorizza backfill o riaperture automatiche.
with privato as materialized (
 select id,pagato,residuo from private.fatture_ricevute_calcola_saldi(:'company'::uuid,2026,null)
), pubblico as materialized (
 select id,pagato,residuo,segnata_non_registrata from public.fatture_ricevute_saldi(:'company'::uuid,2026)
)
select count(*) confrontate,
 count(*)filter(where p.pagato is distinct from s.pagato or p.residuo is distinct from s.residuo) saldi_differenti,
 count(*)filter(where s.segnata_non_registrata>0.005 and p.residuo<=0.005 and s.residuo>0.005) chiuse_solo_nel_privato,
 coalesce(sum(s.residuo-p.residuo),0) differenza_residuo
from privato p join pubblico s using(id);
rollback;
