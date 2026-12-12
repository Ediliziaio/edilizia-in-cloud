BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_payments_delegation_facts(c uuid,scope text,a text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF scope<>'company' OR a<>ALL(ARRAY['can_manage_payments.1','can_manage_payments.2','can_manage_payments.3','can_manage_payments.4','can_manage_payments.5']) THEN RETURN '{"domain_allowed":false,"legacy_allowed":false}';END IF;
 RETURN jsonb_build_object('domain_allowed',private.authorization_sedi_write_eligible(c,auth.uid(),scope),'legacy_allowed',private.authorization_payments_native(c,a));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_payments_delegation_facts(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
DO $adapters$
DECLARE n integer;name text;
BEGIN
 FOR n IN 1..5 LOOP
  name:='authorization_payments_'||n::text||'_capacity';
  EXECUTE format('CREATE FUNCTION private.%I(c uuid,scope text)RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='''' AS %L',name,format('SELECT private.authorization_payments_delegation_facts(c,scope,%L)','can_manage_payments.'||n));
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(uuid,text)FROM PUBLIC,anon,authenticated,service_role',name);
  UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],grant_check='private.authorization_sedi_write_eligible(uuid,uuid,text)'::regprocedure,delegable=true,delegation_check=to_regprocedure('private.'||name||'(uuid,text)') WHERE action_id='can_manage_payments.'||n;
 END LOOP;
END $adapters$;
COMMIT;
