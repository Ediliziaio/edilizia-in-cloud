-- Ritorno di 20300127041340_regole_attivita_rendiconti_una_volta: rimette le definizioni conservate dalla migrazione stessa.
-- Va eseguito DOPO il ritorno di 20300127041400, che usa private.commercial_aziende_senza_regole().
set local lock_timeout='3s';
do $ritorno$
declare r record; v_tot integer:=0;
begin
  if to_regprocedure('private.costi_azienda_tutti_visibili(uuid)') is not null then
    raise exception 'Prima il ritorno di 20300127041400'; end if;
  for r in select definizione from private.definizioni_sostituite where versione='20300127041340' order by oggetto loop
    execute r.definizione; v_tot:=v_tot+1;
  end loop;
  if v_tot<>11 then raise exception 'Attese 11 definizioni da rimettere, trovate %',v_tot; end if;
  delete from private.definizioni_sostituite where versione='20300127041340';
end $ritorno$;
drop function private.aziende_con_tutte_le_commesse();
drop function private.commessa_in_azienda(uuid,uuid);
drop function private.aziende_con_diritto(text);
drop function private.aziende_dell_utente();
drop function private.commercial_aziende_senza_regole();
