-- A header grant does not authorize replacing child data or setting commission
-- terms. Native derived recalculation needs no bridge: its UPDATE changes only
-- commission_amount, outside the protected setter's triggering column list.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $native_children$
DECLARE original record;patched text;
 anchor text:=' PERFORM private.authorization_orders_lock(_company,actor);';
BEGIN
 SELECT p.*,pg_get_functiondef(p.oid) definition INTO original FROM pg_proc p
 WHERE p.oid='private.authorization_orders_assert_save(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure;
 IF NOT original.prosecdef OR original.prorettype<>'void'::regtype
  OR md5(original.prosrc)<>'55276a80479c6188ae8e4754633cfed2'
  OR cardinality(string_to_array(original.prosrc,anchor))<>2 THEN
  RAISE EXCEPTION 'Sorgente prerequisiti nativi della commessa cambiata.';END IF;
 patched:=replace(original.prosrc,anchor,$guard$
 IF (_rates IS NOT NULL OR _bonus IS NOT NULL OR _items IS NOT NULL OR _salesperson IS NOT NULL)
  AND public.has_permission_for_company(actor,'can_edit_orders',_company) IS NOT TRUE THEN
  RAISE EXCEPTION 'Materiali, rate e provvigioni richiedono anche il permesso nativo di gestire la commessa.' USING ERRCODE='42501';END IF;
$guard$||anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=original.oid AND p.prosrc=patched
  AND(to_jsonb(p)-'prosrc')=(to_jsonb(original)-ARRAY['prosrc','definition'])) THEN
  RAISE EXCEPTION 'Confine prerequisiti commessa cambiato.';END IF;
END $native_children$;
-- No callback, calculator, public/native legacy command, ACL or policy changes.
COMMIT;
