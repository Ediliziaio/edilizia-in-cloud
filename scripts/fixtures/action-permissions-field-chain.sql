-- Disposable full-history replay ONLY. All identifiers/data are synthetic.
-- Replica mode seeds identity/domain rows; every tested call executes normal
-- RLS, guards, material callbacks, rollups and audit triggers. Always rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='40s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af160000-0000-4000-a000-000000000001','Field chain laboratory','field-chain@example.test','active','comped','native');
INSERT INTO auth.users(id,email)
 SELECT ('af160000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'field-chain-'||n||'@example.test' FROM generate_series(10,12)n;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT id,'af160000-0000-4000-a000-000000000001','Synthetic','Actor',email,false FROM auth.users WHERE id::text LIKE 'af160000-%';
INSERT INTO public.user_roles(user_id,role)
 SELECT id,CASE WHEN id='af160000-0000-4000-a000-000000000010' THEN 'company_admin'::public.app_role
 WHEN id='af160000-0000-4000-a000-000000000011' THEN 'employee'::public.app_role ELSE 'company_staff'::public.app_role END
 FROM public.profiles WHERE id::text LIKE 'af160000-%';
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_orders,can_edit_orders,can_view_costs,can_view_order_amounts,can_view_margins,can_manage_purchasing)
 SELECT id,company_id,false,true,id='af160000-0000-4000-a000-000000000012',id='af160000-0000-4000-a000-000000000012',false,false,false,false
 FROM public.profiles WHERE id IN('af160000-0000-4000-a000-000000000011','af160000-0000-4000-a000-000000000012');
INSERT INTO public.marketing_pipelines(id,company_id,name)
 VALUES('af160000-0000-4000-a000-000000000020','af160000-0000-4000-a000-000000000001','Private source');
INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode)
 VALUES('af160000-0000-4000-a000-000000000001','pipeline','af160000-0000-4000-a000-000000000020','admin');
INSERT INTO public.orders(id,company_id,description,total_amount,commercial_pipeline_id)
 VALUES('af160000-0000-4000-a000-000000000030','af160000-0000-4000-a000-000000000001','Assigned private-source work',100,'af160000-0000-4000-a000-000000000020'),
 ('af160000-0000-4000-a000-000000000031','af160000-0000-4000-a000-000000000001','Office inherited work',200,NULL);
