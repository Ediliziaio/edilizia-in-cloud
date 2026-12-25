-- Ritorno di 20300127041330_uscite_commessa_con_indice: rimette le definizioni conservate dalla migrazione stessa.
set local lock_timeout='3s';
do $ritorno$
declare r record; v_tot integer:=0;
begin
  for r in select definizione from private.definizioni_sostituite where versione='20300127041330' order by oggetto loop
    execute r.definizione; v_tot:=v_tot+1;
  end loop;
  if v_tot<>1 then raise exception 'Attese 1 definizioni da rimettere, trovate %',v_tot; end if;
  delete from private.definizioni_sostituite where versione='20300127041330';
end $ritorno$;
drop function private.commessa_leggibile(uuid);
drop index if exists public.company_costs_ripartiti_idx;
