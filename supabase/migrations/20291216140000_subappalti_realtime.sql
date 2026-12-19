do $$
declare nome text;
begin
  foreach nome in array array['fatture_ricevute','sal_subappaltatori','ritenute_garanzia','contratti_subappalto','subappaltatori_sicurezza'] loop
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=nome) then
      execute format('alter publication supabase_realtime add table public.%I', nome);
    end if;
  end loop;
end $$;
