-- Marketing campaigns use their native tenant/commercial policies. Personal
-- mailbox ownership is not implied by any campaign action. No binding enabled.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Forma verificata dei rami nativi dopo 20290823151000_ristretti_ufficio_passaggi_interni (main,
-- in produzione dal 07/12/2026): nei rami ristretti le chiamate agli aiuti chiusi sono diventate
-- private.<aiuto>( e, per le funzioni senza dati di vendita, l'ingresso manda i ristretti al corpo
-- ufficiale. Queste funzioni riportano un sorgente alla forma già verificata: le impronte restano
-- quelle riviste e un cambiamento vero ferma ancora la migrazione. Solo proprietario, nessun GRANT;
-- identiche in ogni migrazione che le usa (CREATE OR REPLACE).
-- Corpo: le chiamate senza prefisso di schema (public.x( / private.x( / x( sono la stessa forma).
CREATE OR REPLACE FUNCTION private.authorization_native_unqualified(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(_source,'(public|private)\.([a-z_][a-z0-9_]*)\(','\2(','g')
$function$;
-- Un ramo della funzione _entry vale come verificato se ha una delle impronte riviste, oppure
-- se è il ramo ristretto e coincide, a meno del prefisso delle chiamate, con il corpo ufficiale
-- della stessa funzione che ha una delle impronte riviste. Nient'altro passa.
CREATE OR REPLACE FUNCTION private.authorization_native_branch_reviewed(_routine oid,_entry oid,_hashes text[])
RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path=''
AS $function$
 SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc r WHERE r.oid=_routine AND md5(r.prosrc)=ANY(_hashes))
  OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc i
   JOIN pg_catalog.pg_proc w ON w.pronamespace='private'::regnamespace AND w.proname='commercial_raw_rpc_'||_entry::text
    AND w.proargtypes=i.proargtypes AND w.prosecdef AND md5(w.prosrc)=ANY(_hashes)
   WHERE i.oid=_routine AND i.pronamespace='private'::regnamespace AND i.proname='commercial_rls_rpc_'||_entry::text AND NOT i.prosecdef
    AND private.authorization_native_unqualified(i.prosrc)=private.authorization_native_unqualified(w.prosrc))
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_unqualified(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_branch_reviewed(oid,oid,text[]) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_marketing_email_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;read_snapshot jsonb;read_granted boolean;s record;a record;decisions jsonb;allowed boolean;granted boolean;
 result jsonb:='{}';rule jsonb;
BEGIN
 IF _actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions p
 CROSS JOIN LATERAL jsonb_each(coalesce(p.action_permissions->'actions','{}'))r
 WHERE p.user_id=_actor AND(_company IS NULL OR p.company_id=_company)
 AND r.key IN('can_view_marketing_email.1','can_view_marketing_email.2','can_view_marketing_email.3','can_view_marketing_email.4')
 AND r.value->>'decision' IS DISTINCT FROM 'inherit')THEN RETURN result;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 FOR s IN SELECT p.company_id FROM public.staff_permissions p WHERE p.user_id=_actor AND(_company IS NULL OR p.company_id=_company)LOOP
 decisions:='{}';
 FOR a IN SELECT action_id FROM private.authorization_actions WHERE action_id IN('can_view_marketing_email.1','can_view_marketing_email.2','can_view_marketing_email.3','can_view_marketing_email.4')LOOP
 rule:=snapshot->'companies'->s.company_id::text->'policy'->'actions'->a.action_id;
 allowed:=public.authorization_allowed(snapshot,a.action_id,s.company_id,true,
 CASE WHEN rule->>'decision'='allow' THEN private.authorization_email_settings_eligible(s.company_id,_actor,rule->>'scope')ELSE true END,true,_actor);
 granted:=allowed AND rule->>'decision'='allow';
 read_granted:=granted;
 IF a.action_id IN('can_view_marketing_email.2','can_view_marketing_email.3')AND rule->>'decision'='allow'THEN
 -- A mutation grant's source reader survives read-only mode. Only this local
 -- trusted copy changes; registry, global snapshot and mutation remain blocked.
 read_snapshot:=jsonb_set(snapshot,ARRAY['actions',a.action_id,'read_only_blocked'],'false');
 read_granted:=public.authorization_allowed(read_snapshot,a.action_id,s.company_id,true,private.authorization_email_settings_eligible(s.company_id,_actor,rule->>'scope'),true,_actor);
 END IF;
 decisions:=decisions||jsonb_build_object(a.action_id,jsonb_build_object('allowed',allowed,'granted',coalesce(granted,false),'read_granted',coalesce(read_granted,false)));
 END LOOP;
 result:=result||jsonb_build_object(s.company_id,decisions);
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_marketing_email_context(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_marketing_email_read_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_marketing_email_context(private.authorization_request_actor(),NULL);$fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_email_read_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_email_read_context() TO authenticated;
CREATE FUNCTION public.authorization_marketing_email_overlay(_context jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->_action->>'allowed')::boolean,true);$fn$;
CREATE FUNCTION public.authorization_marketing_email_granted(_context jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->_action->>'granted')::boolean,false);$fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_email_overlay(jsonb,uuid,text),public.authorization_marketing_email_granted(jsonb,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_email_overlay(jsonb,uuid,text),public.authorization_marketing_email_granted(jsonb,uuid,text) TO authenticated;
CREATE FUNCTION public.authorization_marketing_email_read_granted(_context jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->_action->>'read_granted')::boolean,false);$fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_email_read_granted(jsonb,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_email_read_granted(jsonb,uuid,text) TO authenticated;
-- Restrictive overlays do not replace the original permissive source policies.
DO $policies$
DECLARE t text;op text;expr text;
BEGIN
 FOREACH t IN ARRAY ARRAY['email_campaigns','email_templates']LOOP
 IF t='email_campaigns'THEN
 EXECUTE format('CREATE POLICY authorization_marketing_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING(public.authorization_marketing_email_overlay((SELECT public.authorization_marketing_email_read_context()),company_id,''can_view_marketing_email.1''))',t);
 END IF;
 EXECUTE format('CREATE POLICY authorization_marketing_grant_read ON public.%I FOR SELECT TO authenticated USING(company_id=public.get_effective_company_id()AND(public.authorization_marketing_email_granted((SELECT public.authorization_marketing_email_read_context()),company_id,''can_view_marketing_email.1'')OR public.authorization_marketing_email_read_granted((SELECT public.authorization_marketing_email_read_context()),company_id,''can_view_marketing_email.2'')OR public.authorization_marketing_email_read_granted((SELECT public.authorization_marketing_email_read_context()),company_id,''can_view_marketing_email.3'')))',t);
 FOREACH op IN ARRAY ARRAY['INSERT','UPDATE','DELETE']LOOP
 expr:='public.authorization_marketing_email_overlay((SELECT public.authorization_marketing_email_read_context()),company_id,''can_view_marketing_email.2'')';
 IF t='email_campaigns'THEN
 EXECUTE format('CREATE POLICY authorization_marketing_%s ON public.%I AS RESTRICTIVE FOR %s TO authenticated %s',lower(op),t,op,
 CASE op WHEN 'INSERT'THEN 'WITH CHECK('||expr||')'WHEN 'DELETE'THEN 'USING('||expr||')'ELSE 'USING('||expr||')WITH CHECK('||expr||')'END);
 END IF;
 expr:='company_id=public.get_effective_company_id()AND public.authorization_marketing_email_granted((SELECT public.authorization_marketing_email_read_context()),company_id,''can_view_marketing_email.2'')';
 EXECUTE format('CREATE POLICY authorization_marketing_grant_%s ON public.%I FOR %s TO authenticated %s',lower(op),t,op,
 CASE op WHEN 'INSERT'THEN 'WITH CHECK('||expr||')'WHEN 'DELETE'THEN 'USING('||expr||')'ELSE 'USING('||expr||')WITH CHECK('||expr||')'END);
 END LOOP;
 END LOOP;
END $policies$;
-- Finite result metadata can be granted without campaign bodies/editor access.
CREATE FUNCTION public.authorization_marketing_campaign_result_visible(_company uuid,_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _company=public.get_effective_company_id()
 AND private.authorization_email_settings_eligible(_company,auth.uid(),'company')
 AND EXISTS(SELECT 1 FROM public.email_campaigns c WHERE c.id=_id AND c.company_id=_company
 AND private.commercial_resource_fence(c.company_id,'campaign',c.id,'view'));$fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_campaign_result_visible(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_campaign_result_visible(uuid,uuid) TO authenticated;
CREATE VIEW private.authorization_marketing_campaign_results WITH(security_barrier=true)AS
 SELECT c.id,c.company_id,c.name,c.type,c.status,c.sent_at,c.created_at,c.ab_test_enabled,c.ab_subject_b,c.subject,c.ab_split_percent,
 c.ab_winner_criteria,c.ab_test_duration_hours,c.ab_winner,c.completed_at
 FROM public.email_campaigns c WHERE public.authorization_marketing_email_granted((SELECT public.authorization_marketing_email_read_context()),c.company_id,'can_view_marketing_email.4')
 AND public.authorization_marketing_campaign_result_visible(c.company_id,c.id);
REVOKE ALL ON private.authorization_marketing_campaign_results FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.authorization_marketing_campaign_results TO authenticated;
CREATE FUNCTION public.authorization_marketing_campaign_results(_company uuid,_id uuid DEFAULT NULL)
RETURNS SETOF private.authorization_marketing_campaign_results LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT * FROM private.authorization_marketing_campaign_results WHERE company_id=_company AND(_id IS NULL OR id=_id)ORDER BY created_at DESC LIMIT 200;$fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_campaign_results(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_campaign_results(uuid,uuid) TO authenticated;
CREATE POLICY authorization_marketing_receipt_read ON public.email_logs AS RESTRICTIVE FOR SELECT TO authenticated
USING(public.authorization_marketing_email_overlay((SELECT public.authorization_marketing_email_read_context()),company_id,'can_view_marketing_email.4'));
CREATE POLICY authorization_marketing_receipt_grant ON public.email_logs FOR SELECT TO authenticated
USING(company_id=public.get_effective_company_id() AND public.authorization_marketing_email_granted((SELECT public.authorization_marketing_email_read_context()),company_id,'can_view_marketing_email.4')
 AND public.authorization_marketing_campaign_result_visible(company_id,campaign_id));
-- A marketing folder is tenant-owned, not a private mailbox folder. Positive
-- grants cannot reclassify personal folders (including rows with a user_id).
CREATE POLICY authorization_marketing_folder_grant_read ON public.email_folders FOR SELECT TO authenticated
USING(user_id IS NULL AND folder_type IN('campaign','template')AND company_id=public.get_effective_company_id()
 AND public.authorization_marketing_email_overlay((SELECT public.authorization_marketing_email_read_context()),company_id,'can_view_marketing_email.1')
 AND(public.authorization_marketing_email_granted((SELECT public.authorization_marketing_email_read_context()),company_id,'can_view_marketing_email.1')OR public.authorization_marketing_email_granted((SELECT public.authorization_marketing_email_read_context()),company_id,'can_view_marketing_email.2')));
DO $folders$
DECLARE op text;expr text;
BEGIN
 FOREACH op IN ARRAY ARRAY['INSERT','UPDATE','DELETE']LOOP
 expr:='CASE WHEN user_id IS NULL AND folder_type IN(''campaign'',''template'')THEN public.authorization_marketing_email_overlay((SELECT public.authorization_marketing_email_read_context()),company_id,''can_view_marketing_email.2'')ELSE public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.7'')END';
 EXECUTE format('ALTER POLICY authorization_email_filing_%s ON public.email_folders %s',lower(op),CASE op WHEN 'INSERT'THEN 'WITH CHECK('||expr||')'WHEN 'DELETE'THEN 'USING('||expr||')'ELSE 'USING('||expr||')WITH CHECK('||expr||')'END);
 expr:='user_id IS NULL AND folder_type IN(''campaign'',''template'')AND company_id=public.get_effective_company_id()AND public.authorization_marketing_email_granted((SELECT public.authorization_marketing_email_read_context()),company_id,''can_view_marketing_email.2'')';
 EXECUTE format('CREATE POLICY authorization_marketing_folder_grant_%s ON public.email_folders FOR %s TO authenticated %s',lower(op),op,CASE op WHEN 'INSERT'THEN 'WITH CHECK('||expr||')'WHEN 'DELETE'THEN 'USING('||expr||')'ELSE 'USING('||expr||')WITH CHECK('||expr||')'END);
 END LOOP;
END $folders$;
CREATE POLICY authorization_marketing_folder_read ON public.email_folders AS RESTRICTIVE FOR SELECT TO authenticated
USING(user_id IS NOT NULL OR folder_type NOT IN('campaign','template')OR folder_type IS NULL OR public.authorization_marketing_email_overlay((SELECT public.authorization_marketing_email_read_context()),company_id,'can_view_marketing_email.1'));
CREATE POLICY authorization_marketing_suppression_read ON public.email_suppressions AS RESTRICTIVE FOR SELECT TO authenticated
USING(public.authorization_marketing_email_overlay((SELECT public.authorization_marketing_email_read_context()),coalesce(company_id,public.get_effective_company_id()),'can_view_marketing_email.4'));
-- No additional suppression write access, private mailbox access, or binding.
CREATE FUNCTION public.authorization_marketing_results_guard(_company uuid,_positive boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb:=private.authorization_marketing_email_context(auth.uid(),_company);
BEGIN
 IF auth.uid() IS NULL OR NOT public.authorization_marketing_email_overlay(context,_company,'can_view_marketing_email.4')
 OR(_positive AND(_company IS DISTINCT FROM public.get_effective_company_id()OR NOT public.authorization_marketing_email_granted(context,_company,'can_view_marketing_email.4')))THEN
 RAISE EXCEPTION 'Campaign results denied' USING ERRCODE='42501';END IF;RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_results_guard(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_results_guard(uuid,boolean) TO authenticated;
-- Both native paths retain their original source checks and ACL. New positive
-- APIs use SECURITY INVOKER, real log RLS and finite campaign-result metadata.
DO $native$
DECLARE target record;entry oid;found integer;core record;body text;definition text;native_body text;
BEGIN
 FOR target IN SELECT * FROM(VALUES
 ('get_email_stats_summary',ARRAY['2437c37d88c2a0ac76ba308d3aeea0f1'],'authorization_marketing_stats_summary'),
 ('get_email_stats_by_campaign',ARRAY['a00b3a513a4d419622ac756e5d97243a'],'authorization_marketing_stats_by_campaign'),
 ('get_email_stats_by_date',ARRAY['30749cd50ed102b052e4f0bda1aeada6','56137e874550c63999e268a9f669d53f'],'authorization_marketing_stats_by_date'),
 ('get_email_campaign_recipients',ARRAY['30554ff00e8bd4c6ae40ddae82f66b4c','379ecc65d94de3d92452d8b8f93a4f49'],'authorization_marketing_campaign_recipients')
 )t(name,hashes,api)LOOP
 SELECT min(p.oid::bigint)::oid,count(*)INTO entry,found FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=target.name;
 IF found<>1 THEN RAISE EXCEPTION 'Campaign result signature drift: %',target.name USING ERRCODE='55000';END IF;
 found:=0;
 FOR core IN SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid)definition,p.prosecdef,l.lanname
 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE private.authorization_native_branch_reviewed(p.oid,entry,target.hashes)
 AND(p.oid=entry OR p.pronamespace='private'::regnamespace AND p.proname IN('commercial_raw_rpc_'||entry::text,'commercial_rls_rpc_'||entry::text))
 ORDER BY p.proname DESC LOOP -- prima il ramo ristretto (20290823151000), confrontato col corpo ufficiale intatto
 found:=found+1;
 IF core.lanname='plpgsql'THEN
 body:=regexp_replace(core.prosrc,'BEGIN','BEGIN PERFORM public.authorization_marketing_results_guard(p_company_id,false);');
 ELSE body:='SELECT * FROM ('||regexp_replace(btrim(core.prosrc),';[[:space:]]*$','')||')native_result WHERE (SELECT public.authorization_marketing_results_guard(p_company_id,false))';END IF;
 EXECUTE replace(core.definition,core.prosrc,body);
 IF core.prosecdef THEN
 native_body:=replace(core.prosrc,'public.email_campaigns ec','private.authorization_marketing_campaign_results ec');
 IF target.name='get_email_campaign_recipients'THEN
 -- The new finite API uses the verified active-company/MCA eligibility above,
 -- rather than the historical primary-profile-only membership alternative.
 -- Two exact sources: the historical form contains the one documented
 -- profile comment. Preserve all remaining SQL, including timezone variants.
 native_body:=replace(native_body,$member$    AND (
      public.has_role(auth.uid(), 'super_admin'::public.app_role)
      OR p_company_id IN (
        -- profiles (user_roles non ha company_id; riferimento ambiguo col join)
        SELECT pr.company_id FROM public.profiles pr WHERE pr.id = auth.uid()
      )
    )$member$,'');
 native_body:=replace(native_body,$member$    AND (
      public.has_role(auth.uid(), 'super_admin'::public.app_role)
      OR p_company_id IN (
        SELECT pr.company_id FROM public.profiles pr WHERE pr.id = auth.uid()
      )
    )$member$,'');
 IF native_body=core.prosrc THEN RAISE EXCEPTION 'Campaign recipients membership source drift' USING ERRCODE='55000';END IF;
 END IF;

 IF core.lanname='plpgsql'THEN native_body:=regexp_replace(native_body,'BEGIN','BEGIN PERFORM public.authorization_marketing_results_guard(p_company_id,true);');
 ELSE native_body:='SELECT * FROM ('||regexp_replace(btrim(native_body),';[[:space:]]*$','')||')native_result WHERE (SELECT public.authorization_marketing_results_guard(p_company_id,true))';END IF;
 definition:=regexp_replace(replace(core.definition,core.prosrc,native_body),'CREATE OR REPLACE FUNCTION [^(]+\(','CREATE OR REPLACE FUNCTION public.'||target.api||'(');
 definition:=replace(definition,'SECURITY DEFINER','SECURITY INVOKER');EXECUTE definition;
 EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s)FROM PUBLIC,anon,authenticated,service_role',target.api,pg_get_function_identity_arguments(core.oid));
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s)TO authenticated',target.api,pg_get_function_identity_arguments(core.oid));
 END IF;
 END LOOP;
 IF found NOT IN(1,2) OR found<>(SELECT CASE WHEN count(*)=2 THEN 2 ELSE 1 END FROM pg_proc x WHERE x.pronamespace='private'::regnamespace AND x.proname IN('commercial_raw_rpc_'||entry::text,'commercial_rls_rpc_'||entry::text)) THEN RAISE EXCEPTION 'Campaign results source drift: %',target.name USING ERRCODE='55000';END IF;
 END LOOP;
END $native$;
COMMIT;
