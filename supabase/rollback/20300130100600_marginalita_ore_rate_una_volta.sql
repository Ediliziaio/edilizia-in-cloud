-- Ritorno di 20300130100600_marginalita_ore_rate_una_volta: rimette le definizioni conservate dalla migrazione stessa.
-- Restano rate_incassate_azienda, ore_commesse e le funzioni che usano: le chiama il sito già pubblicato.
set local lock_timeout='3s';
do $ritorno$
declare r record; v_tot integer:=0;
begin
  for r in select definizione from private.definizioni_sostituite where versione='20300130100600' order by oggetto loop
    execute r.definizione; v_tot:=v_tot+1;
  end loop;
  if v_tot<>2 then raise exception 'Attese 2 definizioni da rimettere, trovate %',v_tot; end if;
  delete from private.definizioni_sostituite where versione='20300130100600';
end $ritorno$;
drop function private.aziende_commessa_documento_certo();
