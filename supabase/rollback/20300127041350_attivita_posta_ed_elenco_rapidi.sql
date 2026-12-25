-- Ritorno di 20300127041350_attivita_posta_ed_elenco_rapidi: rimette le definizioni conservate dalla migrazione stessa.
set local lock_timeout='3s';
do $ritorno$
declare r record; v_tot integer:=0;
begin
  for r in select definizione from private.definizioni_sostituite where versione='20300127041350' order by oggetto loop
    execute r.definizione; v_tot:=v_tot+1;
  end loop;
  if v_tot<>2 then raise exception 'Attese 2 definizioni da rimettere, trovate %',v_tot; end if;
  delete from private.definizioni_sostituite where versione='20300127041350';
end $ritorno$;
drop function private.attivita_posta_dati(uuid,text,integer,boolean,uuid[],uuid[]);