INSERT INTO public.order_work_phases(id,company_id,order_id,name,position,status,percentuale)
 SELECT ('af160000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af160000-0000-4000-a000-000000000001',
 CASE WHEN n=42 THEN 'af160000-0000-4000-a000-000000000031'::uuid ELSE 'af160000-0000-4000-a000-000000000030'::uuid END,
 'Synthetic phase '||n,n,'in_corso',0 FROM generate_series(40,42)n;
INSERT INTO public.order_work_subphases(id,phase_id,name,position,peso,fatta,percentuale)
 SELECT ('af160000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,('af160000-0000-4000-a000-'||lpad((n-10)::text,12,'0'))::uuid,
 'Synthetic child '||n,0,1,false,0 FROM generate_series(50,52)n;
INSERT INTO public.employees(id,company_id,user_id,first_name,last_name,is_active)
 VALUES('af160000-0000-4000-a000-000000000060','af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000011','Synthetic','Worker',true);
INSERT INTO public.order_employees(order_id,employee_id,phase_id)
 VALUES('af160000-0000-4000-a000-000000000030','af160000-0000-4000-a000-000000000060','af160000-0000-4000-a000-000000000040');
INSERT INTO public.order_campo_assignments(company_id,order_id,user_id,role_type,da_lavori)
 VALUES('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000030','af160000-0000-4000-a000-000000000011','employee',true);
INSERT INTO public.order_campo_assignments(company_id,order_id,user_id,role_type)
 VALUES('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031','af160000-0000-4000-a000-000000000012','employee');
INSERT INTO public.company_fasi_settings(company_id,chi_spunta)
 VALUES('af160000-0000-4000-a000-000000000001','tutti');
-- A separate plain-source assignment proves report eligibility independently
-- from the private-source operational projection and its read-only headers.
INSERT INTO public.order_campo_assignments(company_id,order_id,user_id,role_type,da_lavori)
 VALUES('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031','af160000-0000-4000-a000-000000000011','employee',false);
SET LOCAL session_replication_role=origin;

-- Test-only readiness inside a rolled-back transaction. Never a migration or
-- permission-helper replacement. Both physical relations retain every trigger.
CREATE TEMP TABLE field_chain_unrelated_bindings AS
 SELECT action_id,to_jsonb(a) AS configuration FROM private.authorization_actions a
 WHERE action_id NOT IN('trasversale.5.1','trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7');
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned']
 WHERE action_id IN('trasversale.5.1','trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7');
DO $chain_catalog$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid IN('public.order_work_phases'::regclass,'public.order_work_subphases'::regclass)
 AND NOT tgisinternal AND tgenabled NOT IN('O','A')) THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_NATIVE_TRIGGER_DISABLED';END IF;
 IF (SELECT count(*) FROM pg_trigger WHERE tgrelid IN('public.order_work_phases'::regclass,'public.order_work_subphases'::regclass) AND NOT tgisinternal)<20 THEN
  RAISE EXCEPTION 'EIC_AUTH_FIELD_NATIVE_CHAIN_MISSING';END IF;
END $chain_catalog$;

-- Bounded failure diagnostics: routine names and original entrypoint metadata
-- only. Never print SQL definitions, arguments, CONTEXT lines or row payloads.
CREATE FUNCTION pg_temp.field_chain_diagnostic(stage text,code text,context text) RETURNS text LANGUAGE sql AS $diag$
 WITH frames AS (SELECT DISTINCT m[1] AS routine FROM regexp_matches(context,'(?:PL/pgSQL|SQL) function ([a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?)','g')m),
 names AS(SELECT f.routine,substring(f.routine from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)$') AS original_oid FROM frames f)
 SELECT 'EIC_AUTH_FIELD_'||stage||' code='||code||' routines='||coalesce(string_agg(n.routine||coalesce(':'||p.oid::regprocedure::text,''),',' ORDER BY n.routine),'none')
 FROM names n LEFT JOIN pg_proc p ON p.oid=CASE WHEN n.original_oid IS NOT NULL THEN n.original_oid::oid END;
$diag$;

-- Office inheritance: a metadata-only save must not revoke a real native edit.
SET LOCAL request.headers='{"x-azienda-scheda":"af160000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af160000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af160000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $office_before$
DECLARE diagnostic_context text;affected integer;
BEGIN
 IF NOT public.has_permission_for_company(auth.uid(),'can_view_orders','af160000-0000-4000-a000-000000000001')
 OR NOT public.has_permission_for_company(auth.uid(),'can_edit_orders','af160000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_OFFICE_BASELINE';END IF;
 IF public.authorization_field_sites('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031')->'rows'->0->>'id' IS DISTINCT FROM 'af160000-0000-4000-a000-000000000031' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_OFFICE_BASELINE_SITE_HEADER';END IF;
 IF public.authorization_field_site_headers('af160000-0000-4000-a000-000000000001',ARRAY['af160000-0000-4000-a000-000000000031']::uuid[])->0->>'description' IS DISTINCT FROM 'Office inherited work' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_OFFICE_HEADER_LABEL';END IF;
 UPDATE public.order_work_phases SET foto_urls=jsonb_build_array('data:image/gif;base64,synthetic') WHERE id='af160000-0000-4000-a000-000000000042';
 GET DIAGNOSTICS affected=ROW_COUNT;IF affected<>1 THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_OFFICE_PHOTO_CONFIRMATION';END IF;
 IF public.authorization_field_photo_command('af160000-0000-4000-a000-000000000042',ARRAY['data:image/gif;base64,atomic'],ARRAY['data:image/gif;base64,synthetic'])->>'photo_count' IS DISTINCT FROM '1' THEN
  RAISE EXCEPTION 'EIC_AUTH_FIELD_OFFICE_ATOMIC_PHOTO';END IF;
 PERFORM public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000052',true);
EXCEPTION WHEN OTHERS THEN
 GET STACKED DIAGNOSTICS diagnostic_context=PG_EXCEPTION_CONTEXT;
 RAISE EXCEPTION '%',pg_temp.field_chain_diagnostic('OFFICE_BEFORE',SQLSTATE,diagnostic_context);
END $office_before$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_cruscotto.1":{"decision":"deny","scope":"legacy"}}}'
 WHERE user_id='af160000-0000-4000-a000-000000000012' AND company_id='af160000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $office_after$
DECLARE diagnostic_context text;affected integer;
BEGIN
 IF NOT public.has_permission_for_company(auth.uid(),'can_view_orders','af160000-0000-4000-a000-000000000001')
 OR NOT public.has_permission_for_company(auth.uid(),'can_edit_orders','af160000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_OFFICE_METADATA_REGRESSION';END IF;
 IF public.authorization_field_sites('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031')->'rows'->0->>'id' IS DISTINCT FROM 'af160000-0000-4000-a000-000000000031' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_OFFICE_METADATA_REGRESSION_SITE_HEADER';END IF;
 IF public.authorization_field_site_headers('af160000-0000-4000-a000-000000000001',ARRAY['af160000-0000-4000-a000-000000000031']::uuid[])->0->>'description' IS DISTINCT FROM 'Office inherited work' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_OFFICE_METADATA_HEADER_LABEL';END IF;
 UPDATE public.order_work_phases SET foto_urls=jsonb_build_array('data:image/gif;base64,synthetic') WHERE id='af160000-0000-4000-a000-000000000042';
 GET DIAGNOSTICS affected=ROW_COUNT;IF affected<>1 THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_OFFICE_PHOTO_CONFIRMATION';END IF;
 PERFORM public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000052',false);
EXCEPTION WHEN OTHERS THEN
 GET STACKED DIAGNOSTICS diagnostic_context=PG_EXCEPTION_CONTEXT;
 RAISE EXCEPTION '%',pg_temp.field_chain_diagnostic('OFFICE_AFTER',SQLSTATE,diagnostic_context);
END $office_after$;
RESET ROLE;

UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"trasversale.5.1":{"decision":"allow","scope":"assigned"},"trasversale.5.2":{"decision":"allow","scope":"assigned"},"trasversale.5.3":{"decision":"allow","scope":"assigned"},"trasversale.5.4":{"decision":"allow","scope":"assigned"},"trasversale.5.7":{"decision":"deny","scope":"assigned"}}}'
 WHERE user_id='af160000-0000-4000-a000-000000000011' AND company_id='af160000-0000-4000-a000-000000000001';
SET LOCAL request.jwt.claim.sub='af160000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"af160000-0000-4000-a000-000000000011","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $worker_complete$
DECLARE phases jsonb;result jsonb;diagnostic_context text;affected integer;
BEGIN
 IF public.commercial_can_access('af160000-0000-4000-a000-000000000001','pipeline','af160000-0000-4000-a000-000000000020','view') THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_PRIVATE_SOURCE_VISIBLE';END IF;
 UPDATE public.order_work_phases SET foto_urls='[]'::jsonb WHERE id='af160000-0000-4000-a000-000000000041';
 GET DIAGNOSTICS affected=ROW_COUNT;IF affected<>0 THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_FOREIGN_PHOTO_RAW_WRITE';END IF;
 result:=public.programmazione_miei_cantieri();
 IF jsonb_array_length(result)<>2 OR result->0->>'id'<>'af160000-0000-4000-a000-000000000030' OR result->1->>'id'<>'af160000-0000-4000-a000-000000000031' OR result->0 ? 'total_amount' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_NATIVE_SITE_RPC';END IF;
 result:=public.authorization_field_sites('af160000-0000-4000-a000-000000000001');
 IF result->>'mode'<>'assigned' OR jsonb_array_length(result->'rows')<>2 OR result->'rows'->0->>'id'<>'af160000-0000-4000-a000-000000000030'
 OR result->'rows'->0->'order' ?| ARRAY['total_amount','commercial_pipeline_id','customer_id','total_cost'] THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_ASSIGNED_SITE_HEADER';END IF;
 result:=public.authorization_field_site_headers('af160000-0000-4000-a000-000000000001',ARRAY['af160000-0000-4000-a000-000000000030']::uuid[]);
 IF jsonb_array_length(result)<>1 OR result->0->>'description' IS DISTINCT FROM 'Assigned private-source work' OR(SELECT count(*) FROM jsonb_object_keys(result->0))<>4 THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_ASSIGNED_HEADER_LABEL';END IF;
 phases:=public.authorization_field_phases('af160000-0000-4000-a000-000000000030');
 IF jsonb_array_length(phases)<>1 OR phases->0->>'id'<>'af160000-0000-4000-a000-000000000040' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_ASSIGNED_PHASE_BOUNDARY';END IF;
 result:=public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000050',true);
 IF result->>'complete'<>'true' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_STATE_NOT_CONFIRMED';END IF;
 -- Duplicate confirmation is authorized but must not execute a second write.
 PERFORM public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000050',true);
 BEGIN
  PERFORM public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000050',false);
  RAISE EXCEPTION 'EIC_AUTH_FIELD_REOPEN_DENIAL_BYPASSED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  PERFORM public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000051',true);
  RAISE EXCEPTION 'EIC_AUTH_FIELD_FOREIGN_ASSIGNMENT_WRITTEN';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
EXCEPTION WHEN OTHERS THEN
 GET STACKED DIAGNOSTICS diagnostic_context=PG_EXCEPTION_CONTEXT;
 RAISE EXCEPTION '%',pg_temp.field_chain_diagnostic('WORKER_COMPLETE',SQLSTATE,diagnostic_context);
END $worker_complete$;
RESET ROLE;
DO $stored_complete$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_work_subphases WHERE id='af160000-0000-4000-a000-000000000050' AND fatta AND percentuale=100 AND fatta_da='af160000-0000-4000-a000-000000000011')
 OR NOT EXISTS(SELECT 1 FROM public.order_work_phases WHERE id='af160000-0000-4000-a000-000000000040' AND status='completata' AND percentuale=100)
 THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_NATIVE_ROLLUP_OR_STAMP';END IF;
 IF (SELECT count(*) FROM public.automation_trigger_events WHERE company_id='af160000-0000-4000-a000-000000000001'
  AND trigger_event='site_phase_completed' AND payload->>'phase_id'='af160000-0000-4000-a000-000000000040')<>1 THEN
  RAISE EXCEPTION 'EIC_AUTH_FIELD_NATIVE_EVENT_DUPLICATED';END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_field_progress_context) THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_PROGRESS_CONTEXT_LEAKED';END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_field_mutation_frames) THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_MUTATION_CONTEXT_LEAKED';END IF;
 -- A fine replay la guardia globale deve corrispondere esattamente a main 20291229190000.
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='private.commercial_scope_guard()'::regprocedure) IS DISTINCT FROM '4098f954e53476670f8bc37f7c8b47a8'
 OR (SELECT strpos(prosrc,'email_cambia_solo_esito') FROM pg_proc WHERE oid='private.authorization_orders_field_progress_scope_guard()'::regprocedure) IS DISTINCT FROM 0 THEN
  RAISE EXCEPTION 'EIC_AUTH_FIELD_GLOBAL_GUARD_CHANGED';END IF;
