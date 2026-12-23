-- La merce dell'ordine uscita sulla sua riga non copre anche un altro prelievo (23/12/2026).
--
-- Un ordine d'acquisto è costo della commessa per intero, e il prelievo della stessa merce non si
-- ripete: dai prelievi si toglie quello che è entrato con un carico della commessa senza riga
-- (20281019360000). Quel conto però guardava solo i prelievi senza riga, e dava per disponibile tutto
-- il carico anche quando la merce era già uscita sulla riga coperta dall'ordine:
--   ordine 30 mq a 20 € (600 €), 30 entrati, 30 usciti sulla riga, altri 10 presi dalla scorta senza
--   riga → costi 600 € invece di 800 €: i 10 mq della scorta non li pagava nessuno.
-- Da 20300117090000 ogni arrivo porta la commessa, quindi il caso diventa frequente.
--
-- Da qui, per ogni articolo di magazzino, si toglie dai prelievi quello che dell'ordine resta davvero:
--   entrato  = carichi iniziali della commessa senza riga, o su una riga coperta da un ordine;
--   uscito   = scarichi sulle righe coperte, meno le quote passate a un'altra riga («Divisione tra le
--              fasi»). Un vero rientro dal cantiere non si toglie: riduce già il costo dell'ordine.
--   coperto  = entrato − uscito, mai sotto zero e mai più dei prelievi.
--
-- La regola gemella a schermo è senzaMerceGiaOrdinata() in src/lib/orders/economiaFasi.ts.
-- La formula sta in tre posti uguali: la vista di base e le due funzioni che la contengono parola per
-- parola. Si cambiano insieme, o la prossima migrazione non le riconosce più.
-- Nessun movimento, prezzo o documento viene riscritto. Rieseguibile.
do $prelievi$
declare
  percorso text := current_setting('search_path');
  attesa text := current_setting('lock_timeout');
  target regclass := 'private.office_order_economics_base'::regclass;
  api regprocedure;
  lettore regprocedure;
  prima text;
  dopo text;
  sorgente text;
  chiamata text;
  copia text;
  i int;
  -- Il segno che la vista è già quella nuova.
  segno constant text := 'WHEN cov.order_item_id IS NOT NULL THEN 0::numeric';
  -- Costo e quantità dei prelievi: le righe coperte non contano (il costo è nell'ordine).
  -- Merce dell'ordine: le righe coperte dicono quanta ne è già uscita.
  cerca constant text[] := array[
    $a$(WHEN wm\.movement_type = 'scarico'::text THEN wm\.quantity \* COALESCE\(wm\.unit_cost, 0::numeric\))$a$,
    $b$(WHEN wm\.movement_type = 'scarico'::text THEN wm\.quantity\s+WHEN wm\.movement_type = 'carico'::text AND wm\.rientro_commessa THEN - wm\.quantity)$b$,
    $c$(WHEN wm\.movement_type = 'carico'::text AND NOT COALESCE\(wm\.rientro_commessa, false\) AND wm\.order_item_id IS NULL THEN wm\.quantity)$c$,
    $d$ AND cov\.order_item_id IS NULL(\s+GROUP BY wm\.stock_item_id\) u\))$d$];
  metti constant text[] := array[
    $a$WHEN cov.order_item_id IS NOT NULL THEN 0::numeric \1$a$,
    $b$WHEN cov.order_item_id IS NOT NULL THEN 0::numeric \1$b$,
    $c$WHEN cov.order_item_id IS NOT NULL THEN
        CASE
          WHEN wm.movement_type = 'scarico'::text THEN - wm.quantity
          WHEN wm.movement_type = 'carico'::text AND (NOT COALESCE(wm.rientro_commessa, false) OR COALESCE(wm.notes, ''::text) LIKE 'Divisione tra le fasi:%') THEN wm.quantity
          ELSE 0::numeric
        END \1$c$,
    $d$\1$d$];
begin
  perform set_config('lock_timeout','3s',true);
  perform set_config('search_path','',true);
  if (select reloptions from pg_class where oid=target) is not null then
    raise exception 'Opzioni inattese su %',target;
  end if;
  prima := rtrim(pg_get_viewdef(target,true), E' ;\n\r\t');
  if strpos(prima,segno)=0 then
    dopo := prima;
    for i in 1..cardinality(cerca) loop
      if (select count(*) from regexp_matches(dopo,cerca[i],'g'))<>1 then
        raise exception 'Prelievi di magazzino inattesi in % (punto %)',target,i;
      end if;
      dopo := regexp_replace(dopo,cerca[i],metti[i]);
    end loop;
    execute 'create or replace view private.office_order_economics_base as ' || dopo;
  end if;
  -- La forma canonica che PostgreSQL ha salvato è quella che va dentro le due funzioni.
  dopo := rtrim(pg_get_viewdef(target,true), E' ;\n\r\t');
  foreach lettore in array array['public.oda_copertura_righe(uuid)'::regprocedure,
                                 'public.marginalita_costo_oda(uuid)'::regprocedure]
  loop
    -- Il numero della copia privata è quello del database di origine: lo dice il corpo della funzione.
    select 'public.' || p.proname || '(o.id)',
           format('private.commercial_raw_rpc_%s(o.id)', coalesce(substring(p.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), p.oid::text))
      into strict chiamata, copia from pg_proc p where p.oid=lettore;
    if strpos(prima,chiamata)=0 or strpos(dopo,chiamata)=0 then raise exception 'Lettore mancante %',lettore; end if;
    prima := replace(prima,chiamata,copia);
    dopo := replace(dopo,chiamata,copia);
  end loop;
  foreach api in array array['private.office_order_economics_projection()'::regprocedure,
                             'public.ordine_margine_valuta(uuid,text)'::regprocedure]
  loop
    select prosrc into strict sorgente from pg_proc where oid=api;
    if strpos(sorgente,dopo)>0 then continue; end if;
    if strpos(sorgente,prima)=0 then raise exception 'Definizione inattesa in %',api; end if;
    execute replace(pg_get_functiondef(api),sorgente,replace(sorgente,prima,dopo));
    if strpos((select prosrc from pg_proc where oid=api),dopo)=0 then raise exception 'Lettore non aggiornato %',api; end if;
  end loop;
  perform set_config('search_path',percorso,true);
  perform set_config('lock_timeout',attesa,true);
end
$prelievi$;
