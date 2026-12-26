-- Finite fiscal callback closure; no factory/legacy resolver changes and no
-- public/raw grant. Native ledger sums, source graphs and idempotence stay exact.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_payments_legacy_source(c uuid,ids uuid[],a text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE id uuid;found_source boolean:=false;
BEGIN
 IF coalesce((public.authorization_payments_context()->c::text->a->>'granted')::boolean,false) THEN
  PERFORM public.authorization_payments_write_check(c,a);
  IF cardinality(ids) NOT BETWEEN 1 AND 2 THEN RAISE EXCEPTION 'Payment source unavailable' USING ERRCODE='42501';END IF;
  FOREACH id IN ARRAY ids LOOP
   IF public.authorization_payments_source(c,'fiscal',id) OR(a='can_manage_payments.3'AND public.authorization_payments_source(c,'native_receipt',id))THEN found_source:=true;
   ELSE RAISE EXCEPTION 'Payment source unavailable' USING ERRCODE='42501';END IF;
  END LOOP;
  IF NOT found_source THEN RAISE EXCEPTION 'Payment source unavailable' USING ERRCODE='42501';END IF;
 ELSE PERFORM private.fattura_incasso_ambito_legacy(c,ids);END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_payments_legacy_source(uuid,uuid[],text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_payments_legacy_source(uuid,uuid[],text) TO eic_payments_executor;
DO $fiscal_callbacks$
DECLARE spec record;target regprocedure;row_before pg_proc%rowtype;definition text;signature regprocedure;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
 ('private.fattura_ledger_registra(uuid,uuid,text,numeric,jsonb)','16da771f856788f2148170d0ea1060fc','authorization_payments_ledger_record_native',true),
 ('public.scadenze_documento_storna(uuid,uuid,numeric,uuid,uuid)','2bf3c0239e147e025f437c95731ca7e8','authorization_payments_due_reverse_native',true),
 ('public.recupera_incasso_pendente(uuid,uuid,uuid)','b11dbfe165841392f205dbd9a5226e96','authorization_payments_recover_native',true),
 ('public.recupera_incasso_importato_pendente(uuid,uuid,uuid)','79a830582955364a3d69a60ce9adb554','authorization_payments_recover_imported_native',false)
 )s(original,hash,new_name,definer) LOOP
  target:=spec.original::regprocedure;SELECT * INTO STRICT row_before FROM pg_proc WHERE oid=target;
  IF md5(row_before.prosrc)<>spec.hash OR row_before.prosecdef IS DISTINCT FROM spec.definer THEN RAISE EXCEPTION 'Payment fiscal callback drift:% (%)',target,md5(row_before.prosrc)USING ERRCODE='55000';END IF;
  definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);
  definition:=replace(definition,'public.documento_stornato_totale(','private.authorization_ledger_credit_native(');
  IF spec.new_name LIKE 'authorization_payments_recover%' THEN
   definition:=replace(definition,'public.puo_incassare_fatture(p_company)','public.authorization_payments_effective(p_company,''can_manage_payments.1'')');
   definition:=replace(definition,'private.incasso_importato_ricevuta(','private.authorization_payments_imported_receipt_native(');
   definition:=regexp_replace(definition,'\m(begin)\M','\1'||E'\n PERFORM public.authorization_payments_write_check(p_company,''can_manage_payments.1'');\n','i');
   -- Existing public recovery also respects revocation before exposing a
   -- receipt/tombstone; no positive authority is added to that original API.
   EXECUTE regexp_replace(pg_get_functiondef(target),'\m(begin)\M','\1'||E'\n PERFORM public.authorization_payments_write_check(p_company,''can_manage_payments.1'');\n','i');
   IF(to_jsonb((SELECT p FROM pg_proc p WHERE oid=target))-'prosrc')IS DISTINCT FROM(to_jsonb(row_before)-'prosrc')THEN RAISE EXCEPTION 'Native payment recovery metadata changed' USING ERRCODE='55000';END IF;
  END IF;
  EXECUTE definition;signature:=to_regprocedure('private.'||spec.new_name||'('||oidvectortypes(row_before.proargtypes)||')');
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO eic_payments_executor',signature);
 END LOOP;
END $fiscal_callbacks$;
COMMIT;
