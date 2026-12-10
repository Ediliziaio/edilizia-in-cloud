-- Analisi nativa delle sole quattro RPC corrette dalla046. Non eseguire le RPC.
-- Non utilizzare to_regprocedure('...(oid)'): gli argomenti con DEFAULT fanno
-- parte della firma reale e quel lookup può essere NULL anche col checker presente.
do $analisi$
declare v_schema name; f record; n_errori integer;
begin
  select n.nspname into v_schema from pg_catalog.pg_extension e
    join pg_catalog.pg_namespace n on n.oid=e.extnamespace
   where e.extname='plpgsql_check';
  if v_schema is null then
    raise exception 'EIC_FINAL_ANALYZER_UNAVAILABLE';
  end if;
  for f in
    select p.oid, p.proname from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid=p.pronamespace
     where n.nspname='public'
       and p.proname in ('salva_piano_mezzo_operativo', 'email_scadenza_conferma',
                        'fish_assistance_ticket', 'silvio_tool_optimize_route_nearest_neighbor')
  loop
    begin
      execute format(
        'select count(*) from %I.plpgsql_check_function($1, fatal_errors => false) x where x like ''error:%%''',
        v_schema) into n_errori using f.oid;
    exception when others then
      -- Il testo dell'analizzatore può contenere SQL storico: riportare solo il nome.
      raise exception 'EIC_FINAL_ANALYZER_FAILED public.%', f.proname;
    end;
    if n_errori > 0 then
      raise exception 'EIC_FINAL_ROUTINE_INVALID public.%', f.proname;
    end if;
  end loop;
end
$analisi$;
