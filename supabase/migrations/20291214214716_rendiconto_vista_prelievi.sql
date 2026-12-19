-- Mantiene filtri, funzioni di mascheramento e ordine delle colonne esistenti.
set local lock_timeout='3s';
do $$
declare
 vista regclass := 'public.appalto_rendiconto_righe_visibili'::regclass;
 def text := pg_get_viewdef(vista,true);
 punto int := position(E'\n   FROM ' in def);
 campo text;
 aggiunte text := '';
begin
 foreach campo in array array['prelievo_stock_id','consumo_id'] loop
  if not exists(select from pg_attribute where attrelid=vista and attname=campo and not attisdropped) then
    aggiunte := aggiunte || format(', r.%I',campo);
  end if;
 end loop;
 if aggiunte<>'' then
  if punto=0 or def not like '%appalto_rendiconto_righe r;%' then raise exception 'Vista rendiconto inattesa'; end if;
  execute 'create or replace view public.appalto_rendiconto_righe_visibili with (security_invoker=true) as ' ||
    left(def,punto-1) || aggiunte || substr(def,punto);
 end if;
end $$;
notify pgrst,'reload schema';
