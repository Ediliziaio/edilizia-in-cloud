-- Five finite technical-material actions. Native purchasing, pricing, roles,
-- assignment/source, material states and inherited capabilities remain separate.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_bom_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company')
 -- Preserve materiali_utente_in_azienda: these native technical/catalogue
 -- paths belong to the actor's primary company, not an implicit MCA grant.
 AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND p.company_id=_company AND NOT coalesce(p.is_blocked,false));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_bom_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT private.authorization_bom_read_eligible(_company,_actor,_scope)
 AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=_actor),false);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_bom_read_eligible(uuid,uuid,text)'::regprocedure WHERE action_id='can_validate_bom.1';
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_bom_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id=ANY(ARRAY['can_validate_bom.2','can_validate_bom.3','can_validate_bom.4','can_validate_bom.5']);

CREATE FUNCTION private.authorization_bom_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry record;companies jsonb:='{}';snapshot jsonb;
BEGIN
 IF _actor IS NULL THEN RETURN NULL;END IF;
 FOR entry IN SELECT s.company_id,s.action_permissions->'actions' AS policy FROM public.staff_permissions s
 WHERE s.user_id=_actor AND(_company IS NULL OR s.company_id=_company)
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM unnest(ARRAY['can_validate_bom.1','can_validate_bom.2','can_validate_bom.3','can_validate_bom.4','can_validate_bom.5'])a
  WHERE coalesce(s.action_permissions->'actions'->a->>'decision','inherit')<>'inherit') LOOP
  companies:=companies||jsonb_build_object(entry.company_id::text,jsonb_build_object('policy',entry.policy,
   'read_eligible',private.authorization_bom_read_eligible(entry.company_id,_actor,'company'),
   'purchasing_source',public.has_permission_for_company(_actor,'can_manage_purchasing',entry.company_id),
   'costs_source',public.puo_vedere_costi(_actor,entry.company_id),
   'write_eligible',private.authorization_bom_eligible(entry.company_id,_actor,'company')));
 END LOOP;
 IF companies='{}' THEN RETURN NULL;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 SELECT jsonb_object_agg(key,value||jsonb_build_object('order_read_allowed',private.authorization_order_allowed(snapshot,key::uuid,'can_view_orders.1')))
 INTO companies FROM jsonb_each(companies);
 RETURN jsonb_build_object('actor',_actor,'snapshot',snapshot,'companies',companies);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_context(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_bom_read_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_bom_context(private.authorization_request_actor(),NULL) $fn$;
REVOKE ALL ON FUNCTION public.authorization_bom_read_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_bom_read_context() TO authenticated,service_role;

CREATE FUNCTION private.authorization_bom_allowed(_context jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry jsonb:=_context->'companies'->_company::text;rule jsonb;domain boolean;
BEGIN
 IF _action IS NULL OR _action<>ALL(ARRAY['can_validate_bom.1','can_validate_bom.2','can_validate_bom.3','can_validate_bom.4','can_validate_bom.5']) THEN RETURN false;END IF;
 IF entry IS NULL THEN RETURN true;END IF;
 rule:=entry->'policy'->_action;
 IF coalesce(rule->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 domain:=coalesce((entry->>CASE WHEN _action='can_validate_bom.1' THEN 'read_eligible' ELSE 'write_eligible' END)::boolean,false);
 RETURN public.authorization_allowed(_context->'snapshot',_action,_company,true,domain,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_allowed(jsonb,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- No binding is activated here. Finite native commands and their actual
-- caller/read-source contracts must pass before root can certify readiness.
COMMIT;
