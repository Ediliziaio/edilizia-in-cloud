-- Ritorno di 20300131040000_dicitura_lavori_extra: rimette le definizioni conservate dalla migrazione stessa.
-- Prima di lanciarlo controllare che nessuna di quelle funzioni sia cambiata dopo: tornerebbe indietro anche quella modifica.
set local lock_timeout='3s';
do $ritorno$
declare r record; v_impronta text; v_tot integer:=0;
begin
  for r in select oggetto,definizione from private.definizioni_sostituite where versione='20300131040000' order by oggetto loop
    select md5(prosrc) into v_impronta from pg_proc where oid=r.oggetto::regprocedure;
    execute r.definizione; v_tot:=v_tot+1;
    if to_regclass('private.commessa_importi_lettori_verificati') is not null then
      update private.commessa_importi_lettori_verificati l set body_md5=md5(p.prosrc)
        from pg_proc p where p.oid=r.oggetto::regprocedure and l.funzione=p.pronamespace::regnamespace::text||'.'||p.proname and l.body_md5=v_impronta;
    end if;
  end loop;
  if v_tot=0 then raise exception 'Nessuna definizione conservata da rimettere'; end if;
  delete from private.definizioni_sostituite where versione='20300131040000';
end $ritorno$;
