-- Ritorno di 20300127041310_fornitori_pagati_e_saldi_per_insieme: rimette le definizioni conservate dalla migrazione stessa.
set local lock_timeout='3s';
do $ritorno$
declare r record; v_tot integer:=0;
begin
  for r in select definizione from private.definizioni_sostituite where versione='20300127041310' order by oggetto loop
    execute r.definizione; v_tot:=v_tot+1;
  end loop;
  if v_tot<>5 then raise exception 'Attese 5 definizioni da rimettere, trovate %',v_tot; end if;
  delete from private.definizioni_sostituite where versione='20300127041310';
end $ritorno$;
drop function private.rate_copertura_insieme(uuid,uuid[]);
