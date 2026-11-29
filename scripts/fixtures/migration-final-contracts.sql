-- Solo cataloghi e postcondizioni, dopo TUTTE le migrazioni. Nessuna modifica allo schema.
-- I WARNING intermedi della storia non autorizzano uno stato finale guasto.
do $catalogo$
declare v_rotti text;
begin
  if to_regprocedure('private.riferimenti_rotti()') is null then
    raise exception 'EIC_FINAL_FUNCTION_MISSING private.riferimenti_rotti';
  end if;
  select string_agg(format('%s.%s → %s', schema_funzione, funzione, riferimento), '; ')
    into v_rotti from private.riferimenti_rotti();
  if v_rotti is not null then
    raise exception 'Funzioni che nominano cose inesistenti: %', v_rotti;
  end if;
end
$catalogo$;

do $contratti$
declare requisito record; f record; trovate integer; n_richiami integer;
begin
  for requisito in
    select * from (values
      ('public', 'salva_piano_mezzo_operativo',
       'v\.computo_upload_id\s*=\s*c\.id',
       'v\.computo_id\s*=\s*c\.id'),
      ('public', 'email_scadenza_conferma',
       'company_id\s*,\s*tipo\s*,\s*description',
       'company_id\s*,\s*tipo\s*,\s*direction\s*,\s*description'),
      ('public', 'fish_assistance_ticket',
       '\(CASE\s+WHEN\s+p_urgent\s+THEN\s+''urgente''\s+ELSE\s+''normale''\s+END\)\s*::\s*public\.ticket_priority',
       null),
      ('public', 'silvio_tool_optimize_route_nearest_neighbor',
       'FROM\s+unnest\(v_remaining\)\s+AS\s+u',
       'destination_location_id\s*=\s*unnest\(v_remaining\)')
    ) as richiesti(schema_nome, funzione_nome, forma_corretta, forma_errata)
  loop
    trovate := 0;
    for f in
      select p.prosrc from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid=p.pronamespace
       where n.nspname=requisito.schema_nome and p.proname=requisito.funzione_nome
    loop
      trovate := trovate + 1;
      if f.prosrc !~* requisito.forma_corretta
         or (requisito.forma_errata is not null and f.prosrc ~* requisito.forma_errata) then
        raise exception 'EIC_FINAL_CONTRACT_MISMATCH %.%', requisito.schema_nome, requisito.funzione_nome;
      end if;
    end loop;
    if trovate = 0 then
      raise exception 'EIC_FINAL_FUNCTION_MISSING %.%', requisito.schema_nome, requisito.funzione_nome;
    end if;
  end loop;

  if to_regprocedure('private.costo_orario_listino_manodopera(uuid,date)') is null then
    raise exception 'EIC_FINAL_FUNCTION_MISSING private.costo_orario_listino_manodopera';
  end if;
  select p.prosrc into f from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid=p.pronamespace
   where n.nspname='private' and p.proname='office_rapportino_economia_raw';
  if not found then
    raise exception 'EIC_FINAL_FUNCTION_MISSING private.office_rapportino_economia_raw';
  end if;
  -- Sia costo_orario sia costo devono avere il fallback: un solo richiamo non basta.
  select count(*) into n_richiami from regexp_matches(
    f.prosrc, 'private\.costo_orario_listino_manodopera\s*\(', 'g');
  if n_richiami < 2 then
    raise exception 'EIC_FINAL_CONTRACT_MISMATCH private.office_rapportino_economia_raw';
  end if;
  if private.costo_orario_listino_manodopera(null, current_date) is not null then
    raise exception 'EIC_FINAL_CONTRACT_MISMATCH private.costo_orario_listino_manodopera';
  end if;
end
$contratti$;
