begin;
set local lock_timeout='3s';
set local statement_timeout='60s';

-- Conferma della consegna in commessa: «crea materiale» riusa il materiale uguale arrivato con
-- un'altra bolla (07/12/2026, docs/piano-magazzino-bolla-fattura.md, L1). Gemella di 20290820200000,
-- che fa lo stesso per il magazzino.
--
-- ddt_conferma_consegna, con crea_articolo per il cantiere, creava un materiale per ogni RIGA di bolla
-- (on conflict su order_id + ddt_riga_origine_id). La proposta dell'app evita i doppioni dentro una
-- bolla, non fra bolle diverse: con la conferma in blocco, cinque bolle di calcestruzzo sulla stessa
-- commessa davano cinque materiali uguali. Simulato il 07/12/2026 sulle bolle aperte vere di sette
-- aziende (in transazione annullata): 11 gruppi di materiali doppi in commessa.
--
-- Ora, sotto un lucchetto di transazione per commessa:
--   1. la riga che ha già il suo materiale (seconda conferma parziale) usa quello, come prima;
--   2. altrimenti si cerca un materiale NATO DA UNA BOLLA (ddt_riga_origine_id valorizzato) nella stessa
--      commessa, con la stessa unità, e lo stesso codice o lo stesso nome con codice compatibile.
--      I materiali pianificati (preventivo, computo) non si toccano: lì sceglie la persona;
--   3. se non c'è, si crea come prima.
-- Il messaggio di 20290820200000 sul codice già usato nomina anche il caso degli articoli a numeri di
-- serie, che diceva «altra unità o altro magazzino» e mandava a cercare la cosa sbagliata.
-- E un materiale nato da una bolla porta come quantità almeno il ricevuto, qualunque bolla l'abbia
-- creato (prima solo quella d'origine): altrimenti, riusato, risulterebbe ricevuto oltre il previsto.
do $materiale$
declare
 f regprocedure; prima record; dopo record; definizione text;
 vecchio text := $old$    insert into order_items(order_id,name,description,quantity,quantity_received,purchase_price,prezzo_da_definire,stock_item_id,supplier_id,product_code,unita_misura,status,origine_materiale,natura_riga,ddt_riga_origine_id,origini)
    values(v_order,r.descrizione,r.descrizione,0,0,r.prezzo_unitario,r.prezzo_unitario is null,null,d.supplier_id,r.codice_articolo,r.unita_misura,'in_cantiere','manuale','materiale',r.id,jsonb_build_array(jsonb_build_object('tipo','ddt','ddt_id',d.id)))
    on conflict(order_id,ddt_riga_origine_id) where ddt_riga_origine_id is not null do update set updated_at=now() returning * into oi;$old$;
 nuovo text := $new$    -- 07/12/2026: il materiale uguale arrivato con un'altra bolla è quello (20290820210000).
    perform pg_advisory_xact_lock(hashtextextended('ddt_crea_materiale|'||v_order::text,0));
    oi:=null;
    select i.* into oi from order_items i where i.order_id=v_order and i.ddt_riga_origine_id=r.id for update;
    if oi.id is null then
     select i.* into oi from order_items i
      where i.order_id=v_order and i.ddt_riga_origine_id is not null
        and public.ddt_unita(i.unita_misura)=v_unita
        and ((nullif(btrim(r.codice_articolo),'') is not null
              and upper(btrim(coalesce(i.product_code,'')))=upper(btrim(r.codice_articolo)))
          or (lower(btrim(i.name))=lower(btrim(r.descrizione))
              and (nullif(btrim(r.codice_articolo),'') is null
                   or upper(btrim(coalesce(i.product_code,'')))=upper(btrim(r.codice_articolo)))))
      order by i.created_at, i.id limit 1 for update;
    end if;
    if oi.id is null then
    insert into order_items(order_id,name,description,quantity,quantity_received,purchase_price,prezzo_da_definire,stock_item_id,supplier_id,product_code,unita_misura,status,origine_materiale,natura_riga,ddt_riga_origine_id,origini)
    values(v_order,r.descrizione,r.descrizione,0,0,r.prezzo_unitario,r.prezzo_unitario is null,null,d.supplier_id,r.codice_articolo,r.unita_misura,'in_cantiere','manuale','materiale',r.id,jsonb_build_array(jsonb_build_object('tipo','ddt','ddt_id',d.id)))
    on conflict(order_id,ddt_riga_origine_id) where ddt_riga_origine_id is not null do update set updated_at=now() returning * into oi;
    end if;$new$;
 vecchia_q text := $old$update order_items set quantity=case when ddt_riga_origine_id=r.id then greatest($old$;
 nuova_q text := $new$update order_items set quantity=case when ddt_riga_origine_id is not null then greatest($new$;
 vecchio_msg text := $old$(altra unità o altro magazzino)$old$;
 nuovo_msg text := $new$(altra unità, altro magazzino o a numeri di serie)$new$;
begin
 -- Le copie si cercano nel catalogo, non per nome (07/12/2026): il numero in
 -- `commercial_raw_rpc_1162442` è l'OID di QUESTO database e in una ricostruzione
 -- da zero non esiste — `to_regprocedure` tornava NULL e l'eccezione fermava la
 -- replica (CI «Complete offline database reconstruction» e Supabase Preview).
 -- Si prendono le copie che contengono ancora il testo da sostituire; se non ce
 -- n'è nessuna — già corrette, o non ancora create qui — non si fa niente.
 for f in
   select p.oid::regprocedure
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'
      and position(vecchio in p.prosrc) > 0
      and position('20290820210000' in p.prosrc) = 0
    order by p.proname
 loop
  select * into strict prima from pg_proc where oid=f;
  definizione := pg_get_functiondef(f);
  if cardinality(string_to_array(definizione, vecchio))<>2 then
   raise exception 'Creazione materiale non riconosciuta in %', f using errcode='55000';
  end if;
  if cardinality(string_to_array(definizione, vecchia_q))<>2 then
   raise exception 'Quantità del materiale non riconosciuta in %', f using errcode='55000';
  end if;
  if cardinality(string_to_array(definizione, vecchio_msg))<>2 then
   raise exception 'Messaggio del codice già usato non riconosciuto in %', f using errcode='55000';
  end if;
  execute replace(replace(replace(definizione, vecchio, nuovo), vecchia_q, nuova_q), vecchio_msg, nuovo_msg);
  select * into strict dopo from pg_proc where oid=f;
  if position('20290820210000' in dopo.prosrc)=0 then raise exception 'Correzione non applicata a %', f using errcode='55000'; end if;
  if row(prima.proowner,prima.proacl,prima.proconfig,prima.prosecdef,prima.proargtypes,prima.prorettype,prima.prolang,prima.provolatile)
     is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.proargtypes,dopo.prorettype,dopo.prolang,dopo.provolatile)
  then raise exception 'Contratto di % alterato', f using errcode='55000'; end if;
 end loop;
end $materiale$;
commit;
