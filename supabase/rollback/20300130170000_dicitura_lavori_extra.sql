-- Ritorno di 20300130170000_dicitura_lavori_extra: rimette le definizioni conservate dalla migrazione stessa.
-- Prima di lanciarlo controllare che nessuna di quelle funzioni sia cambiata dopo: tornerebbe indietro anche quella modifica.
set local lock_timeout='3s';
do $ritorno$
declare r record; v_tot integer:=0;
begin
  for r in select definizione from private.definizioni_sostituite where versione='20300130170000' order by oggetto loop
    execute r.definizione; v_tot:=v_tot+1;
  end loop;
  if v_tot=0 then raise exception 'Nessuna definizione conservata da rimettere'; end if;
  delete from private.definizioni_sostituite where versione='20300130170000';
end $ritorno$;
