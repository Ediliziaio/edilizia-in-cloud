-- Solo sul database demo locale, dopo l'installazione del pilota.
do $$
declare t text;
begin
 if not exists(select from companies where id='d3000000-0000-4000-a000-000000000001' and name='Demo Azienda 2 · Locale') then raise exception 'Demo assente'; end if;
 foreach t in array array['documenti_fiscali','fatture_ricevute','company_costs','note_credito_storni'] loop
  if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
    execute format('alter publication supabase_realtime add table public.%I',t);
  end if;
 end loop;
end $$;
