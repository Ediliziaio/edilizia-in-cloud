-- Ritorno di 20300130100500_scadenzario_fonti_lette_una_volta: rimette le definizioni conservate dalla migrazione stessa.
-- Se dopo questa è entrata 20300129094000_totali_azienda_protetti, prima va eseguito il ritorno di quella.
set local lock_timeout='3s';
do $ritorno$
declare r record; v_tot integer:=0;
begin
  for r in select definizione from private.definizioni_sostituite where versione='20300130100500' order by oggetto loop
    execute r.definizione; v_tot:=v_tot+1;
  end loop;
  if v_tot<>2 then raise exception 'Attese 2 definizioni da rimettere, trovate %',v_tot; end if;
  delete from private.definizioni_sostituite where versione='20300130100500';
end $ritorno$;
drop function private.scadenzario_costi_aperti(uuid,uuid[]);
drop function private.scadenzario_rate_fornitori_aperte(uuid);
drop function private.costi_azienda_tutti_visibili(uuid);
