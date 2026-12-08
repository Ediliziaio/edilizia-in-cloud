set local lock_timeout = '3s';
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
$u$;;
