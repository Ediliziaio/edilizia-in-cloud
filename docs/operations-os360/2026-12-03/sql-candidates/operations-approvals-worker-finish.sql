-- LOCAL CANDIDATE. Finish is a separate service RPC transaction, not the claim's
-- transaction. Normalize only the empty legacy role override from the verified
-- platform JWT before invoking the unchanged native proposal update guard.
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='60s';
DO $patch$
DECLARE definition text;marker text:=E'BEGIN\n SELECT * INTO r FROM private.operations_approval_receipts';replacement text;
BEGIN
 definition:=pg_get_functiondef('public.operations_approval_finish(uuid,uuid,uuid,boolean,jsonb)'::regprocedure);
 IF strpos(definition,'Separate service finish JWT role')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Finish source changed: review platform role placement' USING ERRCODE='55000';END IF;
 replacement:=$body$BEGIN
 -- Separate service finish JWT role. RPC EXECUTE remains service_role only.
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Platform worker required' USING ERRCODE='42501';END IF;
 IF nullif(current_setting('request.jwt.claim.role',true),'') IS NULL THEN PERFORM set_config('request.jwt.claim.role','service_role',true);END IF;
 SELECT * INTO r FROM private.operations_approval_receipts$body$;
 EXECUTE replace(definition,marker,replacement);
END $patch$;
-- No additional execution privileges, no weaker native guard, no token recovery/retry.
REVOKE ALL ON FUNCTION public.operations_approval_finish(uuid,uuid,uuid,boolean,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_finish(uuid,uuid,uuid,boolean,jsonb) TO service_role;
