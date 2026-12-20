-- Le sottoscrizioni del piano usano postgres_changes. Non ampliare i GRANT.
do $$
declare
  tabella text;
begin
  if not exists (select from pg_publication where pubname='supabase_realtime') then
    raise notice 'Realtime non installato. Rimane il recupero periodico.';
    return;
  end if;
  foreach tabella in array array['generale_piano_voci','generale_piano_versioni','generale_fotografie',
      'company_costs','unita_immobiliari','invoices','documenti_fiscali','prima_nota_entries'] loop
    if not exists (select from pg_class where relnamespace='public'::regnamespace
                   and relname=tabella and relrowsecurity) then
      raise exception 'RLS richiesta su public.%',tabella;
    end if;
    if not exists (select from pg_publication_tables where pubname='supabase_realtime'
                    and schemaname='public' and tablename=tabella) then
      execute format('alter publication supabase_realtime add table public.%I',tabella);
    end if;
  end loop;
end $$;
