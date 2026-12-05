-- Denying the order workspace also denies its generic economic readers.
-- Native source/ancestor predicates remain usable by separately authorized
-- ledger, invoice and payment commands. No source helper is rewritten.
BEGIN;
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
   AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text])) LOOP
  IF md5(item.prosrc)<>'da4edfb04717b400bf58e65071f1007f'
   OR(length(item.prosrc)-length(replace(item.prosrc,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'Sorgente del lettore economico commesse cambiata.';END IF;
  changed:=replace(item.prosrc,anchor,anchor||' AND '||gate);
  EXECUTE replace(item.definition,item.prosrc,changed);counted:=counted+1;
 END LOOP;
 IF counted<>(CASE WHEN clones=0 THEN 1 ELSE 2 END) THEN RAISE EXCEPTION 'Rami del lettore economico commesse non verificati.';END IF;
END $economic_gateway$;

DO $economic_projection$
DECLARE item record;changed text;
 anchor text:='private.office_visible_order(b.id)';
 gate text:='coalesce((((SELECT public.authorization_orders_read_context())->b.company_id::text)->>''allowed'')::boolean,true)';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO item FROM pg_proc p
 WHERE p.oid='private.office_order_economics_projection()'::regprocedure AND p.prosecdef AND p.proretset;
 -- The native installer builds the SELECT from ordered physical columns.
 -- Its deparser/column-order fingerprint is not a stable text contract;
 -- the single existing scope predicate is the complete replacement boundary.
 IF item.prosrc IS NULL OR position('from private.office_order_economics_base b' in item.prosrc)=0
  OR(length(item.prosrc)-length(replace(item.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Sorgente della proiezione economica commesse cambiata.';END IF;
 changed:=replace(item.prosrc,anchor,anchor||' AND '||gate);
 EXECUTE replace(item.definition,item.prosrc,changed);
END $economic_projection$;
COMMIT;
