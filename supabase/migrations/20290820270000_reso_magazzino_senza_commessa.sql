-- Reso al fornitore da una consegna a magazzino: la commessa della bolla non conta (07/12/2026).
--
-- ddt_conferma_consegna confrontava la commessa della consegna originale con quella del reso, che per
-- il magazzino è la commessa della bolla. Una consegna a magazzino senza commessa (o con quella tolta
-- perché nel cestino, 20290820250000) non si poteva più rendere: «Scegli la consegna originale dello
-- stesso fornitore e destinazione». In magazzino la commessa è solo un'etichetta: il confronto vale
-- per il cantiere, e il reso a magazzino prende la commessa della consegna che rende.
-- Si sostituiscono solo due espressioni, nelle due copie della funzione, conservando contratto e permessi.
do $reso$
declare
 f regprocedure; prima record; dopo record; definizione text;
 a_vecchio text := 'precedente.order_id is distinct from v_order';
 a_nuovo text := '(v_dest=''cantiere'' and precedente.order_id is distinct from v_order)';
 b_vecchio text := 'v_oi:=precedente.order_item_id;v_stock:=precedente.stock_item_id;';
 b_nuovo text := 'v_oi:=precedente.order_item_id;v_stock:=precedente.stock_item_id;if v_dest=''magazzino'' then v_order:=precedente.order_id; end if;';
begin
 foreach f in array array[
   to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,uuid,jsonb)', 'public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure::oid)),
   to_regprocedure(format('private.commercial_rls_rpc_%s(uuid,uuid,jsonb)', 'public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure::oid))] loop
  if f is null then raise exception 'Conferma della consegna mancante' using errcode = '55000'; end if;
  select * into strict prima from pg_proc where oid = f;
  definizione := pg_get_functiondef(f);
  if position(a_nuovo in definizione) > 0 then continue; end if;  -- già fatta
  if cardinality(string_to_array(definizione, a_vecchio)) <> 2 or cardinality(string_to_array(definizione, b_vecchio)) <> 2 then
    raise exception 'Controllo del reso non riconosciuto in %', f using errcode = '55000';
  end if;
  execute replace(replace(definizione, a_vecchio, a_nuovo), b_vecchio, b_nuovo);
  select * into strict dopo from pg_proc where oid = f;
  if row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
     is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
  then raise exception 'Contratto di % alterato', f using errcode = '55000'; end if;
 end loop;
end $reso$;
