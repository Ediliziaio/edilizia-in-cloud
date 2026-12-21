-- Solo lettura, eseguire sul clone dedicato al lotto di prova senza allegati preesistenti.
begin read only;
do $$
declare c uuid:='d3000000-0000-4000-a000-000000000001'; n int; somma numeric;
begin
 if not exists(select from companies where id=c and name='Demo Azienda 2 · Locale') then raise exception 'Demo assente'; end if;
 select count(*),sum(totale_documento) into n,somma from fatture_ricevute where company_id=c and id in (select ricevuta from estere_allegati where company_id=c);
 if n<>19 or somma<>44423.37 then raise exception 'Trovate % ricevute e % EUR',n,somma;end if;
 if exists(select from estere_allegati where company_id=c group by ricevuta having count(*)<>2) then raise exception 'Allegati incompleti';end if;
 if exists(select from fatture_ricevute f left join documenti_fiscali d on d.fattura_ricevuta_id=f.id and d.deleted_at is null
 where f.company_id=c and f.id in(select ricevuta from estere_allegati where company_id=c)
 group by f.id having count(d.id)<>1 or bool_and(d.company_id=c and d.stato='bozza' and d.totale_da_pagare=0 and d.iva_totale=round(f.imponibile_totale*0.22,2)-case when jsonb_array_length(d.riepilogo_iva)=2 then 0.12 else 0 end
 and (select sum((x->>'imponibile')::numeric) from jsonb_array_elements(d.riepilogo_iva) x)=f.imponibile_totale
 and (select bool_and((x->>'imposta')::numeric=round((x->>'imponibile')::numeric*(x->>'aliquota')::numeric/100,2)) from jsonb_array_elements(d.riepilogo_iva) x) and d.totale_documento=f.imponibile_totale+d.iva_totale) is not true)
 then raise exception 'Bozze non coerenti';end if;
 if exists(select from scadenze s join documenti_fiscali d on d.id=s.invoice_id where d.fattura_ricevuta_id in(select ricevuta from estere_allegati where company_id=c)) then raise exception 'Nuove scadenze';end if;
 raise notice '19 ricevute, 38 allegati, 19 bozze, IVA e importi verificati, zero scadenze';
end $$;
select tipo,count(*),sum(iva_totale) from documenti_fiscali where fattura_ricevuta_id in(select ricevuta from estere_allegati) group by tipo;
rollback;
