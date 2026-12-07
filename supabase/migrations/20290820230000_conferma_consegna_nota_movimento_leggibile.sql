-- Nota del movimento di magazzino nata da una consegna di bolla: senza l'id dell'operazione (07/12/2026).
--
-- ddt_conferma_consegna scriveva in warehouse_movements.notes «DDT 123 · consegna <uuid>», e la finestra
-- dell'articolo la mostrava così. Il legame movimento ↔ consegna sta già in ddt_consegne.movimento_id;
-- nessuna funzione e nessun punto del client legge la nota per ritrovarlo (controllato il 07/12/2026).
-- Da qui la nota è «DDT 123»; le 3 righe già scritte così si ripuliscono.
-- Si sostituisce solo quell'espressione, nelle due copie della funzione, conservando contratto e permessi.
do $nota$
declare
 f regprocedure; prima record; dopo record; definizione text;
 vecchio text := $old$'DDT '||d.numero_ddt||' · consegna '||p_id::text$old$;
 nuovo text := $new$'DDT '||d.numero_ddt$new$;
begin
 foreach f in array array[
   to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,uuid,jsonb)', 'public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure::oid)),
   to_regprocedure(format('private.commercial_rls_rpc_%s(uuid,uuid,jsonb)', 'public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure::oid))] loop
  if f is null then raise exception 'Conferma della consegna mancante' using errcode = '55000'; end if;
  select * into strict prima from pg_proc where oid = f;
  definizione := pg_get_functiondef(f);
  if cardinality(string_to_array(definizione, vecchio)) = 1 then continue; end if;  -- già fatta
  if cardinality(string_to_array(definizione, vecchio)) <> 2 then
    raise exception 'Nota del movimento non riconosciuta in %', f using errcode = '55000';
  end if;
  execute replace(definizione, vecchio, nuovo);
  select * into strict dopo from pg_proc where oid = f;
  if row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
     is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
  then raise exception 'Contratto di % alterato', f using errcode = '55000'; end if;
 end loop;
end $nota$;

update public.warehouse_movements
   set notes = regexp_replace(notes, ' · consegna [0-9a-f-]{36}$', '')
 where notes ~ ' · consegna [0-9a-f-]{36}$';
