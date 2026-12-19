-- 20290821200000_ristretti_ufficio_passaggi_interni.sql
--
-- Seguito di 20290821180000 (07/12/2026). Lo stesso difetto delle operazioni di campo c'è
-- nelle funzioni d'ufficio: nelle aziende con le regole commerciali configurate chi non è
-- titolare usa il ramo «invoker» (private.commercial_rls_rpc_*), e circa 220 di quei rami
-- chiamano aiuti chiusi ad authenticated (warehouse_access_v2, _cg_assert_lettura,
-- rate_incassi, contabilita_inserisci_scrittura, riga_e_su_misura, …): magazzino, contabilità,
-- incassi, acquisti, commesse generali, paghe si fermavano con 42501.
--
-- Stessa correzione del campo, estesa a TUTTI i rami invoker: per ogni aiuto chiuso si crea
-- (o si riusa) il passaggio interno private.<aiuto> (definer, stessi argomenti, chiama l'aiuto
-- pubblico), eseguibile da authenticated ma NON esposto dall'API, e nel ramo la chiamata
-- public.<aiuto>( diventa private.<aiuto>(. Gli aiuti restano chiusi all'API.
--
-- Due casi in più rispetto al campo:
--  * aiuti pubblici chiusi ma «puri» (immutable, es. misure_normalizza): stesso passaggio interno;
--  * aiuti in schemi NON esposti dall'API (private, sicurezza_privata, …) chiusi ad
--    authenticated (bank_operativa_access, mezzi_giri_accesso, hr_registro_commessa,
--    operazioni_puo_approvare, sicurezza_privata.scrive, …): si concede l'esecuzione ad
--    authenticated. Non sono raggiungibili dall'API (pgrst.db_schemas = public, graphql_public,
--    ads_agency): li usa solo il codice che li nomina. Mai i corpi ufficiali commercial_raw_rpc_*.
--
-- Seconda parte: molte funzioni d'ufficio nel ramo invoker leggono tabelle che authenticated
-- non può leggere per scelta (campo_rapportini, bank_transactions, colonne di orders, bollette,
-- …): lì il ramo ristretto non può funzionare mai. Le regole commerciali riguardano solo la
-- parte vendite (pipeline, calendari, opportunità, appuntamenti, contatti). Quindi: se il
-- corpo ufficiale di una funzione, e tutte le funzioni che raggiunge (fino a 6 passi), non nominano niente
-- della parte vendite, l'ingresso pubblico manda anche l'utente ristretto al corpo ufficiale
-- (private.commercial_raw_rpc_*), cioè lo tratta come lo staff di qualunque altra azienda: i
-- permessi del corpo (has_permission_for_company, ruoli, commessa assegnata) restano. Le
-- funzioni che toccano la parte vendite restano sul ramo ristretto (con i blocchi tecnici tolti
-- dalla prima parte). Nel dubbio la parola cercata è larga (calendar, pipeline, opportunit…): meglio restare ristretti.
--
-- Prova (07/12/2026, in transazione annullata, impiegata BeMade non titolare, tutte le funzioni
-- con argomenti semplici): prima 155 funzioni ferme per un blocco tecnico, dopo 43. Le 43 restano
-- sul ramo ristretto perché, in qualche passaggio, toccano la parte vendite: lì serve un
-- adattamento dedicato (commercial_rpc_assert_legacy: «resource-aware adapter»), non un'apertura.
-- Le funzioni della parte vendite (contatti, opportunità, calendari…) restano tutte ristrette.
--
-- Generico (calcolato dal catalogo) e idempotente. Se il generatore commercial rigenera i rami,
-- va rilanciato insieme a 20290821180000.

do $m$
declare
  ramo record;
  aiuto record;
  corpo text;
  nuovo text;
  chiamata text;
  argomenti text;
  rami int := 0;
  aperti int := 0;
begin
  for ramo in
    select distinct (regexp_match(pg_get_functiondef(pp.oid), 'commercial_rls_rpc_[0-9]+'))[1] as rls
      from pg_proc pp join pg_namespace nn on nn.oid = pp.pronamespace and nn.nspname = 'public'
     where pp.prokind = 'f' and not pp.prosecdef
       and pg_get_functiondef(pp.oid) like '%commercial_rls_rpc_%'
  loop
    if ramo.rls is null then continue; end if;
    select pg_get_functiondef(p.oid) into corpo
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'private'
     where p.proname = ramo.rls and not p.prosecdef;
    if corpo is null then continue; end if;
    nuovo := corpo;

    for aiuto in
      select distinct f.oid, f.proname, f.proretset, f.provolatile, f.pronargs
        from regexp_matches(corpo, '(^|[^[:alnum:]_.])(?:public\.)?([a-z_][a-z0-9_]*)\(', 'g') m
        join pg_proc f on f.proname = m[2] and f.prokind = 'f'
        join pg_namespace fn on fn.oid = f.pronamespace and fn.nspname = 'public'
       where (f.prosecdef or f.provolatile = 'i')
         and not has_function_privilege('authenticated', f.oid, 'execute')
    loop
      select string_agg('$' || i, ', ' order by i) into chiamata from generate_series(1, aiuto.pronargs) i;
      chiamata := format('public.%I(%s)', aiuto.proname, coalesce(chiamata, ''));
      argomenti := pg_get_function_arguments(aiuto.oid);
      execute format(
        'create or replace function private.%I(%s) returns %s language sql %s security definer set search_path = '''' as $b$ %s $b$',
        aiuto.proname, argomenti, pg_get_function_result(aiuto.oid),
        case aiuto.provolatile when 'v' then 'volatile' when 'i' then 'immutable' else 'stable' end,
        case when aiuto.proretset then 'select * from ' || chiamata else 'select ' || chiamata end);
      execute format('revoke all on function private.%I(%s) from public, anon',
        aiuto.proname, pg_get_function_identity_arguments(aiuto.oid));
      execute format('grant execute on function private.%I(%s) to authenticated, service_role',
        aiuto.proname, pg_get_function_identity_arguments(aiuto.oid));
      execute format('comment on function private.%I(%s) is %L', aiuto.proname,
        pg_get_function_identity_arguments(aiuto.oid),
        'Passaggio interno per i rami invoker delle funzioni commerciali (20290821180000/200000). Non esposto dall''API.');

      nuovo := regexp_replace(nuovo, '(^|[^[:alnum:]_.])(public\.)?' || aiuto.proname || '\(',
                              '\1private.' || aiuto.proname || '(', 'g');
    end loop;

    -- Aiuti chiamati per nome di schema non esposto dall'API: si apre l'esecuzione al codice.
    for aiuto in
      select distinct f.oid, fn.nspname, f.proname
        from regexp_matches(nuovo, '([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)\(', 'g') m
        join pg_namespace fn on fn.nspname = m[1]
        join pg_proc f on f.pronamespace = fn.oid and f.proname = m[2] and f.prokind = 'f'
       where fn.nspname not in ('public', 'graphql_public', 'ads_agency', 'pg_catalog', 'auth', 'extensions', 'storage')
         and f.proname !~ '^commercial_(raw|guard)_rpc_'
         and not has_function_privilege('authenticated', f.oid, 'execute')
    loop
      execute format('grant usage on schema %I to authenticated', aiuto.nspname);
      execute format('grant execute on function %I.%I(%s) to authenticated', aiuto.nspname, aiuto.proname,
        pg_get_function_identity_arguments(aiuto.oid));
      aperti := aperti + 1;
    end loop;

    if nuovo <> corpo then
      execute nuovo;
      rami := rami + 1;
    end if;
  end loop;
  raise notice '% rami ricollegati ai passaggi interni, % aiuti interni aperti al codice', rami, aperti;
end
$m$;

-- Seconda parte: le funzioni che non toccano la parte vendite vanno al corpo ufficiale.
do $u$
declare
  ingresso record;
  numero text;
  definizione text;
  visti text[];
  nuovi text[];
  testo text;
  nuova text;
  spostati int := 0;
begin
  for ingresso in
    select pp.oid, pp.proname, oidvectortypes(pp.proargtypes) as argomenti
      from pg_proc pp join pg_namespace nn on nn.oid = pp.pronamespace and nn.nspname = 'public'
     where pp.prokind = 'f' and not pp.prosecdef
       and pg_get_functiondef(pp.oid) like '%private.commercial_rls_rpc_%'
  loop
    definizione := pg_get_functiondef(ingresso.oid);
    numero := (regexp_match(definizione, 'private\.commercial_rls_rpc_([0-9]+)\('))[1];
    if numero is null or to_regprocedure(format('private.commercial_raw_rpc_%s(%s)', numero, ingresso.argomenti)) is null then
      continue;
    end if;
    -- Tutte le funzioni raggiungibili dal corpo ufficiale (fino a 6 passi). Per le funzioni dello
    -- stesso tipo si segue la catena ingresso → guard → corpo ufficiale; il ramo ristretto no.
    visti := array['commercial_raw_rpc_' || numero];
    nuovi := visti;
    for i in 1..6 loop
      select coalesce(array_agg(distinct x.nome), '{}') into nuovi
        from pg_proc f join pg_namespace fn on fn.oid = f.pronamespace and fn.nspname in ('public', 'private', 'sicurezza_privata')
        cross join lateral regexp_matches(f.prosrc, '([a-z_][a-z0-9_]*)\(', 'g') m
        cross join lateral (select m[1] as nome) x
       where f.prokind = 'f' and f.proname = any(nuovi)
         and x.nome !~ '^commercial_(rls_rpc_|rpc_restricted$|rpc_assert_legacy$)'
         and not x.nome = any(visti)
         and exists (select 1 from pg_proc g join pg_namespace gn on gn.oid = g.pronamespace
                      and gn.nspname in ('public', 'private', 'sicurezza_privata') where g.proname = x.nome);
      exit when cardinality(nuovi) = 0;
      visti := visti || nuovi;
    end loop;
    select string_agg(f.prosrc, ' ') into testo
      from pg_proc f join pg_namespace fn on fn.oid = f.pronamespace and fn.nspname in ('public', 'private', 'sicurezza_privata')
     where f.proname = any(visti);
    -- Il meccanismo commerciale stesso non conta: conta cosa legge o scrive.
    testo := regexp_replace(testo, 'commercial_(raw_rpc|guard_rpc|rls_rpc)_[0-9]+|commercial_rpc_(restricted|assert_legacy)', ' ', 'g');
    if testo ~* '(marketing_|appointment|whatsapp|commercial_|opportunit|pipeline|calendar|callcenter|call_center|conversaz|conversation|sms_|email_messag)' then
      continue;
    end if;
    execute format('grant execute on function private.commercial_raw_rpc_%s(%s) to authenticated', numero, ingresso.argomenti);
    nuova := replace(definizione, format('private.commercial_rls_rpc_%s(', numero), format('private.commercial_raw_rpc_%s(', numero));
    if nuova <> definizione then
      execute nuova;
      spostati := spostati + 1;
    end if;
  end loop;
  raise notice '% funzioni senza dati di vendita: anche chi è ristretto usa il corpo ufficiale', spostati;
end
$u$;
