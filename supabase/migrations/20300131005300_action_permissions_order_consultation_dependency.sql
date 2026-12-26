-- A new positive edit/closure/customer/assignment/trash capability needs the
-- consultation capability of the same company/resource. Creation remains
-- independent. Inherited rights and their no-snapshot fast path are unchanged.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $dependency$
DECLARE original record;patched text;
 anchor text:=' RETURN public.authorization_allowed(_snapshot,_action,_company,native,domain,true);';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
 WHERE p.oid='private.authorization_order_allowed(jsonb,uuid,text)'::regprocedure AND p.prosecdef;
 IF md5(original.prosrc) IS DISTINCT FROM '12a21085ee0ca5f4ea60b03d6614ed7a'
  OR (length(original.prosrc)-length(replace(original.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Decisione delle operazioni commessa cambiata.';END IF;
 patched:=replace(original.prosrc,anchor,$guard$
 IF _action IN('can_view_orders.3','can_view_orders.4','can_view_orders.5','can_view_orders.6','can_delete_orders.1')
  AND(_snapshot->'companies'->_company::text->'policy'->'actions'->_action->>'decision'='allow'
   OR(_action IN('can_view_orders.4','can_view_orders.5','can_view_orders.6')
    AND coalesce(_snapshot->'companies'->_company::text->'policy'->'actions'->_action->>'decision','inherit')='inherit'
    AND _snapshot->'companies'->_company::text->'policy'->'actions'->'can_view_orders.3'->>'decision'='allow'))
  AND NOT private.authorization_order_allowed(_snapshot,_company,'can_view_orders.1') THEN RETURN false;END IF;
$guard$||anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
END $dependency$;
COMMIT;
