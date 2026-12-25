-- Ritorno di 20300130100100_whatsapp_messaggi_di_un_contatto: rimette le definizioni conservate dalla migrazione stessa.
-- Restano whatsapp_messaggi_contatto e le due funzioni interne: le usa la scheda contatto già pubblicata, e da sole non cambiano nulla.
set local lock_timeout='3s';
do $ritorno$
declare r record; v_tot integer:=0;
begin
  for r in select definizione from private.definizioni_sostituite where versione='20300130100100' order by oggetto loop
    execute r.definizione; v_tot:=v_tot+1;
  end loop;
  if v_tot<>1 then raise exception 'Attese 1 definizioni da rimettere, trovate %',v_tot; end if;
  delete from private.definizioni_sostituite where versione='20300130100100';
end $ritorno$;