END $stored_complete$;
SET LOCAL ROLE authenticated;
DO $report_before_header_deny$
DECLARE diagnostic_context text;result jsonb;confirmed uuid;
BEGIN
 result:=public.authorization_field_report_preflight('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031');
 IF result->>'assigned'<>'true' OR result->>'actor'<>'af160000-0000-4000-a000-000000000011' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_REPORT_BASELINE_ASSIGNMENT';END IF;
 INSERT INTO public.campo_rapportini_visibili(id,company_id,order_id,user_id,role_type,data_lavoro,stato,descrizione_lavori,ore_lavorate,invio_operazione_id)
 VALUES('af160000-0000-4000-a000-000000000070','af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031','af160000-0000-4000-a000-000000000011','employee',current_date,'bozza','Synthetic report eligibility baseline',1,'af160000-0000-4000-a000-000000000071')
 RETURNING id INTO confirmed;
 IF confirmed IS DISTINCT FROM 'af160000-0000-4000-a000-000000000070'::uuid THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_REPORT_BASELINE_NOT_CONFIRMED';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.campo_rapportini_visibili WHERE id=confirmed AND invio_operazione_id='af160000-0000-4000-a000-000000000071') THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_REPORT_BASELINE_RECEIPT';END IF;
EXCEPTION WHEN OTHERS THEN
 GET STACKED DIAGNOSTICS diagnostic_context=PG_EXCEPTION_CONTEXT;
 RAISE EXCEPTION '%',pg_temp.field_chain_diagnostic('REPORT_BASELINE',SQLSTATE,diagnostic_context);
