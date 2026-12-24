-- La merce di un ordine che passa dal magazzino: non si paga due volte e non entra a zero (23/12/2026).
--
-- 1) LA COMMESSA SUL CARICO
--
-- Un ordine d'acquisto di una commessa è costo di quella commessa per intero, da quando è emesso. Se
-- la merce entra in magazzino e poi va in cantiere, il prelievo è la STESSA merce: per questo i conti
-- (office_order_economics_projection, ordine_margine_valuta, v_ordine_marginalita) tolgono dai prelievi
-- quello che è entrato con un carico della commessa SENZA riga. La regola è scritta in 20281019360000:
-- «La merce di un ODA della commessa caricata senza riga (conferma_carico_ddt) e poi scaricata… è già
-- nell'ODA: lo scarico non si ripete».
--
-- Le tre strade che oggi registrano un arrivo non scrivevano così il carico, e la regola non scattava:
--   1. ddt_conferma_consegna      (bolla)              carico senza commessa;
--   2. receive_from_oda_via_scans (lettore di codici)  carico senza commessa;
--   3. oda_registra_arrivo        (ricezione senza DDT) commessa sì, ma anche la riga: il prelievo
--      libero non trova più niente da togliere.
-- Provato con un ordine da 1.468,75 €, 22,5 mq in magazzino e 10 mq prelevati per la stessa commessa:
-- costi 1.703,75 € invece di 1.468,75 €.
--
-- Da qui il carico di una riga d'ordine porta la commessa dell'ordine, e mai la riga. Restano fuori:
--   - il reso al fornitore, che è uno scarico: con la commessa diventerebbe un suo costo;
--   - la merce che non è di nessuna riga d'ordine: lì non c'è nessun acquisto già contato.
-- Quale articolo della commessa ha ricevuto la merce resta scritto dov'era: ddt_consegne,
-- warehouse_oda_scan_receipts_v3 e purchase_order_items.stock_item_id.
--
-- 2) IL VALORE FINCHÉ NON ARRIVA LA FATTURA
--
-- Una bolla di solito non porta prezzi, e fino alla fattura la giacenza ha un valore provvisorio
-- (docs/processo-magazzino-bolla-fattura.md, T1). Il lettore di codici usa il prezzo netto della riga
-- d'ordine; la bolla lasciava zero, e la merce prelevata per un'altra commessa usciva a zero euro.
-- La ricezione senza DDT il prezzo lo trovava dalla riga di commessa, che qui sopra si toglie.
-- Da qui tutte e due scrivono sul carico il prezzo netto della riga d'ordine, se c'è.
-- Non diventa un prezzo certo: `ddt_prezzo_stock` guarda la riga della bolla, quindi la scheda resta
-- «da definire», i prelievi restano provvisori e la fattura rimette il costo vero su tutto.
--
-- I movimenti già registrati non si toccano: sono dati delle aziende e si correggono a parte.
do $carico$
declare
 passo record; f regprocedure; prima record; dopo record; definizione text; nuova text; i int; numero text;
