-- Reviewed PN adapters for the actual permission save/delegation API. This
-- supplies metadata only; readiness stays false until full contracts pass.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_ledger_delegation_facts(_company uuid,_scope text,_action text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid();domain boolean:=false;legacy boolean:=false;snapshot jsonb;
BEGIN
 IF _action<>ALL(ARRAY['can_view_prima_nota.1','can_view_prima_nota.2','can_view_prima_nota.3','can_view_prima_nota.4','can_view_prima_nota.5'])
  OR _scope IS DISTINCT FROM 'company' THEN RETURN '{"domain_allowed":false,"legacy_allowed":false}'::jsonb;END IF;
 domain:=CASE WHEN _action='can_view_prima_nota.1' THEN private.authorization_sedi_grant_eligible(_company,actor,_scope)
  ELSE private.authorization_sedi_write_eligible(_company,actor,_scope) END;
 -- A manager's current consultation is required to confer mutation actions.
 -- The target's candidate consultation is separately enforced by migration1760.
 IF domain AND _action<>'can_view_prima_nota.1' THEN
  snapshot:=private.authorization_build_snapshot(actor,_company);
  domain:=private.authorization_ledger_allowed(snapshot,_company,'can_view_prima_nota.1');
 END IF;
 legacy:=CASE WHEN _action='can_view_prima_nota.1' THEN
  public.has_permission_for_company(actor,'can_view_prima_nota',_company) OR public.user_can_read_accountant_company(_company)
 WHEN _action IN('can_view_prima_nota.4','can_view_prima_nota.5') THEN
  public.e_amministratore_di(_company) OR public.has_role(actor,'super_admin'::public.app_role) OR public.user_can_write_accountant_company(_company)
 ELSE public.has_permission_for_company(actor,'can_view_prima_nota',_company) OR public.user_can_write_accountant_company(_company) END;
 RETURN jsonb_build_object('domain_allowed',coalesce(domain,false),'legacy_allowed',coalesce(legacy,false));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_ledger_delegation_facts(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_ledger_read_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$ SELECT private.authorization_ledger_delegation_facts(_company,_scope,'can_view_prima_nota.1') $fn$;
CREATE FUNCTION private.authorization_ledger_create_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$ SELECT private.authorization_ledger_delegation_facts(_company,_scope,'can_view_prima_nota.2') $fn$;
CREATE FUNCTION private.authorization_ledger_edit_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$ SELECT private.authorization_ledger_delegation_facts(_company,_scope,'can_view_prima_nota.3') $fn$;
CREATE FUNCTION private.authorization_ledger_reverse_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$ SELECT private.authorization_ledger_delegation_facts(_company,_scope,'can_view_prima_nota.4') $fn$;
CREATE FUNCTION private.authorization_ledger_remove_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$ SELECT private.authorization_ledger_delegation_facts(_company,_scope,'can_view_prima_nota.5') $fn$;
REVOKE ALL ON FUNCTION private.authorization_ledger_read_capacity(uuid,text),private.authorization_ledger_create_capacity(uuid,text),
 private.authorization_ledger_edit_capacity(uuid,text),private.authorization_ledger_reverse_capacity(uuid,text),
 private.authorization_ledger_remove_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure,
 delegable=true,delegation_check='private.authorization_ledger_read_capacity(uuid,text)'::regprocedure WHERE action_id='can_view_prima_nota.1';
UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_sedi_write_eligible(uuid,uuid,text)'::regprocedure,delegable=true,
 delegation_check=CASE action_id
  WHEN 'can_view_prima_nota.2' THEN 'private.authorization_ledger_create_capacity(uuid,text)'::regprocedure
  WHEN 'can_view_prima_nota.3' THEN 'private.authorization_ledger_edit_capacity(uuid,text)'::regprocedure
  WHEN 'can_view_prima_nota.4' THEN 'private.authorization_ledger_reverse_capacity(uuid,text)'::regprocedure
  ELSE 'private.authorization_ledger_remove_capacity(uuid,text)'::regprocedure END
 WHERE action_id IN('can_view_prima_nota.2','can_view_prima_nota.3','can_view_prima_nota.4','can_view_prima_nota.5');
COMMIT;