END $report_before_header_deny$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,trasversale.5.4,decision}','"deny"')
 WHERE user_id='af160000-0000-4000-a000-000000000011' AND company_id='af160000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $raw_state_deny$
DECLARE diagnostic_context text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_work_phases WHERE id='af160000-0000-4000-a000-000000000042') THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_RAW_STATE_BASELINE_NOT_VISIBLE';END IF;
 BEGIN
  UPDATE public.order_work_phases SET status='completata',percentuale=100 WHERE id='af160000-0000-4000-a000-000000000042';
  RAISE EXCEPTION 'EIC_AUTH_FIELD_RAW_STATE_DENY_BYPASSED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  UPDATE public.order_work_phases SET status=status WHERE id='af160000-0000-4000-a000-000000000042';
  RAISE EXCEPTION 'EIC_AUTH_FIELD_RAW_STATE_NOOP_DENY_BYPASSED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
EXCEPTION WHEN OTHERS THEN
 GET STACKED DIAGNOSTICS diagnostic_context=PG_EXCEPTION_CONTEXT;
 RAISE EXCEPTION '%',pg_temp.field_chain_diagnostic('RAW_STATE_DENY',SQLSTATE,diagnostic_context);
END $raw_state_deny$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,trasversale.5.4,decision}','"allow"')
 WHERE user_id='af160000-0000-4000-a000-000000000011' AND company_id='af160000-0000-4000-a000-000000000001';
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,trasversale.5.7,decision}','"allow"')
 WHERE user_id='af160000-0000-4000-a000-000000000011' AND company_id='af160000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
