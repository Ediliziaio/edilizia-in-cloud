-- La marcatura originaria resta sulla fattura. La vista non deve dichiarare
-- saldato un piano con rate aperte. Non modifica alcun dato storico.
create or replace view public.fatture_ricevute_pagamento with (security_invoker = true) as
select f.id, f.company_id,
       case when r.aperte = 0 then coalesce(f.pagata_il,r.ultima) end as pagata_il,
       r.n::integer as rate_totali, (r.n-r.aperte)::integer as rate_pagate
from public.fatture_ricevute f
cross join lateral (
  select count(*) n, count(*) filter(where rf.stato is distinct from 'pagata') aperte,
         max(rf.pagata_il) ultima
    from public.rate_fornitori rf
   where rf.company_id=f.company_id and rf.fattura_ricevuta_id=f.id
     and rf.stato is distinct from 'stornata'
) r;
