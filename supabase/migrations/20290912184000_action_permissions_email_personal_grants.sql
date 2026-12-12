-- Personal action grants add no row visibility. Native ownership, source and
-- document predicates remain mandatory; no aggregate own/branch scope exists.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_email_personal_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_settings_eligible(_company,_actor,_scope); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_personal_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_email_personal_capacity(_company uuid,_scope text,_action text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT jsonb_build_object('domain_allowed',private.authorization_email_personal_eligible(_company,auth.uid(),_scope),
  'legacy_allowed',CASE WHEN _action IN('email_operativa.1','email_operativa.2','email_operativa.3')
   THEN private.authorization_target_is_administrator(_company,auth.uid())
    OR public.has_permission_for_company(auth.uid(),'can_view_marketing_email',_company)
   ELSE true END);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_email_personal_capacity(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_email_operativa_1_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_operativa.1'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_operativa_1_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_operativa_2_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_operativa.2'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_operativa_2_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_operativa_3_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_operativa.3'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_operativa_3_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_operativa_4_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_operativa.4'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_operativa_4_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_operativa_5_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_operativa.5'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_operativa_5_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_operativa_6_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_operativa.6'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_operativa_6_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_operativa_7_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_operativa.7'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_operativa_7_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_operativa_8_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_operativa.8'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_operativa_8_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_operativa_9_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_operativa.9'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_operativa_9_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_caselle_1_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_caselle.1'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_caselle_1_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_caselle_2_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_caselle.2'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_caselle_2_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_caselle_3_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_personal_capacity(_company,_scope,'email_caselle.3'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_caselle_3_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

-- Rules may survive a later role/membership change. Re-evaluate the bounded
-- recipient domain for positive personal grants on every real server context.
DO $guard$
BEGIN
 IF(SELECT md5(prosrc) FROM pg_proc WHERE oid='private.authorization_email_context(uuid,uuid)'::regprocedure)
  IS DISTINCT FROM '7046f1d9623ec877950cf20db1d4c961' THEN
  RAISE EXCEPTION 'Email context contract drift' USING ERRCODE='55000';END IF;
END $guard$;
CREATE OR REPLACE FUNCTION private.authorization_email_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;company record;action record;decisions jsonb;allowed boolean;domain_allowed boolean;result jsonb:='{}';
BEGIN
 IF _actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=_actor AND(_company IS NULL OR s.company_id=_company)
  AND(r.key LIKE 'email_operativa.%' OR r.key LIKE 'email_caselle.%' OR r.key LIKE 'email_documenti.%')
  AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN result;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 FOR company IN SELECT s.company_id::text AS key,snapshot->'companies'->s.company_id::text AS value FROM public.staff_permissions s
  WHERE s.user_id=_actor AND s.company_id IS NOT NULL AND(_company IS NULL OR s.company_id=_company) LOOP
  decisions:='{}';
  FOR action IN SELECT action_id FROM private.authorization_actions
   WHERE action_id LIKE 'email_operativa.%' OR action_id LIKE 'email_caselle.%' OR action_id LIKE 'email_documenti.%' LOOP
   -- This is an overlay on an already authorized native row/command. Its
   -- ownership/source predicate is retained outside this boolean decision.
   domain_allowed:=CASE WHEN company.value->'policy'->'actions'->action.action_id->>'decision'='allow'
    AND action.action_id=ANY(ARRAY['email_operativa.1','email_operativa.2','email_operativa.3','email_operativa.4',
      'email_operativa.5','email_operativa.6','email_operativa.7','email_operativa.8','email_operativa.9',
      'email_caselle.1','email_caselle.2','email_caselle.3'])
    THEN private.authorization_email_personal_eligible(company.key::uuid,_actor,company.value->'policy'->'actions'->action.action_id->>'scope') ELSE true END;
   allowed:=public.authorization_allowed(snapshot,action.action_id,company.key::uuid,true,domain_allowed,true,_actor);
   decisions:=decisions||jsonb_build_object(action.action_id,jsonb_build_object('allowed',allowed,
    'granted',allowed AND company.value->'policy'->'actions'->action.action_id->>'decision'='allow'));
  END LOOP;
  result:=result||jsonb_build_object(company.key,decisions);
 END LOOP;
 RETURN result;
END $fn$;

COMMIT;