SELECT public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000050',false);
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,trasversale.5.1,decision}','"deny"') WHERE user_id='af160000-0000-4000-a000-000000000011' AND company_id='af160000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $site_deny$
DECLARE result jsonb;affected integer;diagnostic_context text;
BEGIN
 BEGIN
  PERFORM public.programmazione_miei_cantieri();RAISE EXCEPTION 'EIC_AUTH_FIELD_OLD_SITE_DENY_BYPASSED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  PERFORM public.authorization_field_site_headers('af160000-0000-4000-a000-000000000001',ARRAY['af160000-0000-4000-a000-000000000030']::uuid[]);RAISE EXCEPTION 'EIC_AUTH_FIELD_HEADER_LABEL_DENY_BYPASSED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF EXISTS(SELECT 1 FROM public.orders WHERE id='af160000-0000-4000-a000-000000000030') THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_RAW_SITE_DENY_BYPASSED';END IF;
 result:=public.authorization_field_report_preflight('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031');
 IF result->>'assigned'<>'true' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_REPORT_HEADER_DENY_COUPLED';END IF;
 UPDATE public.campo_rapportini_visibili SET descrizione_lavori='Synthetic report eligible after header denial',invio_operazione_id='af160000-0000-4000-a000-000000000072'
 WHERE id='af160000-0000-4000-a000-000000000070';
 GET DIAGNOSTICS affected=ROW_COUNT;IF affected<>1 THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_REPORT_HEADER_DENY_WRITE';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.campo_rapportini_visibili WHERE id='af160000-0000-4000-a000-000000000070' AND invio_operazione_id='af160000-0000-4000-a000-000000000072') THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_REPORT_HEADER_DENY_RECEIPT';END IF;
EXCEPTION WHEN OTHERS THEN
 GET STACKED DIAGNOSTICS diagnostic_context=PG_EXCEPTION_CONTEXT;
 RAISE EXCEPTION '%',pg_temp.field_chain_diagnostic('REPORT_HEADER_DENY',SQLSTATE,diagnostic_context);
END $site_deny$;
RESET ROLE;
DO $stored_reopen$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_work_subphases WHERE id='af160000-0000-4000-a000-000000000050' AND NOT fatta AND percentuale=0 AND fatta_da IS NULL AND fatta_il IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.order_work_phases WHERE id='af160000-0000-4000-a000-000000000040' AND status<>'completata' AND percentuale=0)
 THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_NATIVE_REOPEN_ROLLUP';END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_field_progress_context) THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_PROGRESS_CONTEXT_LEAKED';END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_field_mutation_frames) THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_MUTATION_CONTEXT_LEAKED';END IF;
 IF EXISTS(SELECT 1 FROM field_chain_unrelated_bindings before_state FULL JOIN (
   SELECT action_id,to_jsonb(a) AS configuration FROM private.authorization_actions a
   WHERE action_id NOT IN('trasversale.5.1','trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7')
  ) after_state USING(action_id) WHERE before_state.configuration IS DISTINCT FROM after_state.configuration)
 THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_UNRELATED_BINDINGS_CHANGED';END IF;
END $stored_reopen$;

SAVEPOINT report_progress_rules;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id='trasversale.5.5';
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,trasversale.5.5}','{"decision":"deny","scope":"assigned"}')
 WHERE user_id='af160000-0000-4000-a000-000000000011' AND company_id='af160000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $report_progress_deny$
DECLARE diagnostic_context text;receipt jsonb;
BEGIN
 receipt:=public.authorization_field_progress_permissions('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031',ARRAY['af160000-0000-4000-a000-000000000042']::uuid[]);
 IF receipt->>'mode'<>'explicit' OR receipt->>'order_progress'<>'false' OR receipt->'phases'->0->>'progress'<>'false' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_PROGRESS_DENY_EXPLANATION';END IF;
 BEGIN
  UPDATE public.campo_rapportini_visibili SET fasi_lavorate='[{"phase_id":"af160000-0000-4000-a000-000000000042","sottofasi_avanzate":[{"id":"af160000-0000-4000-a000-000000000052","quantita":2}]}]'
   WHERE id='af160000-0000-4000-a000-000000000070';
  RAISE EXCEPTION 'EIC_AUTH_FIELD_REPORT_PROGRESS_DENY_BYPASSED';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM NOT LIKE 'Non puoi dichiarare nuovi avanzamenti.%' THEN RAISE;END IF;
 END;
 -- Parent percentage here is the aggregate of the state ticks; native approval
 -- ignores it when children exist. It must not be mistaken for measurement.
 UPDATE public.campo_rapportini_visibili SET fasi_lavorate='[{"phase_id":"af160000-0000-4000-a000-000000000042","percentuale":100,"sottofasi_fatte":["af160000-0000-4000-a000-000000000052"]}]',ore_lavorate=2
  WHERE id='af160000-0000-4000-a000-000000000070';
 IF NOT FOUND THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_REPORT_HOURS_STATE_BLOCKED';END IF;
