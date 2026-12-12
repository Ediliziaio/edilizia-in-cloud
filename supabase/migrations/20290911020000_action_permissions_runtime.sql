-- Runtime primitives only. Business bindings are enabled by their own reviewed contracts.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- requireAuth creates this service header from the verified JWT subject. A
-- browser cannot replace its own identity with an arbitrary request header.
CREATE OR REPLACE FUNCTION private.authorization_request_actor()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE headers jsonb;actor text;
BEGIN
 IF auth.uid() IS NOT NULL THEN RETURN auth.uid(); END IF;
 IF current_setting('role',true)<>'service_role' THEN RETURN NULL; END IF;
 BEGIN
  headers:=nullif(current_setting('request.headers',true),'')::jsonb;
  actor:=headers->>'x-commercial-actor';
  RETURN actor::uuid;
 EXCEPTION WHEN invalid_text_representation THEN RETURN NULL; END;
END $function$;
REVOKE ALL ON FUNCTION private.authorization_request_actor() FROM PUBLIC,anon,authenticated;

-- The existing HR hierarchy is authoritative. Duplicate identities or cycles do
-- not confer a branch. No profile, role or assignment is rewritten here.
CREATE OR REPLACE FUNCTION private.authorization_branch_nodes(_company uuid,_root uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 WITH RECURSIVE eligible AS (
  SELECT h.id,h.user_id,h.responsabile_id
  FROM public.hr_profili h
  WHERE h.company_id=_company AND h.attivo
    AND (h.data_cessazione IS NULL OR h.data_cessazione>=current_date)
    AND (h.user_id IS NULL OR (SELECT count(*) FROM public.hr_profili duplicate
      WHERE duplicate.company_id=_company AND duplicate.user_id=h.user_id AND duplicate.attivo)=1)
 ), roots AS (SELECT id,user_id,responsabile_id FROM eligible WHERE user_id=_root),
 tree AS (
  SELECT r.id,r.user_id,r.responsabile_id,ARRAY[r.id] AS path,false AS cycle FROM roots r
  UNION ALL
  SELECT h.id,h.user_id,h.responsabile_id,t.path||h.id,h.id=ANY(t.path)
  FROM eligible h JOIN tree t ON h.responsabile_id=t.id WHERE NOT t.cycle
 )
 SELECT CASE WHEN (SELECT count(*) FROM roots)<>1 OR EXISTS(SELECT 1 FROM tree WHERE cycle)
   THEN '{}'::uuid[] ELSE coalesce(array_agg(DISTINCT id),'{}'::uuid[]) END
 FROM tree;
$function$;
REVOKE ALL ON FUNCTION private.authorization_branch_nodes(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_branch_users(_company uuid,_root uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT coalesce(array_agg(DISTINCT h.user_id),'{}'::uuid[])
 FROM public.hr_profili h WHERE h.company_id=_company
 AND h.id=ANY(private.authorization_branch_nodes(_company,_root))
 AND h.user_id IS NOT NULL AND h.user_id<>_root
 AND private.authorization_target_in_company(_company,h.user_id);
$function$;
REVOKE ALL ON FUNCTION private.authorization_branch_users(uuid,uuid) FROM PUBLIC,anon,authenticated;

-- Put this in an uncorrelated SELECT/initplan in resource policies. In the
-- inherited case there is no HR traversal and no per-record metadata query.
CREATE OR REPLACE FUNCTION private.authorization_build_snapshot(actor uuid,_company_filter uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE company_row record;staff record;companies jsonb:='{}'::jsonb;
 policy jsonb;branch_users uuid[]; definitions jsonb;read_only boolean;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=actor AND NOT coalesce(p.is_blocked,false)) THEN
  RETURN jsonb_build_object('user_id',actor,'blocked',true,'companies','{}'::jsonb,'actions','{}'::jsonb);
 END IF;
 FOR company_row IN
  SELECT DISTINCT c.company_id FROM (
   SELECT p.company_id FROM public.profiles p WHERE p.id=actor AND p.company_id IS NOT NULL
   UNION ALL
   SELECT m.company_id FROM public.multi_company_access m WHERE m.user_id=actor
     AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())
   UNION ALL
   SELECT a.company_id FROM public.accountant_company_access a
   JOIN public.accountant_firm_members m ON m.firm_id=a.firm_id
   WHERE m.user_id=actor AND m.status='active' AND a.status='active'
  ) c WHERE _company_filter IS NULL OR c.company_id=_company_filter
 LOOP
  SELECT p.action_permissions,coalesce(p.sola_lettura,false) AS read_only INTO staff
  FROM public.staff_permissions p WHERE p.user_id=actor AND p.company_id=company_row.company_id;
  policy:=staff.action_permissions;
  read_only:=coalesce(staff.read_only,false);
  -- An operational policy can survive a later promotion. Keep the saved
  -- policy for a possible return to that role, but administrators inherit
  -- their actual existing company authority instead of stale staff denials.
  IF private.authorization_target_is_administrator(company_row.company_id,actor) THEN
   policy:=NULL;
   read_only:=false;
  END IF;
  IF NOT private.authorization_target_in_company(company_row.company_id,actor) THEN
   read_only:=read_only OR NOT EXISTS(SELECT 1 FROM public.accountant_company_access a
     JOIN public.accountant_firm_members m ON m.firm_id=a.firm_id
     WHERE m.user_id=actor AND m.status='active' AND a.status='active'
       AND a.company_id=company_row.company_id AND a.access_mode='operational');
  END IF;
  IF NOT private.authorization_validate_policy(policy) THEN CONTINUE; END IF;
  branch_users:='{}'::uuid[];
  IF EXISTS(SELECT 1 FROM jsonb_each(policy->'actions') e
    WHERE e.value->>'decision'='allow' AND e.value->>'scope'='branch') THEN
   branch_users:=private.authorization_branch_users(company_row.company_id,actor);
  END IF;
  companies:=companies||jsonb_build_object(company_row.company_id::text,jsonb_build_object(
    'policy',coalesce(policy,'{"version":1,"actions":{}}'::jsonb),
    'read_only',read_only,'branch_users',to_jsonb(branch_users)));
 END LOOP;
 SELECT jsonb_object_agg(a.action_id,jsonb_build_object('ready',a.binding_ready,
   'read_only_blocked',a.read_only_blocked,'scopes',to_jsonb(a.scope_options))) INTO definitions
 FROM private.authorization_actions a;
 RETURN jsonb_build_object('user_id',actor,'blocked',false,'companies',companies,'actions',coalesce(definitions,'{}'::jsonb),
   'platform_admin',EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=actor AND r.role::text='super_admin'));
END $function$;
REVOKE ALL ON FUNCTION private.authorization_build_snapshot(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.authorization_snapshot()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT private.authorization_build_snapshot(private.authorization_request_actor(),NULL);
$function$;
REVOKE ALL ON FUNCTION public.authorization_snapshot() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_snapshot() TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.authorization_preview_snapshot(_company uuid,_target uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() OR _company IS NULL OR _target IS NULL
  OR NOT private.authorization_can_inspect_target(_company,_target)
  OR NOT private.authorization_target_in_company(_company,_target) THEN
  RAISE EXCEPTION 'Non puoi verificare le autorizzazioni di questa persona.' USING ERRCODE='42501';
 END IF;
 RETURN private.authorization_build_snapshot(_target,_company);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_preview_snapshot(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_preview_snapshot(uuid,uuid) TO authenticated;

-- A pure decision: the business binding supplies trusted domain/assignment
-- context. This function returns a boolean only; it grants no table access.
CREATE OR REPLACE FUNCTION public.authorization_decide(
 _snapshot jsonb,_action text,_company uuid,_legacy_allowed boolean,
 _domain_allowed boolean,_legacy_scope_allowed boolean,_owner uuid DEFAULT NULL,
 _assigned uuid[] DEFAULT '{}'::uuid[]
) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE actor uuid;company jsonb;rule jsonb;definition jsonb;scope text;allowed boolean;
BEGIN
 definition:=_snapshot->'actions'->_action;
 IF definition IS NULL THEN RETURN '{"allowed":false,"reason":"unknown-action"}'::jsonb; END IF;
 IF coalesce((_snapshot->>'blocked')::boolean,true) THEN RETURN '{"allowed":false,"reason":"blocked"}'::jsonb; END IF;
 company:=_snapshot->'companies'->_company::text;
 -- Preserve the existing platform administrator path. This flag comes only
 -- from the trusted snapshot; arbitrary company grants are never synthesized.
 IF company IS NULL AND coalesce((_snapshot->>'platform_admin')::boolean,false) THEN
  company:='{"policy":{"version":1,"actions":{}},"read_only":false,"branch_users":[]}'::jsonb;
 END IF;
 IF company IS NULL THEN RETURN '{"allowed":false,"reason":"outside-company"}'::jsonb; END IF;
 IF NOT coalesce(_domain_allowed,false) THEN RETURN '{"allowed":false,"reason":"domain-constraint"}'::jsonb; END IF;
 rule:=company->'policy'->'actions'->_action;
 IF rule->>'decision'='deny' THEN RETURN '{"allowed":false,"reason":"explicit-deny"}'::jsonb; END IF;
 IF rule IS NULL OR rule->>'decision'='inherit' THEN
  RETURN jsonb_build_object('allowed',coalesce(_legacy_allowed,false) AND coalesce(_legacy_scope_allowed,false),'reason','legacy');
 END IF;
 IF rule->>'decision' IS DISTINCT FROM 'allow' OR NOT coalesce((definition->>'ready')::boolean,false) THEN
  RETURN '{"allowed":false,"reason":"unavailable-action"}'::jsonb;
 END IF;
 IF coalesce((definition->>'read_only_blocked')::boolean,true) AND coalesce((company->>'read_only')::boolean,true) THEN
  RETURN '{"allowed":false,"reason":"read-only"}'::jsonb;
 END IF;
 scope:=rule->>'scope';actor:=(_snapshot->>'user_id')::uuid;
 IF NOT coalesce(definition->'scopes' ? scope,false) THEN RETURN '{"allowed":false,"reason":"outside-scope"}'::jsonb; END IF;
 IF scope='company' THEN allowed:=true;
 ELSIF scope='legacy' THEN allowed:=coalesce(_legacy_scope_allowed,false);
 ELSIF scope='own' THEN allowed:=_owner=actor;
 ELSIF scope='assigned' THEN allowed:=actor=ANY(_assigned);
 ELSIF scope='branch' THEN
  allowed:=actor=ANY(_assigned) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(company->'branch_users') u
    WHERE u::uuid=ANY(_assigned));
 ELSE allowed:=false; END IF;
 RETURN jsonb_build_object('allowed',coalesce(allowed,false),'reason',CASE WHEN coalesce(allowed,false)
   THEN 'explicit-allow' WHEN scope='own' THEN 'not-owned' ELSE 'outside-scope' END);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_decide(jsonb,text,uuid,boolean,boolean,boolean,uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_decide(jsonb,text,uuid,boolean,boolean,boolean,uuid,uuid[]) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.authorization_allowed(
 _snapshot jsonb,_action text,_company uuid,_legacy_allowed boolean,
 _domain_allowed boolean,_legacy_scope_allowed boolean,_owner uuid DEFAULT NULL,
 _assigned uuid[] DEFAULT '{}'::uuid[]
) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $function$
 SELECT coalesce((public.authorization_decide(_snapshot,_action,_company,_legacy_allowed,
   _domain_allowed,_legacy_scope_allowed,_owner,_assigned)->>'allowed')::boolean,false);
$function$;
REVOKE ALL ON FUNCTION public.authorization_allowed(jsonb,text,uuid,boolean,boolean,boolean,uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_allowed(jsonb,text,uuid,boolean,boolean,boolean,uuid,uuid[]) TO authenticated,service_role;

COMMIT;
