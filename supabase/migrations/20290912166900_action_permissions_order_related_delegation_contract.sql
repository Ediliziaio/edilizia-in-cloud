-- The delegation dispatcher consumes JSONB capacity facts, not a boolean.
-- Reuse each complete business adapter without changing its native authority.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_order_payment_status_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT jsonb_build_object('domain_allowed',allowed,'legacy_allowed',allowed)
 FROM(SELECT private.authorization_order_payment_status_delegate(_company,_scope) AS allowed) c $fn$;
CREATE FUNCTION private.authorization_variation_evidence_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT jsonb_build_object('domain_allowed',allowed,'legacy_allowed',allowed)
 FROM(SELECT private.authorization_variation_evidence_delegate(_company,_scope) AS allowed) c $fn$;
CREATE FUNCTION private.authorization_variation_approval_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT jsonb_build_object('domain_allowed',allowed,'legacy_allowed',allowed)
 FROM(SELECT private.authorization_variation_approval_delegate(_company,_scope) AS allowed) c $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_payment_status_capacity(uuid,text),
 private.authorization_variation_evidence_capacity(uuid,text),private.authorization_variation_approval_capacity(uuid,text)
 FROM PUBLIC,anon,authenticated,service_role;
DO $capacity_contract$
DECLARE spec record;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('can_view_order_payment_status.1','private.authorization_order_payment_status_delegate(uuid,text)','private.authorization_order_payment_status_capacity(uuid,text)'),
  ('can_approve_variations.1','private.authorization_variation_evidence_delegate(uuid,text)','private.authorization_variation_evidence_capacity(uuid,text)'),
  ('can_approve_variations.2','private.authorization_variation_approval_delegate(uuid,text)','private.authorization_variation_approval_capacity(uuid,text)')
 ) x(action_id,previous,capacity) LOOP
  IF NOT EXISTS(SELECT 1 FROM private.authorization_actions a JOIN pg_proc p ON p.oid=a.delegation_check::oid
   WHERE a.action_id=spec.action_id AND a.delegation_check=spec.previous::regprocedure
    AND p.prosecdef AND p.prorettype='boolean'::regtype) THEN
   RAISE EXCEPTION 'Contratto delega attività correlata cambiato.';END IF;
  UPDATE private.authorization_actions SET delegation_check=spec.capacity::regprocedure WHERE action_id=spec.action_id;
 END LOOP;
END $capacity_contract$;
COMMIT;