EXCEPTION WHEN OTHERS THEN
 GET STACKED DIAGNOSTICS diagnostic_context=PG_EXCEPTION_CONTEXT;
 RAISE EXCEPTION '%',pg_temp.field_chain_diagnostic('REPORT_PROGRESS_DENY',SQLSTATE,diagnostic_context);
END $report_progress_deny$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,trasversale.5.5,decision}','"allow"')
 WHERE user_id='af160000-0000-4000-a000-000000000011' AND company_id='af160000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $report_progress_allow$
DECLARE diagnostic_context text;receipt jsonb;
BEGIN
 receipt:=public.authorization_field_progress_permissions('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031',ARRAY['af160000-0000-4000-a000-000000000042']::uuid[]);
 IF receipt->>'mode'<>'explicit' OR receipt->>'order_progress'<>'true' OR receipt->'phases'->0->>'progress'<>'true' THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_PROGRESS_ALLOW_EXPLANATION';END IF;
 UPDATE public.campo_rapportini_visibili SET fasi_lavorate='[{"phase_id":"af160000-0000-4000-a000-000000000042","sottofasi_avanzate":[{"id":"af160000-0000-4000-a000-000000000052","quantita":2}]}]'
  WHERE id='af160000-0000-4000-a000-000000000070';
 IF NOT FOUND THEN RAISE EXCEPTION 'EIC_AUTH_FIELD_REPORT_PROGRESS_ALLOW_BLOCKED';END IF;
EXCEPTION WHEN OTHERS THEN
 GET STACKED DIAGNOSTICS diagnostic_context=PG_EXCEPTION_CONTEXT;
 RAISE EXCEPTION '%',pg_temp.field_chain_diagnostic('REPORT_PROGRESS_ALLOW',SQLSTATE,diagnostic_context);
END $report_progress_allow$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,trasversale.5.5,decision}','"deny"')
 WHERE user_id='af160000-0000-4000-a000-000000000011' AND company_id='af160000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
UPDATE public.campo_rapportini_visibili SET ore_lavorate=3,fasi_lavorate=fasi_lavorate WHERE id='af160000-0000-4000-a000-000000000070';
RESET ROLE;
ROLLBACK TO SAVEPOINT report_progress_rules;
RELEASE SAVEPOINT report_progress_rules;

-- Final administrative contract: the real permission API, native Storage
-- policies, photo metadata command and existing whole-order coordinator.
SAVEPOINT field_administrative_contract;
UPDATE private.authorization_actions SET binding_ready=true WHERE action_id=ANY(ARRAY[
 'trasversale.5.1','trasversale.5.2','trasversale.5.3','trasversale.5.4',
 'trasversale.5.5','trasversale.5.6','trasversale.5.7','trasversale.5.8']);
SET LOCAL request.jwt.claim.sub='af160000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af160000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $field_administrative_grants$
DECLARE revision bigint;changes jsonb;
BEGIN
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions WHERE user_id='af160000-0000-4000-a000-000000000011';
 SELECT jsonb_object_agg('trasversale.5.'||n,jsonb_build_object('decision','allow','scope','assigned')) INTO changes FROM generate_series(1,8)n;
 PERFORM public.authorization_save_user('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000011',revision,'{}',changes);
END $field_administrative_grants$;
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af160000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"af160000-0000-4000-a000-000000000011","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $field_photo_upload$
DECLARE receipt jsonb;path text:='af160000-0000-4000-a000-000000000001/af160000-0000-4000-a000-000000000031/fasi/af160000-0000-4000-a000-000000000042/1700000000000_native.jpg';
BEGIN
 receipt:=public.authorization_field_photo_permissions('af160000-0000-4000-a000-000000000001',ARRAY['af160000-0000-4000-a000-000000000042'::uuid]);
 IF receipt->'phases'->0->>'allowed'<>'true' THEN RAISE EXCEPTION 'Native assigned photo was not explained as writable';END IF;
 INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',path);
 receipt:=public.authorization_field_photo_command('af160000-0000-4000-a000-000000000042',ARRAY['https://local.example.test/storage/v1/object/public/campo-rapportini/'||path],'{}');
 IF receipt->>'added'<>'1' THEN RAISE EXCEPTION 'Native assigned photo metadata not confirmed';END IF;
 BEGIN
  PERFORM public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000051',true);
  RAISE EXCEPTION 'Whole-order grant invented a coordinator role';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $field_photo_upload$;
