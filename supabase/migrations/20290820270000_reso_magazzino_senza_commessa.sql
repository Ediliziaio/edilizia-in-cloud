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
 -- Le copie si cercano nel catalogo, non per nome (07/12/2026). Il numero in
 -- `commercial_raw_rpc_1162442` è l'OID di QUESTO database: in una ricostruzione
 -- da zero non esiste, `to_regprocedure` torna NULL e l'eccezione fermava la
 -- replica — il CI «Complete offline database reconstruction» si è fermato qui, e
 -- con esso ogni PR aperto. Stesso difetto di 20290818100000/110000 (corretto da
 -- 20290818120000) e di 20290820200000/210000/230000.
 -- Si prendono le copie che hanno ancora il testo vecchio e non portano già la
 -- correzione. Se non ce n'è nessuna — già corrette, o non ancora create in questo
 -- punto della replica — non si fa niente e non si alza un'eccezione: fermare la
 -- ricostruzione è peggio del difetto che si sta correggendo.
 for f in
   select p.oid::regprocedure
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'
      and position(a_vecchio in p.prosrc) > 0
      and position(a_nuovo in p.prosrc) = 0
    order by p.proname
 loop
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
