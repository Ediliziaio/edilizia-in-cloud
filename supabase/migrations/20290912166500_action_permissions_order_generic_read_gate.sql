-- Denying the order workspace also denies its generic economic readers.
-- Native source/ancestor predicates remain usable by separately authorized
-- ledger, invoice and payment commands. No source helper is rewritten.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Forma verificata dei rami nativi dopo 20290823151000_ristretti_ufficio_passaggi_interni (main,
-- in produzione dal 07/12/2026): nei rami ristretti le chiamate agli aiuti chiusi sono diventate
-- private.<aiuto>( e, per le funzioni senza dati di vendita, l'ingresso manda i ristretti al corpo
-- ufficiale. Queste funzioni riportano un sorgente alla forma già verificata: le impronte restano
-- quelle riviste e un cambiamento vero ferma ancora la migrazione. Solo proprietario, nessun GRANT;
-- identiche in ogni migrazione che le usa (CREATE OR REPLACE).
-- Corpo: le chiamate senza prefisso di schema (public.x( / private.x( / x( sono la stessa forma).
CREATE OR REPLACE FUNCTION private.authorization_native_unqualified(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(_source,'(public|private)\.([a-z_][a-z0-9_]*)\(','\2(','g')
$function$;
-- Un ramo della funzione _entry vale come verificato se ha una delle impronte riviste, oppure
-- se è il ramo ristretto e coincide, a meno del prefisso delle chiamate, con il corpo ufficiale
-- della stessa funzione che ha una delle impronte riviste. Nient'altro passa.
CREATE OR REPLACE FUNCTION private.authorization_native_branch_reviewed(_routine oid,_entry oid,_hashes text[])
RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path=''
AS $function$
 SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc r WHERE r.oid=_routine AND md5(r.prosrc)=ANY(_hashes))
  OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc i
   JOIN pg_catalog.pg_proc w ON w.pronamespace='private'::regnamespace AND w.proname='commercial_raw_rpc_'||_entry::text
    AND w.proargtypes=i.proargtypes AND w.prosecdef AND md5(w.prosrc)=ANY(_hashes)
   WHERE i.oid=_routine AND i.pronamespace='private'::regnamespace AND i.proname='commercial_rls_rpc_'||_entry::text AND NOT i.prosecdef
    AND private.authorization_native_unqualified(i.prosrc)=private.authorization_native_unqualified(w.prosrc))
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_unqualified(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_branch_reviewed(oid,oid,text[]) FROM PUBLIC,anon,authenticated,service_role;
DO $economic_gateway$
DECLARE entry_oid oid:='public.economia_commesse(uuid[])'::regprocedure;item record;changed text;clones integer;counted integer:=0;
 anchor text:='private.office_visible_order(b.id)';
 gate text:='coalesce((((SELECT public.authorization_orders_read_context())->b.company_id::text)->>''allowed'')::boolean,true)';
BEGIN
 SELECT count(*) INTO clones FROM pg_proc p WHERE p.pronamespace='private'::regnamespace
  AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text]);
 IF clones NOT IN(0,2) THEN RAISE EXCEPTION 'Rami del lettore economico commesse incompleti.';END IF;
 FOR item IN SELECT p.oid,p.prosrc,p.prosecdef,pg_get_functiondef(p.oid) AS definition FROM pg_proc p
  WHERE(p.oid=entry_oid AND clones=0) OR(p.pronamespace='private'::regnamespace
   AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text]))
  -- Prima il ramo ristretto: si confronta col corpo ufficiale ancora intatto.
  ORDER BY p.proname DESC LOOP
  IF NOT private.authorization_native_branch_reviewed(item.oid,entry_oid,ARRAY['da4edfb04717b400bf58e65071f1007f'])
   OR(length(item.prosrc)-length(replace(item.prosrc,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'Sorgente del lettore economico commesse cambiata.';END IF;
  changed:=replace(item.prosrc,anchor,anchor||' AND '||gate);
  EXECUTE replace(item.definition,item.prosrc,changed);counted:=counted+1;
 END LOOP;
 IF counted<>(CASE WHEN clones=0 THEN 1 ELSE 2 END) THEN RAISE EXCEPTION 'Rami del lettore economico commesse non verificati.';END IF;
END $economic_gateway$;

DO $economic_projection$
DECLARE item record;changed text;normal text;cost_name text;cover_name text;
 saved_path text := current_setting('search_path');
 anchor text:='private.office_visible_order(b.id)';
 wide text:='(b.company_id=(select private.azienda_commesse_tutte_visibili()) or private.office_visible_order(b.id))';
 gate text:='coalesce((((SELECT public.authorization_orders_read_context())->b.company_id::text)->>''allowed'')::boolean,true)';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO item FROM pg_proc p
 WHERE p.oid='private.office_order_economics_projection()'::regprocedure AND p.prosecdef AND p.proretset;
 -- The native installer builds the SELECT from ordered physical columns.
 -- Its deparser/column-order fingerprint is not a stable text contract;
 -- the single existing scope predicate is the complete replacement boundary.
 IF item.prosrc IS NULL OR(length(item.prosrc)-length(replace(item.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Sorgente della proiezione economica commesse cambiata.';END IF;
 IF position('from private.office_order_economics_base b' in item.prosrc)=0 THEN
  -- 20290807110000 inlines the reviewed native base, binding its two
  -- internal marginality calls to owner-only native implementations. Reuse
  -- that migration's exact normalized output fingerprint, never its OIDs.
  SELECT format('private.commercial_raw_rpc_%s',oid) INTO cost_name FROM pg_proc WHERE oid=to_regprocedure('public.marginalita_costo_oda(uuid)');
  SELECT format('private.commercial_raw_rpc_%s',oid) INTO cover_name FROM pg_proc WHERE oid=to_regprocedure('public.oda_copertura_righe(uuid)');
  normal:=replace(replace(item.prosrc,cost_name,'private.commercial_raw_rpc_COST_BIND'),cover_name,'private.commercial_raw_rpc_COVER_BIND');
  -- Dopo 20291224210000 il riparto viene ricavato dalla vista canonica.
  -- Verifica congiunta di vista e corpo completo confrontati con una
  -- installazione cronologica indipendente. Nessuna sostituzione del riparto.
  IF position('private.ce_quote_attive(' in normal)>0 THEN
   PERFORM set_config('search_path','',true);
   -- Ogni proiezione è ammessa solo con la propria vista. La seconda coppia
   -- include resi a prezzo certo e prelievi eccedenti (20300125090200).
   -- Il corpo esterno e i due riferimenti privati restano quelli nativi.
   IF NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('6eaf6ccace1bb7a24b16801e45cd33c2df76b511edd4cfc2c214f42325e8e6b4',
       '3708ac87c89a43f9de372f6de3698b21d2254250bda2e584fd615acfb894f22b'),
      ('a4cc66f86b89c8e0b6f9e37f7d515732938d702ea2ae4fb647460107d0eb4c45',
       'a6462386c27bbac22c30af14a116d7cb59c61cf432c202176a017763e0fa8550'),
      -- Ore e rate lette una volta sola (20300130100600, in produzione dal 25/12/2026): stesso filtro, stessa vista di sopra.
      ('54b44dd64e59a98f12725249d795b989a64965a2b7137514b87a436d26f366c9',
       'a6462386c27bbac22c30af14a116d7cb59c61cf432c202176a017763e0fa8550')
    ) reviewed(projection_hash,view_hash)
    WHERE reviewed.projection_hash = encode(sha256(convert_to(normal,'UTF8')),'hex')
      AND reviewed.view_hash = encode(sha256(convert_to(pg_get_viewdef('private.office_order_economics_base'::regclass,true),'UTF8')),'hex')
   ) THEN
    RAISE EXCEPTION 'Vista o proiezione delle quote attive cambiata.';
   END IF;
   PERFORM set_config('search_path',saved_path,true);
  ELSIF md5(normal) IS DISTINCT FROM '5e527c85e52a7a15fa31bc8986ade943' THEN
   RAISE EXCEPTION 'Sorgente espansa della proiezione economica commesse cambiata.';END IF;
 END IF;
 -- Dopo 20300130100600 la visibilità è «(tutta l'azienda OR questa commessa)»: il divieto va FUORI dalla
 -- parentesi, altrimenti chi vede tutte le commesse lo scavalcherebbe.
 IF position(wide in item.prosrc)>0 THEN anchor:=wide;
 ELSIF position('azienda_commesse_tutte_visibili' in item.prosrc)>0 THEN
  RAISE EXCEPTION 'Visibilità della proiezione economica commesse cambiata.';END IF;
 changed:=replace(item.prosrc,anchor,anchor||' AND '||gate);
 EXECUTE replace(item.definition,item.prosrc,changed);
END $economic_projection$;
COMMIT;
