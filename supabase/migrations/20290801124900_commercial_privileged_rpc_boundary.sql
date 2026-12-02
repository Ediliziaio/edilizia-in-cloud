-- A definer RPC can bypass table RLS even through a security-invoker view.
-- Preserve the original implementation privately. Restricted authenticated calls
-- run as their real invoker; encapsulated operations without sufficient grants
-- fail closed and need an explicit adapter. Legacy company calls retain their
-- original guarded implementation.
CREATE TABLE private.commercial_rpc_versions(signature text PRIMARY KEY,original_definition text NOT NULL,implementation text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON private.commercial_rpc_versions FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.commercial_rpc_restricted(p_company uuid DEFAULT NULL,p_entities uuid[] DEFAULT '{}') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid;company uuid;seen boolean:=false;configured boolean;
BEGIN
 IF coalesce(current_setting('role',true),'none') IN('none','') THEN RETURN false;END IF;
 actor:=private.commercial_verified_config_actor();
 FOR company IN SELECT DISTINCT id FROM(SELECT p_company id UNION SELECT id FROM public.companies WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.marketing_contacts WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.marketing_opportunities WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.marketing_calendars WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.appointments WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.quotes WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.orders WHERE id=ANY(p_entities)) targets WHERE id IS NOT NULL LOOP
  seen:=true;IF actor IS NOT NULL AND NOT private.commercial_member(actor,company) THEN RETURN true;END IF;configured:=EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb);
  IF configured AND(actor IS NULL OR NOT private.commercial_admin(actor,company)) THEN RETURN true;END IF;
 END LOOP;
 IF seen THEN RETURN false;END IF;
 -- A nullable company search can span all memberships. Do not select the legacy
 -- definer branch merely because the currently active tenant is unconfigured.
 IF actor IS NOT NULL AND EXISTS(SELECT 1 FROM public.companies c WHERE private.commercial_member(actor,c.id) AND NOT private.commercial_admin(actor,c.id) AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=c.id) OR EXISTS(SELECT 1 FROM public.marketing_calendars k WHERE k.company_id=c.id AND k.booking_settings IS NOT NULL AND k.booking_settings<>'null'::jsonb))) THEN RETURN true;END IF;
 IF NOT seen THEN
  FOR company IN SELECT c.id FROM public.companies c WHERE EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=c.id) OR EXISTS(SELECT 1 FROM public.marketing_calendars k WHERE k.company_id=c.id AND k.booking_settings IS NOT NULL AND k.booking_settings<>'null'::jsonb) LOOP
   IF actor IS NULL OR NOT private.commercial_admin(actor,company) THEN RETURN true;END IF;
  END LOOP;
 END IF;
 RETURN false;
