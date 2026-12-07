-- Il reso di merce già confermata sulla stessa riga della bolla non chiude altra merce (07/12/2026).
--
-- Riga da 300 mattoni: 200 confermati in magazzino, poi 20 di quei 200 resi al fornitore. La conferma e
-- lo stato della bolla sommavano tutte le consegne della riga, reso compreso: la riga risultava aperta per
-- 80 invece che per 100, e i 20 resi sembravano merce arrivata. Un reso la cui consegna d'origine sta
-- sulla stessa riga ora non conta nel «già confermato»; il suo tetto resta la consegna che rende
-- (controllo già presente). Il reso da un'altra bolla, scritto su una bolla di reso, conta come prima.
-- Si sostituiscono solo le espressioni toccate, conservando contratto e permessi.
do $reso$
declare
 f regprocedure; prima record; dopo record; definizione text; n integer;
 escluso text := ' and not (z.tipo=''reso'' and exists(select 1 from ddt_consegne o where o.id=z.consegna_origine_id and o.riga_id=z.riga_id))';
 sostituzioni text[][] := array[
  array['into gia from ddt_consegne where riga_id=r.id;', 'into gia from ddt_consegne z where z.riga_id=r.id' || escluso || ';'],
  array['into gia_precedente from ddt_consegne where riga_id=r.id and operazione_id <> p_id;', 'into gia_precedente from ddt_consegne z where z.riga_id=r.id and z.operazione_id <> p_id' || escluso || ';'],
  array['if gia+q>r.quantita then', 'if gia+q>r.quantita and not (coalesce(x->>''tipo'','''')=''reso'' and exists(select 1 from ddt_consegne o where o.id=nullif(x->>''consegna_origine_id'','''')::uuid and o.riga_id=r.id)) then']];
begin
 foreach f in array array[
   to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,uuid,jsonb)', 'public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure::oid)),
   to_regprocedure(format('private.commercial_rls_rpc_%s(uuid,uuid,jsonb)', 'public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure::oid))] loop
  if f is null then raise exception 'Conferma della consegna mancante' using errcode = '55000'; end if;
  select * into strict prima from pg_proc where oid = f;
  definizione := pg_get_functiondef(f);
  if position('into gia from ddt_consegne z' in definizione) > 0 then continue; end if;  -- già fatta
  for n in 1..array_length(sostituzioni, 1) loop
   if cardinality(string_to_array(definizione, sostituzioni[n][1])) <> 2 then
     raise exception 'Espressione % non riconosciuta in %', n, f using errcode = '55000';
   end if;
   definizione := replace(definizione, sostituzioni[n][1], sostituzioni[n][2]);
  end loop;
  execute definizione;
  select * into strict dopo from pg_proc where oid = f;
  if row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
     is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
  then raise exception 'Contratto di % alterato', f using errcode = '55000'; end if;
 end loop;

 f := to_regprocedure('public.ddt_stato_conferma(uuid)');
 select * into strict prima from pg_proc where oid = f;
 definizione := pg_get_functiondef(f);
 if position('o.riga_id = c.riga_id' in definizione) = 0 then
  if cardinality(string_to_array(definizione, 'from public.ddt_consegne c where c.riga_id = x.id)')) <> 2 then
    raise exception 'Somma delle consegne non riconosciuta in %', f using errcode = '55000';
  end if;
  execute replace(definizione, 'from public.ddt_consegne c where c.riga_id = x.id)',
    'from public.ddt_consegne c where c.riga_id = x.id and not (c.tipo = ''reso'' and exists (select 1 from public.ddt_consegne o where o.id = c.consegna_origine_id and o.riga_id = c.riga_id)))');
  select * into strict dopo from pg_proc where oid = f;
  if row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
     is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
  then raise exception 'Contratto di % alterato', f using errcode = '55000'; end if;
 end if;
end $reso$;
