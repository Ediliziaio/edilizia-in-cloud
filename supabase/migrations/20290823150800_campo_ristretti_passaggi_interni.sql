set local lock_timeout = '3s';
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

    for aiuto in
      select distinct f.oid, f.proname, f.proretset, f.provolatile, f.pronargs
        from regexp_matches(corpo, '(^|[^[:alnum:]_.])(?:public\.)?([a-z_][a-z0-9_]*)\(', 'g') m
        join pg_proc f on f.proname = m[2] and f.prokind = 'f'
        join pg_namespace fn on fn.oid = f.pronamespace and fn.nspname = 'public'
       where f.prosecdef
         and not has_function_privilege('authenticated', f.oid, 'execute')
    loop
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
$s$;;
