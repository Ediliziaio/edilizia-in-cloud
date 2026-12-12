-- Preserve the native retry acknowledgement for quick creation callers.
-- No creation permission or native business logic changes here.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $receipt$
DECLARE original record;patched text;
 old_receipt text:='RETURN jsonb_build_object(''company_id'',_company,''order_id'',created,''version'',actual_version,''success'',true);';
 new_receipt text:='RETURN jsonb_build_object(''company_id'',_company,''order_id'',created,''version'',actual_version,''success'',true,''already_created'',coalesce((result->>''gia_creata'')::boolean,false));';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original
 FROM pg_proc p WHERE p.oid='public.authorization_order_create(uuid,jsonb,jsonb,jsonb,jsonb)'::regprocedure AND p.prosecdef;
 IF original.prosrc IS NULL OR md5(original.prosrc)<>'aafd3465ad43be92140aad38c91faa7e'
  OR (length(original.prosrc)-length(replace(original.prosrc,old_receipt,'')))/length(old_receipt)<>1 THEN
  RAISE EXCEPTION 'Ricevuta della creazione commessa cambiata.';END IF;
 patched:=replace(original.prosrc,old_receipt,new_receipt);
 EXECUTE replace(original.definition,original.prosrc,patched);
END $receipt$;
COMMIT;
