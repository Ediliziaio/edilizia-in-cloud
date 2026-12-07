begin;
set local lock_timeout='3s';
set local statement_timeout='60s';

-- Conferma della consegna in magazzino: «crea articolo» riusa l'articolo uguale (07/12/2026,
-- docs/piano-magazzino-bolla-fattura.md, L1).
--
-- ddt_conferma_consegna, con crea_articolo per il magazzino, faceva sempre un INSERT in
-- warehouse_stock. In commessa il doppione era già impossibile (on conflict su ddt_riga_origine_id);
-- in magazzino no: due bolle con lo stesso materiale nuovo, due persone che confermano insieme, o
-- l'app installata con la versione vecchia della proposta, creavano due articoli uguali.
-- La proposta del client lo evita da sé (propostaConferma, «nuovo_ripetuto»), ma la difesa vera sta
-- qui. Prima di creare, sotto un lucchetto di transazione per azienda (due conferme in parallelo non
-- creano entrambe), si cerca, nello stesso magazzino, con la stessa unità e non a matricola:
--   1. l'articolo con lo stesso codice (interno o barcode), come fa la proposta (articoloCerto);
--   2. l'articolo con lo stesso nome e codice compatibile (senza codice, o lo stesso).
-- Se il codice della riga è già di un altro articolo dell'azienda che non si può usare, si dice
-- quale è il problema: prima finiva in «duplicate key» (idx_warehouse_stock_internal_code_company,
-- un codice interno per azienda). Misurato il 07/12/2026: 9 righe aperte su 114 con codice avevano
-- un codice già usato, 4 con un nome diverso.
--
-- Si sostituisce soltanto l'INSERT, nelle due copie della funzione (quella da proprietario e quella
-- coi permessi dell'utente), conservandone proprietario, permessi e impostazioni.
do $articolo$
declare
 f regprocedure; prima record; dopo record; definizione text;
 vecchio text := $old$    insert into warehouse_stock(company_id,warehouse_id,name,quantity,unit_cost,prezzo_da_definire,supplier_id,internal_code,unita_misura)
    values(d.company_id,v_wh,r.descrizione,0,coalesce(r.prezzo_unitario,0),r.prezzo_unitario is null,d.supplier_id,r.codice_articolo,r.unita_misura) returning * into ws;$old$;
 nuovo text := $new$    -- 07/12/2026: se l'articolo c'è già, si usa quello (20290820200000).
    perform pg_advisory_xact_lock(hashtextextended('ddt_crea_articolo|'||d.company_id::text,0));
    ws:=null;
    if nullif(btrim(r.codice_articolo),'') is not null then
     select s.* into ws from warehouse_stock s
      where s.company_id=d.company_id and s.warehouse_id=v_wh
        and (upper(btrim(coalesce(s.internal_code,'')))=upper(btrim(r.codice_articolo))
             or upper(btrim(coalesce(s.barcode,'')))=upper(btrim(r.codice_articolo)))
        and public.ddt_unita(s.unita_misura)=v_unita and coalesce(s.tracking_mode,'')<>'serialized'
      order by s.created_at, s.id limit 1 for update;
    end if;
    if ws.id is null then
     select s.* into ws from warehouse_stock s
      where s.company_id=d.company_id and s.warehouse_id=v_wh
        and lower(btrim(s.name))=lower(btrim(r.descrizione))
        and public.ddt_unita(s.unita_misura)=v_unita and coalesce(s.tracking_mode,'')<>'serialized'
        and (nullif(btrim(r.codice_articolo),'') is null
             or upper(btrim(coalesce(s.internal_code,'')))=upper(btrim(r.codice_articolo))
             or upper(btrim(coalesce(s.barcode,'')))=upper(btrim(r.codice_articolo)))
      order by s.created_at, s.id limit 1 for update;
    end if;
    if ws.id is null then
     if exists(select 1 from warehouse_stock s where s.company_id=d.company_id
               and (s.internal_code=r.codice_articolo or s.barcode=r.codice_articolo)) then
      raise exception 'Il codice % è già di un altro articolo di magazzino (altra unità o altro magazzino): scegli l’articolo invece di crearne uno nuovo', r.codice_articolo using errcode='P0001';
     end if;
    insert into warehouse_stock(company_id,warehouse_id,name,quantity,unit_cost,prezzo_da_definire,supplier_id,internal_code,unita_misura)
    values(d.company_id,v_wh,r.descrizione,0,coalesce(r.prezzo_unitario,0),r.prezzo_unitario is null,d.supplier_id,r.codice_articolo,r.unita_misura) returning * into ws;
    end if;$new$;
begin
 -- Le copie si cercano nel catalogo, non per nome (07/12/2026). Il numero in
 -- `commercial_raw_rpc_1162442` è l'OID di QUESTO database: in una ricostruzione
 -- da zero non esiste, `to_regprocedure` torna NULL e l'eccezione qui sotto
 -- fermava la replica — il CI «Complete offline database reconstruction» si è
 -- fermato su questo file, e con esso ogni PR aperto. Stesso difetto di
 -- 20290818100000/110000, corretto da 20290818120000.
 -- Si prendono le copie che hanno ancora l'INSERT vecchio e non portano il
 -- marcatore. Se non ce n'è nessuna — già corrette, oppure non ancora create in
 -- questo punto della replica — non si fa niente e non si alza un'eccezione:
 -- fermare la ricostruzione è peggio del difetto che si sta correggendo.
 for f in
   select p.oid::regprocedure
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'
      and position(vecchio in p.prosrc) > 0
      and position('20290820200000' in p.prosrc) = 0
    order by p.proname
 loop
  select * into strict prima from pg_proc where oid=f;
  definizione := pg_get_functiondef(f);
  if cardinality(string_to_array(definizione, vecchio))<>2 then
   raise exception 'Creazione articolo non riconosciuta in %', f using errcode='55000';
  end if;
  execute replace(definizione, vecchio, nuovo);
  select * into strict dopo from pg_proc where oid=f;
  if position('20290820200000' in dopo.prosrc)=0 then raise exception 'Correzione non applicata a %', f using errcode='55000'; end if;
  if row(prima.proowner,prima.proacl,prima.proconfig,prima.prosecdef,prima.proargtypes,prima.prorettype,prima.prolang,prima.provolatile)
     is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.proargtypes,dopo.prorettype,dopo.prolang,dopo.provolatile)
  then raise exception 'Contratto di % alterato', f using errcode='55000'; end if;
 end loop;
end $articolo$;
commit;