RESET ROLE;
UPDATE public.order_campo_assignments SET is_capocantiere=true
 WHERE order_id='af160000-0000-4000-a000-000000000030' AND user_id='af160000-0000-4000-a000-000000000011';
SET LOCAL ROLE authenticated;
DO $field_coordinator_native$
DECLARE receipt jsonb;
BEGIN
 receipt:=public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000051',true);
 IF receipt->>'complete'<>'true' THEN RAISE EXCEPTION 'Native coordinator did not reach sibling phase';END IF;
END $field_coordinator_native$;
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af160000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af160000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $field_revoke_photos_coordination$
DECLARE revision bigint;
BEGIN
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions WHERE user_id='af160000-0000-4000-a000-000000000011';
 PERFORM public.authorization_save_user('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000011',revision,'{}',
  '{"trasversale.5.6":{"decision":"deny","scope":"assigned"},"trasversale.5.8":{"decision":"deny","scope":"assigned"}}');
END $field_revoke_photos_coordination$;
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af160000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"af160000-0000-4000-a000-000000000011","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $field_photo_storage_denied$
BEGIN
 BEGIN
  INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini','af160000-0000-4000-a000-000000000001/af160000-0000-4000-a000-000000000031/fasi/af160000-0000-4000-a000-000000000042/1700000000001_denied.jpg');
  RAISE EXCEPTION 'Photo denial reached Storage only after upload';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  PERFORM public.authorization_field_photo_command('af160000-0000-4000-a000-000000000042',ARRAY['denied'],'{}');
  RAISE EXCEPTION 'Photo denial was bypassed through metadata';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  PERFORM public.authorization_field_state_command('subphase','af160000-0000-4000-a000-000000000051',false);
  RAISE EXCEPTION 'Coordinator denial left sibling reopening available';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $field_photo_storage_denied$;
RESET ROLE;
DO $field_contract_preserved$
BEGIN
 IF EXISTS(SELECT 1 FROM storage.objects WHERE name LIKE 'af160000-%denied.jpg') THEN RAISE EXCEPTION 'Denied field upload persisted';END IF;
 IF EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af160000-0000-4000-a000-000000000011' AND(can_edit_orders OR can_view_order_amounts OR can_view_costs)) THEN
  RAISE EXCEPTION 'Field controls promoted office capabilities';END IF;
END $field_contract_preserved$;
ROLLBACK TO field_administrative_contract;
RELEASE field_administrative_contract;
SELECT 'field_administrative_contract PASS' AS result;


-- Follow-up 169500: actual native INSERT authority, plus finite service actor
-- reads/writes. No permissive policy is added and every native trigger stays on.
SAVEPOINT field_channels_contract;
UPDATE private.authorization_actions SET binding_ready=true WHERE action_id=ANY(ARRAY[
 'trasversale.5.2','trasversale.5.4','trasversale.5.6','trasversale.5.8']);
INSERT INTO public.user_roles(user_id,role) VALUES('af160000-0000-4000-a000-000000000011','company_staff');
UPDATE public.staff_permissions SET can_view_orders=true,can_edit_orders=true,can_view_costs=true,can_view_order_amounts=true,can_view_margins=true,
 action_permissions='{"version":1,"actions":{"trasversale.5.6":{"decision":"deny","scope":"assigned"}}}'
 WHERE user_id='af160000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claim.sub='af160000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"af160000-0000-4000-a000-000000000011","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $field_insert_photos$
