-- Solo cataloghi e postcondizioni, dopo TUTTE le migrazioni. Nessuna modifica allo schema.
-- I WARNING intermedi della storia non autorizzano uno stato finale guasto.
do $catalogo$
declare v_rotti text;
  -- The historical scanner also reads diagnostic literals. Only this known
  -- wildcard HINT is a family of generated names, not an object dependency.
  v_hint_prefisso constant text := $hint$(\mhint\s*=\s*'(?:[^']|'')*)private\.commercial_rls_rpc_\*((?:[^']|'')*')$hint$;
begin
  if to_regprocedure('private.riferimenti_rotti()') is null then
    raise exception 'EIC_FINAL_FUNCTION_MISSING private.riferimenti_rotti';
  end if;
  select string_agg(format('%s.%s → %s', r.schema_funzione, r.funzione, r.riferimento), '; ')
    into v_rotti from private.riferimenti_rotti() r
   where not (
     r.schema_funzione='private' and r.funzione='commessa_importi_guardia'
     and r.riferimento='private.commercial_rls_rpc_'
     and exists (
       select 1 from pg_catalog.pg_proc p
         join pg_catalog.pg_namespace n on n.oid=p.pronamespace
         join pg_catalog.pg_language l on l.oid=p.prolang
        where n.nspname=r.schema_funzione and p.proname=r.funzione and l.lanname='plpgsql'
          and p.prosrc ~* v_hint_prefisso
     )
     -- Check every overload: a genuine static call or constructed SQL name
     -- outside the literal HINT must remain an error, even with that HINT.
     and not exists (
       select 1 from pg_catalog.pg_proc p
         join pg_catalog.pg_namespace n on n.oid=p.pronamespace
         join pg_catalog.pg_language l on l.oid=p.prolang
        where n.nspname=r.schema_funzione and p.proname=r.funzione and l.lanname='plpgsql'
          and regexp_replace(p.prosrc,v_hint_prefisso,'\1\2','gi')
            ~ '(^|[^a-z0-9_.])private\.commercial_rls_rpc_'
     )
   );
  if v_rotti is not null then
    raise exception 'Funzioni che nominano cose inesistenti: %', v_rotti;
  end if;
end
$catalogo$;

do $contratti$
declare requisito record; f record; versione record; copia record; guardia record;
  trovate integer; n_richiami integer; nome_copia text; corpo text; corpi text[];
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
      select p.* from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid=p.pronamespace
       where n.nspname=requisito.schema_nome and p.proname=requisito.funzione_nome
    loop
      trovate := trovate + 1;
      corpi := ARRAY[f.prosrc];
      if to_regclass('private.commercial_rpc_versions') is not null then
        select * into versione from private.commercial_rpc_versions
          where signature=f.oid::regprocedure::text;
        if found then
          -- A registered entrypoint now contains dispatch logic. Validate both
          -- actual implementations, plus the identity and access of the bridge.
          if versione.implementation <> 'conditional_invoker' or f.prosecdef
             or position('private.commercial_rpc_restricted(' in f.prosrc)=0
             -- Dal 23/12/2026 (20290823151000) le funzioni senza dati di vendita mandano
             -- anche chi è ristretto al corpo ufficiale: il ponte chiama raw invece di rls.
             -- Entrambe le copie restano e sono controllate qui sotto.
             or (position('private.commercial_rls_rpc_'||f.oid||'(' in f.prosrc)=0
                 and position('private.commercial_raw_rpc_'||f.oid||'(' in f.prosrc)=0)
             or position('public.commercial_guard_rpc_'||f.oid||'(' in f.prosrc)=0 then
            raise exception 'EIC_FINAL_CONTRACT_MISMATCH %.%', requisito.schema_nome, requisito.funzione_nome;
          end if;
          select p.* into guardia from pg_catalog.pg_proc p
            join pg_catalog.pg_namespace n on n.oid=p.pronamespace
            where n.nspname='public' and p.proname='commercial_guard_rpc_'||f.oid
              and p.proargtypes=f.proargtypes;
          if not found or not guardia.prosecdef
             or position('private.commercial_rpc_assert_legacy(' in guardia.prosrc)=0
             or position('private.commercial_raw_rpc_'||f.oid||'(' in guardia.prosrc)=0
             or guardia.prorettype<>f.prorettype or guardia.proretset<>f.proretset
             or guardia.proargmodes is distinct from f.proargmodes
             or exists(select 1 from aclexplode(coalesce(guardia.proacl,acldefault('f',guardia.proowner))) a
               where a.grantee=0 and a.privilege_type='EXECUTE') then
            raise exception 'EIC_FINAL_CONTRACT_MISMATCH %.%', requisito.schema_nome, requisito.funzione_nome;
          end if;
          corpi := ARRAY[]::text[];
          foreach nome_copia in array ARRAY['commercial_raw_rpc_'||f.oid,'commercial_rls_rpc_'||f.oid] loop
            select p.* into copia from pg_catalog.pg_proc p
              join pg_catalog.pg_namespace n on n.oid=p.pronamespace
              where n.nspname='private' and p.proname=nome_copia and p.proargtypes=f.proargtypes;
            if not found or copia.prosecdef is distinct from (nome_copia='commercial_raw_rpc_'||f.oid)
               or copia.prorettype<>f.prorettype or copia.proretset<>f.proretset
               or copia.proargmodes is distinct from f.proargmodes
               or exists(select 1 from aclexplode(coalesce(copia.proacl,acldefault('f',copia.proowner))) a
                 where a.grantee=0 and a.privilege_type='EXECUTE') then
              raise exception 'EIC_FINAL_CONTRACT_MISMATCH %.%', requisito.schema_nome, requisito.funzione_nome;
            end if;
            corpi := array_append(corpi,copia.prosrc);
          end loop;
        end if;
      end if;
      foreach corpo in array corpi loop
        if corpo !~* requisito.forma_corretta
           or (requisito.forma_errata is not null and corpo ~* requisito.forma_errata) then
          raise exception 'EIC_FINAL_CONTRACT_MISMATCH %.%', requisito.schema_nome, requisito.funzione_nome;
        end if;
      end loop;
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
