-- Ritorno di 20300130100300_regole_attivita_rendiconti_una_volta: rimette le definizioni conservate dalla migrazione stessa.
-- Va eseguito DOPO i ritorni di 20300130100600 e 20300130100500, che usano private.commercial_aziende_senza_regole().
set local lock_timeout='3s';
do $ritorno$
declare r record; v_tot integer:=0;
begin
  if to_regprocedure('private.costi_azienda_tutti_visibili(uuid)') is not null then
    raise exception 'Prima il ritorno di 20300130100500'; end if;
  if to_regprocedure('private.aziende_commessa_documento_certo()') is not null then
    raise exception 'Prima il ritorno di 20300130100600'; end if;
  for r in select definizione from private.definizioni_sostituite where versione='20300130100300' order by oggetto loop
    execute r.definizione; v_tot:=v_tot+1;
  end loop;
  if v_tot<>11 then raise exception 'Attese 11 definizioni da rimettere, trovate %',v_tot; end if;
  delete from private.definizioni_sostituite where versione='20300130100300';
end $ritorno$;
drop function private.aziende_con_tutte_le_commesse();
drop function private.commessa_in_azienda(uuid,uuid);
drop function private.aziende_con_diritto(text);
drop function private.aziende_dell_utente();
drop function private.commercial_aziende_senza_regole();