END $$;
CREATE FUNCTION private.commercial_rpc_assert_legacy(p_company uuid DEFAULT NULL,p_entities uuid[] DEFAULT '{}') RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$BEGIN IF private.commercial_rpc_restricted(p_company,p_entities) THEN RAISE EXCEPTION 'This privileged operation requires a resource-aware adapter' USING ERRCODE='42501';END IF;END $$;
REVOKE ALL ON FUNCTION private.commercial_rpc_restricted(uuid,uuid[]),private.commercial_rpc_assert_legacy(uuid,uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.commercial_rpc_restricted(uuid,uuid[]),private.commercial_rpc_assert_legacy(uuid,uuid[]) TO authenticated,service_role;
-- Views are evaluated as their real invoker. An explicitly reviewed definer
-- function may still return opaque busy intervals without disclosing details.
DO $$DECLARE v record;BEGIN
 FOR v IN WITH RECURSIVE protected(oid) AS(
  SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN('r','p') AND private.commercial_database_table(c.relname)
  UNION SELECT r.ev_class FROM protected p JOIN pg_depend d ON d.refobjid=p.oid AND d.refclassid='pg_class'::regclass JOIN pg_rewrite r ON r.oid=d.objid AND d.classid='pg_rewrite'::regclass WHERE r.ev_class<>p.oid
 ) SELECT DISTINCT c.oid,c.relname FROM protected p JOIN pg_class c ON c.oid=p.oid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='v' AND n.nspname='public' LOOP
  EXECUTE format('ALTER VIEW public.%I SET(security_invoker=true)',v.relname);
 END LOOP;
END $$;
DO $$
DECLARE f record;arg record;definition text;raw_definition text;names text;reader boolean;raw_name text;guard_name text;rls_name text;arguments text;result text;calls text;outputs text;company_expression text;entities_expression text;input_index int;invoke_guard text;invoke_rls text;wrapper text;volatility text;strictness text;role_name text;table_names text;next_names text;iteration int;trusted_internal boolean;internal_prefix text;safe_identifiers boolean;added int;
BEGIN
 SELECT string_agg(c.relname,'|' ORDER BY c.relname) INTO names FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND((c.relkind IN('r','p') AND private.commercial_database_table(c.relname)) OR(c.relkind='v' AND EXISTS(SELECT 1 FROM pg_options_to_table(c.reloptions) o WHERE o.option_name='security_invoker' AND o.option_value IN('true','on'))));
 table_names:=names;
 -- Include definer bridges which call another protected RPC without mentioning
 -- a table themselves (for example the conversation unread-count badge).
 -- Invoker intermediates also propagate dependencies: a definer caller still
 -- supplies owner privileges through an invoker callee. Include legacy private
 -- helpers; the commercial helpers already have their own source/actor guards.
 -- Cache original definitions before any entrypoint is replaced. Token joins
 -- preserve the conservative whole-definition match, including headers, quoted
 -- SQL and comments, without repeatedly compiling a catalogue-sized alternation.
 CREATE TEMP TABLE pg_temp.commercial_rpc_catalog_snapshot ON COMMIT DROP AS
 SELECT p.oid,p.proname,pg_get_functiondef(p.oid) AS definition
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN('public','private') AND p.prokind='f'
 AND p.prolang IN(SELECT oid FROM pg_language WHERE lanname IN('sql','plpgsql'))
 AND p.prorettype NOT IN('trigger'::regtype,'event_trigger'::regtype)
 AND p.proname!~'^commercial_';
 CREATE UNIQUE INDEX ON pg_temp.commercial_rpc_catalog_snapshot(oid);
 SELECT NOT EXISTS(SELECT 1 FROM pg_temp.commercial_rpc_catalog_snapshot WHERE proname!~'^[A-Za-z0-9_]+$')
 AND NOT EXISTS(SELECT 1 FROM unnest(string_to_array(table_names,'|')) n WHERE n!~'^[A-Za-z0-9_]+$') INTO safe_identifiers;
 CREATE TEMP TABLE pg_temp.commercial_rpc_dependency_names(name text PRIMARY KEY,depth integer NOT NULL) ON COMMIT DROP;
 IF safe_identifiers THEN
  CREATE TEMP TABLE pg_temp.commercial_rpc_definition_tokens ON COMMIT DROP AS
  SELECT DISTINCT c.oid,lower(t.token[1]) AS token FROM pg_temp.commercial_rpc_catalog_snapshot c
  CROSS JOIN LATERAL regexp_matches(c.definition,'([[:alnum:]_]+)','g') t(token);
  CREATE INDEX ON pg_temp.commercial_rpc_definition_tokens(token,oid);
  INSERT INTO pg_temp.commercial_rpc_dependency_names SELECT DISTINCT n,0 FROM unnest(string_to_array(table_names,'|')) n;
  FOR iteration IN 1..16 LOOP
   INSERT INTO pg_temp.commercial_rpc_dependency_names(name,depth)
   SELECT DISTINCT c.proname,iteration FROM pg_temp.commercial_rpc_catalog_snapshot c
   JOIN pg_temp.commercial_rpc_definition_tokens t ON t.oid=c.oid
   JOIN pg_temp.commercial_rpc_dependency_names frontier ON lower(frontier.name)=t.token AND frontier.depth=iteration-1
   ON CONFLICT(name) DO NOTHING;
   GET DIAGNOSTICS added=ROW_COUNT;
   IF added=0 THEN EXIT;END IF;
   IF iteration=16 THEN RAISE EXCEPTION 'Privileged RPC dependency closure requires review';END IF;
  END LOOP;
 ELSE
  -- Preserve the exact historic regex semantics for unusual quoted identifiers.
  -- This rare fallback still computes pg_get_functiondef only once per routine.
  FOR iteration IN 1..16 LOOP
   SELECT table_names||coalesce('|'||string_agg(DISTINCT c.proname,'|' ORDER BY c.proname),'') INTO next_names
   FROM pg_temp.commercial_rpc_catalog_snapshot c WHERE c.definition~*('\m('||names||')\M');
   IF next_names=names THEN EXIT;END IF;names:=next_names;
   IF iteration=16 THEN RAISE EXCEPTION 'Privileged RPC dependency closure requires review';END IF;
  END LOOP;
  INSERT INTO pg_temp.commercial_rpc_dependency_names SELECT DISTINCT c.proname,0
  FROM pg_temp.commercial_rpc_catalog_snapshot c WHERE c.definition~*('\m('||names||')\M');
 END IF;
 FOR f IN SELECT p.*,p.oid::regprocedure::text AS signature,l.lanname,c.definition
 FROM pg_temp.commercial_rpc_catalog_snapshot c JOIN pg_proc p ON p.oid=c.oid
 JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
 WHERE n.nspname='public' AND p.prosecdef AND has_function_privilege('authenticated',p.oid,'EXECUTE')
 AND EXISTS(SELECT 1 FROM pg_temp.commercial_rpc_dependency_names d WHERE d.name=p.proname)
 AND(safe_identifiers OR c.definition~*('\m('||names||')\M')) ORDER BY p.oid LOOP
  -- Permission predicates used inside existing RLS are not data readers. Their
  -- result remains intersected with the new restrictive source policies.
  IF f.proname IN('contatti_seguiti_da_me','membri_mie_squadre','pipeline_nascoste','generate_quote_number','prossimo_numero_commessa','calendario_impegni_riservati','appuntamento_pubblico_da_token','odv_view_by_token','odv_reject_with_token','submit_public_reputation_review') THEN CONTINUE;END IF;
  IF EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_policy'::regclass AND d.refclassid='pg_proc'::regclass AND d.refobjid=f.oid) THEN CONTINUE;END IF;
  IF f.proname IN('get_metric','get_marketing_dashboard_stats','marketing_da_fare','silvio_tool_get_pipeline_forecast') THEN CONTINUE;END IF;
  reader:=true; -- RLS adds restrictions; the native operation and module checks remain intact.
  -- These existing trigger helpers produce only attribution predicates or enqueue
  -- consent-scoped conversion effects. Keep their trusted trigger/service path;
  -- generic data readers never receive this exception. JWT readers still use RLS.
  trusted_internal:=(f.proname IN('is_marketing_contact_meta_attributed','is_marketing_contact_google_attributed') AND f.prorettype='boolean'::regtype AND f.pronargs=1) OR (f.proname IN('enqueue_meta_crm_conversion_event','enqueue_google_ads_offline_conversion_event') AND f.prorettype='uuid'::regtype AND f.pronargs=4);
  raw_name:='commercial_raw_rpc_'||f.oid;guard_name:='commercial_guard_rpc_'||f.oid;rls_name:='commercial_rls_rpc_'||f.oid;arguments:=pg_get_function_arguments(f.oid);result:=pg_get_function_result(f.oid);calls:='';outputs:='';company_expression:='NULL::uuid';entities_expression:='ARRAY[]::uuid[]';input_index:=0;
  FOR arg IN SELECT t.type_oid,t.ord,coalesce(f.proargmodes[t.ord],'i'::"char") AS mode,f.proargnames[t.ord] AS name FROM unnest(coalesce(f.proallargtypes,f.proargtypes::oid[])) WITH ORDINALITY t(type_oid,ord) LOOP
   IF arg.mode IN('o','b') THEN outputs:=outputs||CASE WHEN outputs='' THEN '' ELSE ',' END||format('%I',arg.name);END IF;
   IF arg.mode IN('o','t') THEN CONTINUE;END IF;input_index:=input_index+1;calls:=calls||CASE WHEN calls='' THEN '' ELSE ',' END||CASE WHEN arg.mode='v' THEN 'VARIADIC ' ELSE '' END||'$'||input_index;
   IF arg.type_oid='uuid'::regtype THEN entities_expression:=entities_expression||'||ARRAY[$'||input_index||']::uuid[]';IF arg.name IN('p_company','p_company_id','_company_id','company_id','p_azienda','p_azienda_id') THEN company_expression:='$'||input_index;END IF;
   ELSIF arg.type_oid='uuid[]'::regtype THEN entities_expression:=entities_expression||'||coalesce($'||input_index||',ARRAY[]::uuid[])';END IF;
  END LOOP;
  IF company_expression='NULL::uuid' AND f.proname='arrivo_da_spuntare' THEN company_expression:='public.get_my_company_id()';END IF;
  -- This exact HR entrypoint has no UUID input but resolves its company with
  -- the same validated per-tab resolver. Preserve the tenant's native HR path
  -- without choosing it because a different company happens to be configured.
  IF company_expression='NULL::uuid' AND f.proname='hr_registro_squadre'
   AND f.pronargs=0 AND f.prorettype='jsonb'::regtype THEN
   company_expression:='public.get_effective_company_id()';
  END IF;
  -- The company-wide form has a NULL order ID; non-NULL entity IDs still
  -- participate in the ordinary membership/resource checks above.
  IF company_expression='NULL::uuid' AND f.oid IN(
   to_regprocedure('public.hr_registro_leggi_ore(uuid,date,date)'),
   to_regprocedure('public.ufficio_leggi_ore(uuid,date,date,boolean)'))
   AND f.prorettype='jsonb'::regtype THEN
   company_expression:='public.get_effective_company_id()';
  END IF;
  volatility:=CASE f.provolatile WHEN 'v' THEN 'VOLATILE' ELSE 'STABLE' END;strictness:=CASE WHEN f.proisstrict THEN 'STRICT' ELSE '' END;
  raw_definition:=replace(f.definition,format('FUNCTION public.%I(',f.proname),format('FUNCTION private.%I(',raw_name));IF raw_definition=f.definition THEN RAISE EXCEPTION 'RPC signature transformation failed: %',f.signature;END IF;EXECUTE raw_definition;
  IF NOT EXISTS(SELECT 1 FROM unnest(coalesce(f.proconfig,ARRAY[]::text[])) option WHERE option LIKE 'search_path=%') THEN EXECUTE format('ALTER FUNCTION private.%I(%s) SET search_path=public,pg_temp',raw_name,pg_get_function_identity_arguments(f.oid));END IF;
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',raw_name,pg_get_function_identity_arguments(f.oid));
  IF f.proretset THEN invoke_guard:=format('RETURN QUERY SELECT * FROM private.%I(%s); RETURN;',raw_name,calls);invoke_rls:=format('RETURN QUERY SELECT * FROM private.%I(%s); RETURN;',rls_name,calls);
  ELSIF outputs<>'' THEN invoke_guard:=format('SELECT * INTO %s FROM private.%I(%s); RETURN;',outputs,raw_name,calls);invoke_rls:=format('SELECT * INTO %s FROM private.%I(%s); RETURN;',outputs,rls_name,calls);
  ELSIF f.prorettype='void'::regtype THEN invoke_guard:=format('PERFORM private.%I(%s); RETURN;',raw_name,calls);invoke_rls:=format('PERFORM private.%I(%s); RETURN;',rls_name,calls);
  ELSE invoke_guard:=format('RETURN private.%I(%s);',raw_name,calls);invoke_rls:=format('RETURN private.%I(%s);',rls_name,calls);END IF;
  IF reader THEN
   definition:=replace(f.definition,format('FUNCTION public.%I(',f.proname),format('FUNCTION private.%I(',rls_name));definition:=regexp_replace(definition,'\mSECURITY[[:space:]]+DEFINER\M','SECURITY INVOKER','i');EXECUTE definition;
   IF NOT EXISTS(SELECT 1 FROM unnest(coalesce(f.proconfig,ARRAY[]::text[])) option WHERE option LIKE 'search_path=%') THEN EXECUTE format('ALTER FUNCTION private.%I(%s) SET search_path=public,pg_temp',rls_name,pg_get_function_identity_arguments(f.oid));END IF;
   EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION private.%I(%s) TO authenticated,service_role',rls_name,pg_get_function_identity_arguments(f.oid),rls_name,pg_get_function_identity_arguments(f.oid));
   internal_prefix:=CASE WHEN trusted_internal THEN 'IF coalesce(current_setting(''role'',true),'''')=''service_role'' OR pg_trigger_depth()>0 THEN '||invoke_guard||' END IF;' ELSE '' END;
   definition:=format('CREATE FUNCTION public.%I(%s) RETURNS %s LANGUAGE plpgsql %s %s SECURITY DEFINER SET search_path='''' AS $guard$ BEGIN %s PERFORM private.commercial_rpc_assert_legacy(%s,%s);%s END $guard$',guard_name,arguments,result,volatility,strictness,internal_prefix,company_expression,entities_expression,invoke_guard);EXECUTE definition;
   EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC,anon,authenticated,service_role',guard_name,pg_get_function_identity_arguments(f.oid));
   FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP IF has_function_privilege(role_name,f.oid,'EXECUTE') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO %I',guard_name,pg_get_function_identity_arguments(f.oid),role_name);END IF;END LOOP;
   IF f.proretset THEN invoke_guard:=format('RETURN QUERY SELECT * FROM public.%I(%s);RETURN;',guard_name,calls);ELSIF outputs<>'' THEN invoke_guard:=format('SELECT * INTO %s FROM public.%I(%s);RETURN;',outputs,guard_name,calls);ELSIF f.prorettype='void'::regtype THEN invoke_guard:=format('PERFORM public.%I(%s);RETURN;',guard_name,calls);ELSE invoke_guard:=format('RETURN public.%I(%s);',guard_name,calls);END IF;
   internal_prefix:=CASE WHEN trusted_internal THEN 'IF coalesce(current_setting(''role'',true),'''')=''service_role'' OR pg_trigger_depth()>0 THEN '||invoke_guard||' END IF;' ELSE '' END;
   wrapper:=format('BEGIN %s IF coalesce(current_setting(''role'',true),'''')=''anon'' AND auth.uid() IS NULL THEN %s END IF;IF private.commercial_rpc_restricted(%s,%s) THEN IF coalesce(current_setting(''role'',true),'''')<>''authenticated'' OR current_user<>''authenticated'' OR auth.uid() IS NULL THEN RAISE EXCEPTION ''Authenticated resource-aware reader required'' USING ERRCODE=''42501'';END IF;%s ELSE %s END IF;END',internal_prefix,invoke_guard,company_expression,entities_expression,invoke_rls,invoke_guard);
   definition:=format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE plpgsql %s %s SECURITY INVOKER SET search_path='''' AS $wrapper$ %s $wrapper$',f.proname,arguments,result,volatility,strictness,wrapper);
  ELSE
   definition:=format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE plpgsql %s %s SECURITY DEFINER SET search_path='''' AS $wrapper$ BEGIN PERFORM private.commercial_rpc_assert_legacy(%s,%s);%s END $wrapper$',f.proname,arguments,result,volatility,strictness,company_expression,entities_expression,invoke_guard);
  END IF;
  EXECUTE definition;INSERT INTO private.commercial_rpc_versions(signature,original_definition,implementation) VALUES(f.signature,f.definition,CASE WHEN reader THEN 'conditional_invoker' ELSE 'guarded_legacy' END);
 END LOOP;
END $$;
