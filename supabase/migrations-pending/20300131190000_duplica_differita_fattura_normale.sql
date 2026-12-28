-- «Duplica» su una fattura differita (TD24) deve creare una fattura normale: la copia non porta le bolle.
-- Il sito passa già tipo «fattura», ma il corpo di documento_duplica_bozza rimetteva il tipo dell'originale.
-- Le funzioni si cercano per contenuto: in produzione sono tre (le due copie commerciali e quella dei permessi),
-- ricostruendo il database da zero è la funzione pubblica.
-- NON APPLICATA: serve il sì di Florin. Provata in produzione in una transazione annullata sulla Demo 2 il 28/12.
do $$
declare f record; fatte int := 0;
begin
  set local lock_timeout = '3s';
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public','private') and p.prokind = 'f'
              and p.prosrc like '%documento_copie_richieste%'
              and p.prosrc like '%''tipo'', v_tipo, ''stato'', ''bozza''%' loop
    execute replace(pg_get_functiondef(f.oid),
      '''tipo'', v_tipo, ''stato'', ''bozza''',
      '''tipo'', case when v_tipo = ''fattura_riepilogativa'' then ''fattura'' else v_tipo end, ''stato'', ''bozza''');
    fatte := fatte + 1;
  end loop;
  if fatte = 0 and not exists (
    select 1 from pg_proc p where p.prosrc like '%documento_copie_richieste%' and p.prosrc like '%when v_tipo = ''fattura_riepilogativa'' then ''fattura''%'
  ) then
    raise exception 'documento_duplica_bozza: il punto da correggere non si trova';
  end if;
end $$;
