-- Lotto dei 70 PDF di servizi, solo sulla copia temporanea.
begin read only;
do $$
declare c uuid:='d3000000-0000-4000-a000-000000000001'; ok boolean;
begin
 if not exists(select from companies where id=c and name='Demo Azienda 2 · Locale') then raise exception 'Demo assente'; end if;
 select count(*)=70 and count(distinct a.impronta)=70 and count(distinct f.id)=70
   and count(distinct d.id)=70 and sum(f.totale_documento)=7557.16
   and count(*) filter(where d.tipo='integrazione_servizi_estero' and d.stato='bozza'
      and d.totale_da_pagare=0 and not exists(select from scadenze where invoice_id=d.id))=70
 into ok
 from estere_allegati a join fatture_ricevute f on f.id=a.ricevuta
 left join documenti_fiscali d on d.fattura_ricevuta_id=f.id and d.company_id=c and d.deleted_at is null
 where f.company_id=c and a.formato='pdf' and f.cedente_paese='IE'
 and f.cedente_indirizzo<>'' and f.cedente_comune<>'' and f.cedente_cap<>'' and f.cedente_piva<>''
 and d.iva_totale=round(f.imponibile_totale*0.22,2) and encode(sha256(a.contenuto),'hex')=a.impronta;
 if ok is not true then raise exception 'Controllare PDF, bozze, totali e scadenze'; end if;
end $$;
rollback;
