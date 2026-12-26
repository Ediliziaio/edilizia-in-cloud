-- Reads reuse the existing security-invoker, masked order projection. All
-- native commercial, field, warehouse and blocked-user policies remain.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_orders_read_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;rule record;allowed boolean;result jsonb:='{}';
BEGIN
 IF actor IS NULL THEN RETURN result;END IF;
 -- One indexed own-user lookup. Inherited users do not build a snapshot.
 FOR rule IN SELECT s.company_id,s.action_permissions->'actions'->'can_view_orders.1'->>'decision' AS decision
  FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id IS NOT NULL
  AND s.action_permissions->'actions'->'can_view_orders.1'->>'decision' IS NOT NULL
  AND s.action_permissions->'actions'->'can_view_orders.1'->>'decision'<>'inherit'
  ORDER BY s.company_id LOOP
  IF snapshot IS NULL THEN snapshot:=private.authorization_build_snapshot(actor,NULL);END IF;
  allowed:=private.authorization_order_allowed(snapshot,rule.company_id,'can_view_orders.1');
  result:=result||jsonb_build_object(rule.company_id::text,jsonb_build_object('allowed',allowed,'granted',allowed AND rule.decision='allow'));
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_orders_read_context() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_orders_read_context() TO authenticated,service_role;

-- Owner readers also use the existing masked financial projections. Their
-- positive read path must recognize the same explicit grant without building
-- the complete 410-action snapshot for every order. Evaluate only this saved
-- rule and its actual binding with the shared decision engine. Inherited
-- readers continue through the byte-identical native function first.
CREATE FUNCTION private.authorization_orders_read_grant(_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;read_only boolean;definition jsonb;scope text;
BEGIN
 IF actor IS NULL OR _company IS DISTINCT FROM public.get_my_company_id() THEN RETURN false;END IF;
 SELECT s.action_permissions,coalesce(s.sola_lettura,false) INTO policy,read_only
 FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company
 AND s.action_permissions->'actions'->'can_view_orders.1'->>'decision'='allow';
 IF policy IS NULL THEN RETURN false;END IF;
 scope:=policy->'actions'->'can_view_orders.1'->>'scope';
 IF scope<>ALL(ARRAY['legacy','company']) OR NOT private.authorization_validate_policy(policy)
  OR private.authorization_target_is_administrator(_company,actor)
  OR NOT private.authorization_sedi_grant_eligible(_company,actor,scope) THEN RETURN false;END IF;
 SELECT jsonb_build_object('ready',a.binding_ready,'read_only_blocked',a.read_only_blocked,'scopes',to_jsonb(a.scope_options))
 INTO definition FROM private.authorization_actions a WHERE a.action_id='can_view_orders.1';
 RETURN public.authorization_allowed(jsonb_build_object('user_id',actor,'blocked',false,
  'companies',jsonb_build_object(_company::text,jsonb_build_object('policy',policy,'read_only',read_only,'branch_users','[]'::jsonb)),
  'actions',jsonb_build_object('can_view_orders.1',definition)),
  'can_view_orders.1',_company,false,true,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_read_grant(uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $native$
DECLARE original record;definition text;
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original
 FROM pg_proc p WHERE p.oid='private.office_visible_order(uuid)'::regprocedure AND p.prosecdef;
 -- The native 20290314000002 installer string_agg has no ORDER BY.
 -- These are exactly the 24 permutations of its four reviewed permissive
 -- clauses and unchanged restrictive clause; no predicate is added/removed.
 IF original.prosrc IS NULL OR md5(original.prosrc)<>ALL(ARRAY[
  '13ff924f75bf244641f6062206c0d43a',
  '198cff54358977083a98011796b66bbc',
  '21832f7d7f1e7846e964b8dbab2ea03c',
  '2db351a420ab3e3d35be3f131814a498',
  '33d45a0d406d7fa3f7c9975796d267d1',
  '385a1447239a86b7517723c80436460a',
  '3b2c7b947769145cfaa70ff468f69367',
  '47e908e3cb3a025b09672cb8309f7800',
  '4c7616380df0dcbce0323ce9d1ef006a',
  '5dd8729e38f1fcb62b2caaaf5be07260',
  '8e6f154de3af3fa346be036498c2ccb2',
  '9811851e385671c0a655fa44c8e760e4',
  '98d66bccba18f200db2ef6823cf51f45',
  '99911d66a1cb122e705015dc61608df3',
  'b87c2953c706618e563874a27c800ac6',
  'c74d03cfcb28474f5eddc5e6030743e5',
  'c78901e0a2f5840cfcf69447898e5884',
  'dca0a7b22a5117986dedda68c6dffa2e',
  'de1139809cd9bee9621f5d6f820d8335',
  'e3e3e5518911251657e18064605de2f4',
  'e7143ace35c0bdfb3ee93939a2e76e04',
  'efcfe7e550ba6c9aad4a665997ad241b',
  'fdc32ea6aa98acb95bc8cde178dbf9b1',
  'fe826674594b5d4b1f1e4c6c15b1c7b6']) THEN
  RAISE EXCEPTION 'Sorgente della visibilità nativa commesse cambiata.';END IF;
 definition:=replace(original.definition,'FUNCTION private.office_visible_order(',
  'FUNCTION private.authorization_order_visible_legacy(');
 IF definition=original.definition THEN RAISE EXCEPTION 'Firma della visibilità nativa commesse cambiata.';END IF;
 EXECUTE definition;
END $native$;
REVOKE ALL ON FUNCTION private.authorization_order_visible_legacy(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.office_visible_order(p_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_order_visible_legacy(p_id) THEN RETURN true;END IF;
 RETURN EXISTS(SELECT 1 FROM public.orders o WHERE o.id=p_id
  AND private.authorization_orders_read_grant(o.company_id)
  AND public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)
  AND public.commercial_row_access(o.company_id,to_jsonb(o),'view')
  AND public.commercial_ancestor_access(o.company_id,to_jsonb(o),'view')
  AND public.commercial_row_access(o.company_id,to_jsonb(o),'view_values'));
END $fn$;

-- Scalar subqueries are statement initplans. The policy snapshot is never
-- rebuilt for every order and cannot be supplied or forged by the caller.
-- Denials cover every company with an own saved rule, including the primary
-- company while the user is viewing a different authorized company.
CREATE POLICY authorization_orders_consultation ON public.orders AS RESTRICTIVE FOR SELECT TO authenticated
 USING(coalesce((((SELECT public.authorization_orders_read_context())->company_id::text)->>'allowed')::boolean,true));
CREATE POLICY authorization_orders_positive_read ON public.orders AS PERMISSIVE FOR SELECT TO authenticated
 USING(company_id=(SELECT public.get_my_company_id())
  AND coalesce((((SELECT public.authorization_orders_read_context())->company_id::text)->>'granted')::boolean,false)
  AND public.can_see_order(id,assigned_to,destination_warehouse_id));

DO $view$
DECLARE body text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.orders_visibili'::regclass
  AND reloptions @> ARRAY['security_invoker=true','security_barrier=true']) THEN
  RAISE EXCEPTION 'Privilegi della proiezione commesse cambiati.';END IF;
 body:=pg_get_viewdef('public.orders_visibili'::regclass,true);
 IF (length(body)-length(replace(body,'private.office_visible_order(o.id)','')))/length('private.office_visible_order(o.id)')<>1 THEN
  RAISE EXCEPTION 'Sorgente della proiezione commesse cambiata.';END IF;
 -- No view definition is rewritten here: a deparser fingerprint (which also
 -- depends on historic column order/search_path) is not a source rewrite
 -- contract. The exact native function bodies above/below remain pinned.
 -- The original view, financial mask, columns and ACL remain byte-identical.
 -- No SELECT on protected raw financial columns is granted to the caller.
END $view$;

-- The list supplements its header rows with the existing financial reader.
-- Both factory branches keep their security mode, money permission and SQL;
-- only consultation authority and the explicit-grant row scope are changed.
-- The invoker dispatcher, legacy guard and global resolver are untouched.
DO $financial$
DECLARE entry_oid oid:=to_regprocedure('public.commesse_importi_finanziari(uuid,uuid[])');
 native record;kind text;patched text;
 old_check text:='public.has_permission_for_company(auth.uid(),''can_view_orders'',p_company_id) is not true';
 new_check text:='coalesce((authorization_read_context->p_company_id::text->>''allowed'')::boolean,public.has_permission_for_company(auth.uid(),''can_view_orders'',p_company_id)) is not true';
 old_rows text:='where o.company_id=p_company_id and o.deleted_at is null and o.id=any(p_ids);';
 new_rows text:='where o.company_id=p_company_id and o.deleted_at is null and o.id=any(p_ids) and (not coalesce((authorization_read_context->p_company_id::text->>''granted'')::boolean,false) or private.office_visible_order(o.id));';
BEGIN
 IF entry_oid IS NULL THEN RAISE EXCEPTION 'Lettore finanziario delle commesse assente.';END IF;
 FOREACH kind IN ARRAY ARRAY['commercial_raw_rpc_','commercial_rls_rpc_'] LOOP
  SELECT p.oid,p.prosrc,p.prosecdef,pg_get_functiondef(p.oid) AS definition INTO native
  FROM pg_proc p WHERE p.pronamespace='private'::regnamespace AND p.proname=kind||entry_oid::text;
  IF native.oid IS NULL OR native.prosecdef IS DISTINCT FROM(kind='commercial_raw_rpc_')
   OR md5(native.prosrc)<>'d05b4aa2be9dc442351217dce3f383e0'
   OR (length(native.prosrc)-length(replace(native.prosrc,old_check,'')))/length(old_check)<>1
   OR (length(native.prosrc)-length(replace(native.prosrc,old_rows,'')))/length(old_rows)<>1 THEN
   RAISE EXCEPTION 'Sorgente del lettore finanziario commesse cambiata (%).',kind;END IF;
  patched:=replace(native.prosrc,'declare importi boolean;',
   'declare importi boolean;authorization_read_context jsonb:=public.authorization_orders_read_context();');
  IF patched=native.prosrc THEN RAISE EXCEPTION 'Contesto del lettore finanziario commesse cambiato.';END IF;
  patched:=replace(replace(patched,old_check,new_check),old_rows,new_rows);
  EXECUTE replace(native.definition,native.prosrc,patched);
 END LOOP;
END $financial$;
COMMIT;
