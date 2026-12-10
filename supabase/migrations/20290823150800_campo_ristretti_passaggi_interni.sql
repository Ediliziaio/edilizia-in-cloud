-- 20290821180000_campo_ristretti_passaggi_interni.sql
--
-- Seguito di 20290821160000 e 20290821170000 (07/12/2026). Nelle aziende con le regole
-- commerciali configurate, chi non è titolare usa il ramo «invoker» delle funzioni di campo
-- (private.commercial_rls_rpc_*). Quei rami chiamano aiuti chiusi ad authenticated — il più
-- usato è campo_notifica, che manda gli avvisi — e le operazioni di campo si fermavano con
-- 42501: note di cantiere, acquisti in negozio, correzioni della timbratura, ordini di
-- servizio, chiusura degli interventi, mezzi e attrezzi, inventari, verbali, km, squadra.
--
-- Gli aiuti NON si aprono al pubblico: campo_notifica scrive avvisi per qualunque utente,
-- _mezzo_scheda_campo e campo_km_suggeriti leggono dati di terzi senza controllo. Si crea
-- invece, per ognuno, un «passaggio interno» private.<aiuto> (definer, stessi argomenti, chiama
-- l'aiuto pubblico) eseguibile da authenticated: lo schema private non è esposto dall'API,
-- quindi lo raggiunge solo il codice che lo nomina. Poi, nei soli rami invoker delle funzioni
-- di campo elencate qui sotto, la chiamata public.<aiuto>( diventa private.<aiuto>(.
-- Le regole di ogni operazione (chi può farla, su quale cantiere) restano quelle del corpo
-- originale; cambia solo che l'aiuto interno riesce, come nel ramo per gli altri utenti.
--
-- Le operazioni che SCRIVONO (provolatile 'v': note, acquisti, correzioni della timbratura,
-- ordini di servizio, interventi, mezzi, inventari, rapportini…) scrivono in tabelle che non
-- hanno una regola di scrittura per authenticated: ci si scrive solo dalla funzione ufficiale.
-- Nel ramo invoker la scrittura non può riuscire mai (es. campo_timbrature_correzioni: «new row
-- violates row-level security policy»). Per queste, l'ingresso pubblico dell'utente ristretto
-- va al corpo ufficiale (private.commercial_raw_rpc_*, definer), come per tutti gli altri: le
-- regole di chi può fare cosa stanno nel corpo (cantiere assegnato, capocantiere, permessi).
-- private non è esposto dall'API: il corpo ufficiale resta raggiungibile solo dall'ingresso.
--
-- È generico (calcola aiuti e rami dal catalogo) e idempotente: rilanciarlo non cambia niente.

do $m$
declare
  ingresso record;
  aiuto record;
  corpo text;
  nuovo text;
  chiamata text;
  argomenti text;
begin
  for ingresso in
    select pp.proname as pubblica,
           (regexp_match(pg_get_functiondef(pp.oid), 'commercial_rls_rpc_[0-9]+'))[1] as rls
      from pg_proc pp join pg_namespace nn on nn.oid = pp.pronamespace and nn.nspname = 'public'
     where pp.prokind = 'f' and not pp.prosecdef
       and pp.proname ~ '^(campo_|note_cantiere_|ordine_servizio_|mezzo_da_codice$|mezzi_inventario_|verbali_)'
       and pg_get_functiondef(pp.oid) like '%commercial_rls_rpc_%'
  loop
    if ingresso.rls is null then continue; end if;
    select pg_get_functiondef(p.oid) into corpo
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'private'
     where p.proname = ingresso.rls and not p.prosecdef;
    if corpo is null then continue; end if;
    nuovo := corpo;

    -- Gli aiuti pubblici chiamati dal ramo, qualificati o no, che authenticated non può eseguire.
    for aiuto in
      select distinct f.oid, f.proname, f.proretset, f.provolatile, f.pronargs
        from regexp_matches(corpo, '(^|[^[:alnum:]_.])(?:public\.)?([a-z_][a-z0-9_]*)\(', 'g') m
        join pg_proc f on f.proname = m[2] and f.prokind = 'f'
        join pg_namespace fn on fn.oid = f.pronamespace and fn.nspname = 'public'
       where f.prosecdef
         and not has_function_privilege('authenticated', f.oid, 'execute')
    loop
      -- Il passaggio interno: stessi argomenti (con i default), stesso risultato.
      select string_agg('$' || i, ', ' order by i) into chiamata from generate_series(1, aiuto.pronargs) i;
      chiamata := format('public.%I(%s)', aiuto.proname, coalesce(chiamata, ''));
      argomenti := pg_get_function_arguments(aiuto.oid);
      execute format(
        'create or replace function private.%I(%s) returns %s language sql %s security definer set search_path = '''' as $b$ %s $b$',
        aiuto.proname, argomenti, pg_get_function_result(aiuto.oid),
        case aiuto.provolatile when 'v' then 'volatile' when 's' then 'stable' else 'stable' end,
        case when aiuto.proretset then 'select * from ' || chiamata else 'select ' || chiamata end);
      execute format('revoke all on function private.%I(%s) from public, anon',
        aiuto.proname, pg_get_function_identity_arguments(aiuto.oid));
      execute format('grant execute on function private.%I(%s) to authenticated, service_role',
        aiuto.proname, pg_get_function_identity_arguments(aiuto.oid));
      execute format('comment on function private.%I(%s) is %L', aiuto.proname,
        pg_get_function_identity_arguments(aiuto.oid),
        'Passaggio interno per i rami invoker delle funzioni di campo (20290821180000). Non esposto dall''API.');

      nuovo := regexp_replace(nuovo, '(^|[^[:alnum:]_.])(public\.)?' || aiuto.proname || '\(',
                              '\1private.' || aiuto.proname || '(', 'g');
    end loop;

    if nuovo <> corpo then
      execute nuovo;
      raise notice 'ramo % (%) ricollegato ai passaggi interni', ingresso.rls, ingresso.pubblica;
    end if;
  end loop;
end
$m$;

-- Le operazioni di campo che scrivono: l'ingresso dell'utente ristretto va al corpo ufficiale.
do $s$
declare
  ingresso record;
  numero text;
  definizione text;
  nuova text;
begin
  for ingresso in
    select pp.oid, pp.proname, oidvectortypes(pp.proargtypes) as argomenti
      from pg_proc pp join pg_namespace nn on nn.oid = pp.pronamespace and nn.nspname = 'public'
     where pp.prokind = 'f' and not pp.prosecdef and pp.provolatile = 'v'
       and pp.proname ~ '^(campo_|note_cantiere_|ordine_servizio_|mezzo_da_codice$|mezzi_inventario_|verbali_)'
       and pg_get_functiondef(pp.oid) like '%private.commercial_rls_rpc_%'
  loop
    definizione := pg_get_functiondef(ingresso.oid);
    numero := (regexp_match(definizione, 'private\.commercial_rls_rpc_([0-9]+)\('))[1];
    if numero is null or to_regprocedure(format('private.commercial_raw_rpc_%s(%s)', numero, ingresso.argomenti)) is null then
      raise notice 'salto % (corpo ufficiale non trovato)', ingresso.proname;
      continue;
    end if;
    execute format('grant execute on function private.commercial_raw_rpc_%s(%s) to authenticated', numero, ingresso.argomenti);
    nuova := replace(definizione, format('private.commercial_rls_rpc_%s(', numero), format('private.commercial_raw_rpc_%s(', numero));
    if nuova <> definizione then execute nuova; end if;
  end loop;
end
$s$;
