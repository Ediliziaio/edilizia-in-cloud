-- An explicit consultation denial also fences inherited header writes. This
-- does not affect a legacy policy without overrides, nor independent creation.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $dependency$
DECLARE original record;patched text;
 anchor text:=$anchor$_snapshot->'companies'->_company::text->'policy'->'actions'->_action->>'decision'='allow'$anchor$;
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
 WHERE p.oid='private.authorization_order_allowed(jsonb,uuid,text)'::regprocedure AND p.prosecdef;
 IF md5(original.prosrc) IS DISTINCT FROM '855b3514e3d7ba0b33cb933e2e63df99'
  OR (length(original.prosrc)-length(replace(original.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Decisione delle operazioni commessa cambiata.';END IF;
 patched:=replace(original.prosrc,anchor,
  $read$_snapshot->'companies'->_company::text->'policy'->'actions'->'can_view_orders.1'->>'decision'='deny' OR $read$||anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
END $dependency$;

-- Selecting a custom pipeline needs the native follow-up writer as well as
-- effective header editing. Reject that unsupported choice before INSERT.
DO $initial_pipeline$
DECLARE original record;patched text;
 anchor text:=' IF _data->>''workflow_kind'' IS NOT NULL';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
 WHERE p.oid='private.authorization_orders_assert_create(uuid,jsonb)'::regprocedure AND p.prosecdef;
 IF md5(original.prosrc) IS DISTINCT FROM '150dea5b315d3fe892850dfbca049d60'
  OR (length(original.prosrc)-length(replace(original.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Verifica della creazione commessa cambiata.';END IF;
 patched:=replace(original.prosrc,anchor,$guard$
 IF (_company='f2a16dd8-36c3-4d92-8d78-267d6374dcb5'::uuid
   OR(nullif(_data->>'initial_pipeline_id','') IS NOT NULL AND _data->>'initial_pipeline_id'<>'principale'))
  AND(public.has_permission_for_company(actor,'can_edit_orders',_company) IS NOT TRUE
   OR NOT private.authorization_order_allowed(snapshot,_company,'can_view_orders.3')) THEN
  RAISE EXCEPTION 'Le pipeline personalizzate richiedono anche il permesso di gestire la commessa.' USING ERRCODE='42501';END IF;
$guard$||anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
END $initial_pipeline$;
COMMIT;
