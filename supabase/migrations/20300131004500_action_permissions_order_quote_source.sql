-- Independent creation cannot discover a private quote by guessing its id.
-- Preserve the original native edit-order source capability for inherited
-- users; otherwise require the existing quote consultation permission too.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $source$
DECLARE original record;patched text;
 anchor text:=' IF private.commercial_rpc_restricted(_company,ARRAY[_quote])';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
  WHERE p.oid='private.authorization_orders_assert_quote(uuid,uuid,jsonb,jsonb)'::regprocedure AND p.prosecdef;
 IF md5(original.prosrc) IS DISTINCT FROM 'f1cc07eeac75c02cb6ce4c55de655130'
  OR (length(original.prosrc)-length(replace(original.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Verifica della fonte del preventivo cambiata.';END IF;
 patched:=replace(original.prosrc,anchor,
  ' IF public.has_permission_for_company(auth.uid(),''can_edit_orders'',_company) IS NOT TRUE'||chr(10)||
  '  AND public.has_permission_for_company(auth.uid(),''can_view_preventivi'',_company) IS NOT TRUE THEN'||chr(10)||
  '  RAISE EXCEPTION ''Preventivo non disponibile per questa azienda.'' USING ERRCODE=''42501'';END IF;'||chr(10)||anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
END $source$;
COMMIT;