BEGIN
 -- This must succeed with the real historical FOR ALL office policy. A
 -- failed positive control cannot masquerade as proof of the photo denial.
 INSERT INTO public.order_work_phases(id,company_id,order_id,name)
 VALUES('af160000-0000-4000-a000-000000000080','af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031','Native default phase');
 INSERT INTO public.order_work_phases(id,company_id,order_id,name,foto_urls)
 VALUES('af160000-0000-4000-a000-000000000081','af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031','Native JSON null phase','null'),
 ('af160000-0000-4000-a000-000000000082','af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031','Native default phase','[]');
 BEGIN
  INSERT INTO public.order_work_phases(id,company_id,order_id,name,foto_urls)
  VALUES('af160000-0000-4000-a000-000000000084','af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031','Native SQL NULL rejection',NULL);
  RAISE EXCEPTION 'Photo fixture lost the native NOT NULL constraint';
 EXCEPTION WHEN not_null_violation THEN NULL;END;
 BEGIN
  INSERT INTO public.order_work_phases(id,company_id,order_id,name,foto_urls)
  VALUES('af160000-0000-4000-a000-000000000083','af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031','Denied valued photos','["forged"]');
  RAISE EXCEPTION 'Photo INSERT bypassed an explicit field denial';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM<>'Non puoi inserire foto in questa fase.' THEN RAISE;END IF;
 END;
 BEGIN
  PERFORM public.authorization_field_whatsapp_phases('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000010','af160000-0000-4000-a000-000000000031');
  RAISE EXCEPTION 'Authenticated caller reached another service actor';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $field_insert_photos$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"trasversale.5.6":{"decision":"inherit","scope":"assigned"}}}'
 WHERE user_id='af160000-0000-4000-a000-000000000011';
SET LOCAL ROLE authenticated;
INSERT INTO public.order_work_phases(id,company_id,order_id,name,foto_urls)
 VALUES('af160000-0000-4000-a000-000000000083','af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000031','Inherited photo phase','["native"]');
RESET ROLE;
-- Remove all native child work from the plain assigned phase so the same
-- original service completion can be tested without fabricating a rollup.
DELETE FROM public.order_work_subphases WHERE phase_id='af160000-0000-4000-a000-000000000042';
UPDATE public.order_work_phases SET status='in_corso',percentuale=0,completata_da=NULL,completata_il=NULL
 WHERE id='af160000-0000-4000-a000-000000000042';
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"trasversale.5.2":{"decision":"allow","scope":"assigned"},"trasversale.5.4":{"decision":"allow","scope":"assigned"},"trasversale.5.6":{"decision":"deny","scope":"assigned"}}}'
 WHERE user_id='af160000-0000-4000-a000-000000000011';
-- Genuine service entry: no impersonation of the actor in auth.uid().
SET LOCAL request.jwt.claim.sub='';
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL request.jwt.claim.role='service_role';
SET LOCAL ROLE service_role;
DO $field_service_phase$
DECLARE receipt jsonb;row jsonb;
BEGIN
 receipt:=public.authorization_field_whatsapp_phases('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000011','af160000-0000-4000-a000-000000000031');
 SELECT value INTO row FROM jsonb_array_elements(receipt->'phases') WHERE value->>'id'='af160000-0000-4000-a000-000000000042';
 IF row IS NULL OR row->>'can_complete'<>'true' OR row->>'can_photo'<>'false' THEN RAISE EXCEPTION 'Service did not separate state and photo authority';END IF;
 -- Another assigned site has only phase40 assigned. A materialized site row
 -- must not reveal phase41 in a name-ambiguity list.
 receipt:=public.authorization_field_whatsapp_phases('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000011','af160000-0000-4000-a000-000000000030');
 IF jsonb_array_length(receipt->'phases')<>1 OR receipt->'phases'->0->>'id'<>'af160000-0000-4000-a000-000000000040' THEN
  RAISE EXCEPTION 'Service phase reader leaked a sibling assignment';END IF;
 receipt:=public.authorization_field_whatsapp_complete('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000011','af160000-0000-4000-a000-000000000031','af160000-0000-4000-a000-000000000042',NULL);
 IF receipt->>'id'<>'af160000-0000-4000-a000-000000000042' OR receipt->>'already_complete'<>'false' THEN
  RAISE EXCEPTION 'Native service completion did not write the assigned phase';END IF;
END $field_service_phase$;
RESET ROLE;
DO $field_service_written$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id='af160000-0000-4000-a000-000000000042'
  AND f.status='completata' AND f.percentuale=100 AND f.completata_da='af160000-0000-4000-a000-000000000011') THEN
  RAISE EXCEPTION 'Service callback did not persist its native completion actor/state';END IF;
END $field_service_written$;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"trasversale.5.4":{"decision":"deny","scope":"assigned"}}}'
 WHERE user_id='af160000-0000-4000-a000-000000000011';
SET LOCAL ROLE service_role;
DO $field_service_denied$
BEGIN
 BEGIN
  PERFORM public.authorization_field_whatsapp_complete('af160000-0000-4000-a000-000000000001','af160000-0000-4000-a000-000000000011','af160000-0000-4000-a000-000000000031','af160000-0000-4000-a000-000000000042',NULL);
  RAISE EXCEPTION 'Service callback retained revoked state authority';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $field_service_denied$;
RESET ROLE;
ROLLBACK TO field_channels_contract;
RELEASE field_channels_contract;
SELECT 'field_channels_contract PASS' AS result;

ROLLBACK;
