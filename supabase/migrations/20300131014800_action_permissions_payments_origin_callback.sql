-- The native origin snapshot follows the same finite receipt authority as
-- its writer. Its locking, real INSERT proof and ambiguity checks stay native.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
DO $origin$
DECLARE signature regprocedure:='private.incasso_prima_nota_cattura()'::regprocedure;
 before_row pg_proc%rowtype;after_row pg_proc%rowtype;definition text;expected text;
 old text:='public.puo_incassare_fatture(new.company_id)';
BEGIN
 SELECT * INTO STRICT before_row FROM pg_proc WHERE oid=signature;
 IF md5(before_row.prosrc)<>'63c85a9958b7cbf2ac54f13cd0038a3c' OR NOT before_row.prosecdef
  OR cardinality(string_to_array(before_row.prosrc,old))<>2
 THEN RAISE EXCEPTION 'Payment origin native callback drift' USING ERRCODE='55000';END IF;
 expected:=replace(before_row.prosrc,old,'public.authorization_payments_effective(new.company_id,''can_manage_payments.1'')');
 definition:=replace(pg_get_functiondef(signature),before_row.prosrc,expected);EXECUTE definition;
 SELECT * INTO STRICT after_row FROM pg_proc WHERE oid=signature;
 IF md5(after_row.prosrc)<>md5(expected) OR(to_jsonb(before_row)-'prosrc')IS DISTINCT FROM(to_jsonb(after_row)-'prosrc')THEN RAISE EXCEPTION 'Payment origin callback metadata changed' USING ERRCODE='55000';END IF;
END $origin$;
COMMIT;