begin
 for passo in select * from (values
   ('public.ddt_conferma_consegna(uuid,uuid,jsonb)', '(uuid,uuid,jsonb)',
    array[$v$auth.uid(),null,null,r.prezzo_unitario,'DDT '||d.numero_ddt)$v$],
    array[$n$auth.uid(),case when segno=1 and pi.id is not null then (select o.id from public.orders o where o.id=po.order_id and o.company_id=d.company_id and o.deleted_at is null) end,null,coalesce(r.prezzo_unitario,case when segno=1 and pi.id is not null and not coalesce(pi.price_pending,false) and pi.quantity>0 and pi.line_total>0 then round(pi.line_total/pi.quantity,4) end),'DDT '||d.numero_ddt)$n$]),
   ('public.receive_from_oda_via_scans(uuid,uuid,jsonb,text,uuid)', '(uuid,uuid,jsonb,text,uuid)',
    array[$v$INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost)$v$,
          $v$c,p_warehouse_id,CASE WHEN linked IS NOT NULL THEN (item.line_total/nullif(item.quantity,0)) ELSE s.unit_cost END) RETURNING id INTO v_movimento$v$],
    array[$n$INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost,order_id)$n$,
          $n$c,p_warehouse_id,CASE WHEN linked IS NOT NULL THEN (item.line_total/nullif(item.quantity,0)) ELSE s.unit_cost END,CASE WHEN linked IS NOT NULL THEN (SELECT o.id FROM public.orders o WHERE o.id=po.order_id AND o.company_id=c AND o.deleted_at IS NULL) END) RETURNING id INTO v_movimento$n$]),
   ('public.oda_registra_arrivo(uuid,jsonb,text,date,uuid,text,text,uuid)', '(uuid,jsonb,text,date,uuid,text,text,uuid)',
    array[$v$            order_id, order_item_id
          ) VALUES ($v$,
          $v$v_order_id, v_order_item_id
$v$],
    array[$n$            order_id, order_item_id, unit_cost
          ) VALUES ($n$,
          $n$v_order_id, NULL, -- senza riga: è così che i conti riconoscono la merce già pagata con l'ordine
            (SELECT round(i.line_total / i.quantity, 4) FROM public.purchase_order_items i JOIN public.warehouse_stock s ON s.id = v_stock_item_id
              WHERE i.id = v_item_id AND NOT coalesce(i.price_pending, false) AND i.quantity > 0 AND i.line_total > 0
                AND public.unita_confrontabile(i.unit_of_measure) = public.unita_confrontabile(s.unita_misura))
$n$])
  ) t(pubblica, argomenti, vecchi, nuovi)
 loop
  -- Il numero delle copie private è l'oid del database di origine: dopo un ripristino la funzione
  -- pubblica ne ha un altro, e quello giusto resta scritto nel suo corpo (come in 20291213145400).
  numero := (select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text)
             from pg_catalog.pg_proc w where w.oid = to_regprocedure(passo.pubblica));
  foreach f in array array[
    to_regprocedure('private.commercial_raw_rpc_'||numero||passo.argomenti),
    to_regprocedure('private.commercial_rls_rpc_'||numero||passo.argomenti)] loop
   if f is null then raise exception 'Registrazione dell''arrivo mancante: %', passo.pubblica using errcode = '55000'; end if;
   select * into strict prima from pg_proc where oid = f;
   definizione := pg_get_functiondef(f);
   nuova := definizione;
   for i in 1..cardinality(passo.vecchi) loop
    if position(passo.nuovi[i] in nuova) > 0 then continue; end if;  -- già fatta
    if cardinality(string_to_array(nuova, passo.vecchi[i])) <> 2 then
     raise exception 'Carico di magazzino non riconosciuto in %', f using errcode = '55000';
    end if;
    nuova := replace(nuova, passo.vecchi[i], passo.nuovi[i]);
   end loop;
   if nuova = definizione then continue; end if;
   execute nuova;
   select * into strict dopo from pg_proc where oid = f;
   if row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
      is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
   then raise exception 'Contratto di % alterato', f using errcode = '55000'; end if;
  end loop;
  -- Il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo corretto
  -- (come in 20300120173000): se restasse quello vecchio, un domani la correzione sparirebbe in silenzio.
  if to_regclass('private.commercial_rpc_versions') is not null then
   select w.prosrc into strict nuova from pg_catalog.pg_proc w
    where w.oid = to_regprocedure('private.commercial_raw_rpc_'||numero||passo.argomenti);
   update private.commercial_rpc_versions v
      set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12)
          || nuova || E'$function$\n'
    where v.signature = replace(passo.pubblica, 'public.', '')
      and strpos(v.original_definition, 'AS $function$') > 0 and strpos(v.original_definition, nuova) = 0;
  end if;
 end loop;
end $carico$;
