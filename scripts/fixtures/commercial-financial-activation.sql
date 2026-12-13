-- Run ONLY against canonical disposable full-history reconstruction.
-- No customer rows, commercial/financial stubs, permission-helper replacements,
-- policy bypasses or guard exclusions. Replica mode is used solely to seed
-- invented identity/domain rows; all tested calls execute with normal triggers.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method) VALUES
 ('ac100000-0000-4000-a000-000000000001','Arcore compatibility laboratory','arcore-ci@example.test','active','comped'),
 ('ac100000-0000-4000-a000-000000000002','Foreign laboratory','foreign-ci@example.test','active','comped');
INSERT INTO auth.users(id) SELECT ('ac100000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid FROM generate_series(10,15)n;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email)
 SELECT id,CASE WHEN id='ac100000-0000-4000-a000-000000000014' THEN 'ac100000-0000-4000-a000-000000000002'::uuid ELSE 'ac100000-0000-4000-a000-000000000001'::uuid END,'Synthetic','Actor',id||'@example.test' FROM auth.users WHERE id::text LIKE 'ac100000-%';
INSERT INTO public.user_roles(user_id,role) SELECT id,CASE WHEN id='ac100000-0000-4000-a000-000000000015' THEN 'super_admin'::public.app_role WHEN id='ac100000-0000-4000-a000-000000000010' THEN 'company_admin'::public.app_role WHEN id='ac100000-0000-4000-a000-000000000013' THEN 'salesperson'::public.app_role ELSE 'company_staff'::public.app_role END FROM public.profiles WHERE id::text LIKE 'ac100000-%';
INSERT INTO public.staff_permissions(user_id,company_id,permessi_dettagliati,can_view_orders,can_edit_orders,can_delete_orders,can_view_order_amounts,can_view_order_payment_status,can_view_costs,can_view_margins,can_manage_purchasing,can_view_marketing,can_view_marketing_opportunities,can_edit_marketing_opportunities,can_view_marketing_appointments)
 SELECT id,company_id,true,true,true,true,id='ac100000-0000-4000-a000-000000000012',true,id='ac100000-0000-4000-a000-000000000012',id='ac100000-0000-4000-a000-000000000012',false,true,true,true,true FROM public.profiles WHERE id::text LIKE 'ac100000-%' AND id NOT IN('ac100000-0000-4000-a000-000000000010','ac100000-0000-4000-a000-000000000015');
INSERT INTO public.company_feature_overrides(company_id,feature_key,is_enabled) VALUES('ac100000-0000-4000-a000-000000000001','crm_advanced_access',true),('ac100000-0000-4000-a000-000000000001','crm_private_calendars',true),('ac100000-0000-4000-a000-000000000001','crm_self_booking',false),('ac100000-0000-4000-a000-000000000001','crm_public_calendars',false);
INSERT INTO private.commercial_access_serialization(company_id) VALUES('ac100000-0000-4000-a000-000000000001'),('ac100000-0000-4000-a000-000000000002');
INSERT INTO public.marketing_pipelines(id,company_id,name,position) SELECT ('ac100000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'ac100000-0000-4000-a000-000000000001','Existing '||n,n FROM generate_series(21,23)n;
INSERT INTO public.marketing_pipelines(id,company_id,name,position) VALUES('ac100000-0000-4000-a000-000000000024','ac100000-0000-4000-a000-000000000002','Foreign',0);
INSERT INTO public.sedi(id,company_id,nome,tipo,attiva) VALUES('ac100000-0000-4000-a000-000000000030','ac100000-0000-4000-a000-000000000001','Arcore laboratory','showroom',true);
INSERT INTO public.marketing_calendars(id,company_id,name,created_by,owner_id,booking_slug) VALUES('ac100000-0000-4000-a000-000000000031','ac100000-0000-4000-a000-000000000001','Arcore draft laboratory','ac100000-0000-4000-a000-000000000010','ac100000-0000-4000-a000-000000000010','arcore-ci-private-draft');
INSERT INTO public.orders(id,company_id,description,total_amount,financing_cost,order_type,valorizzazione,commercial_pipeline_id) VALUES
 ('ac100000-0000-4000-a000-000000000040','ac100000-0000-4000-a000-000000000001','Visible synthetic',12345,77,'appaltatore_lavoro','a_misura','ac100000-0000-4000-a000-000000000021'),
 ('ac100000-0000-4000-a000-000000000041','ac100000-0000-4000-a000-000000000002','Foreign synthetic',987654,88,'appaltatore_lavoro','a_misura','ac100000-0000-4000-a000-000000000024'),
 ('ac100000-0000-4000-a000-000000000043','ac100000-0000-4000-a000-000000000001','Visible cost synthetic',1500,0,'appaltatore_lavoro','a_misura','ac100000-0000-4000-a000-000000000022');
INSERT INTO public.company_costs(company_id,order_id,name,amount,cost_type,due_date) VALUES
 ('ac100000-0000-4000-a000-000000000001','ac100000-0000-4000-a000-000000000043','Synthetic compatibility cost',200,'variable','2026-12-03');
-- Seed an uncalculated native commission while replica mode suppresses all
-- business triggers. The operational save below must recalculate it normally.
INSERT INTO public.salespeople(id,company_id,user_id,first_name,last_name,compensation_mode)
 VALUES('ac100000-0000-4000-a000-000000000061','ac100000-0000-4000-a000-000000000001','ac100000-0000-4000-a000-000000000013','Synthetic','Salesperson','only_commission');
INSERT INTO public.order_salespeople(order_id,salesperson_id,commission_type,commission_value,commission_amount)
 VALUES('ac100000-0000-4000-a000-000000000043','ac100000-0000-4000-a000-000000000061','percentage_sold',10,0);
-- Independent unpaid row exercises the native event-date BEFORE callback.
UPDATE public.orders SET created_at='2026-12-01T12:00:00Z' WHERE id='ac100000-0000-4000-a000-000000000043';
INSERT INTO public.order_installments(id,order_id,type,amount,is_paid,trigger_evento)
 VALUES('ac100000-0000-4000-a000-000000000062','ac100000-0000-4000-a000-000000000043','balance',50,false,'data_fissa');
-- Parent payment flags remain false: the restricted actor must still respect
-- the paid installment even when its financial RLS hides this child row.
INSERT INTO public.order_installments(order_id,type,amount,is_paid)
 VALUES('ac100000-0000-4000-a000-000000000040','deposit',100,true);
SET LOCAL session_replication_role=origin;
-- Preserve each role's actual pre-existing capabilities. A salesperson does
-- not inherit office module grants from a staff_permissions row; denying that
-- role before and after activation is as important as retaining supervision.
DO $legacy_pipeline_baseline$
DECLARE actor uuid;pipeline uuid;operation text;i integer;allowed boolean;snapshot jsonb:='{}';
BEGIN
 FOR actor IN SELECT ('ac100000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid FROM generate_series(11,13)n LOOP
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor)::text,true);
  SET LOCAL ROLE authenticated;
  FOR i IN 21..23 LOOP
   pipeline:=('ac100000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid;
   FOREACH operation IN ARRAY ARRAY['view','view_opportunities','create','edit','delete','assign','move','export','view_values','view_stats','manage_automations','configure'] LOOP
    allowed:=public.commercial_can_access('ac100000-0000-4000-a000-000000000001','pipeline',pipeline,operation);
    IF allowed IS NULL THEN RAISE EXCEPTION 'EIC_ARCORE_LEGACY_BASELINE_MISSING';END IF;
    IF actor='ac100000-0000-4000-a000-000000000011' AND operation IN('view','edit') AND NOT allowed THEN
     RAISE EXCEPTION 'EIC_ARCORE_SUPERVISOR_BASELINE_MISSING %',operation;
    END IF;
    snapshot:=snapshot||jsonb_build_object(actor||'/'||pipeline||'/'||operation,allowed);
   END LOOP;
  END LOOP;
  RESET ROLE;
 END LOOP;
 PERFORM set_config('eic.fixture.legacy_pipeline_access',snapshot::text,true);
END $legacy_pipeline_baseline$;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ac100000-0000-4000-a000-000000000010"}';
SET LOCAL request.jwt.claim.sub='ac100000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL ROLE authenticated;
DO $activation$
DECLARE created jsonb;
BEGIN
 -- This is the actual UI RPC, not an INSERT into the protected policy table.
 BEGIN PERFORM public.get_total_orders_value();RAISE EXCEPTION 'EIC_ARCORE_COMPANY_ADMIN_PLATFORM_TOTAL_ALLOWED';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 created:=public.commercial_create_pipeline('ac100000-0000-4000-a000-000000000001','Arcore laboratory','[{"name":"New","auto_status":"open"}]','{"mode":"admin","grants":[],"protect_values":true}');
 IF created->>'id' IS NULL THEN RAISE EXCEPTION 'EIC_ARCORE_PIPELINE_NOT_CREATED';END IF;
 PERFORM set_config('eic.fixture.arcore',created->>'id',true);
 -- Existing three pipelines deliberately retain their legacy, absent policies.
 UPDATE public.marketing_calendars SET booking_pipeline_id=(created->>'id')::uuid,
 booking_stage_id=(SELECT id FROM public.marketing_pipeline_stages WHERE pipeline_id=(created->>'id')::uuid ORDER BY position LIMIT 1),
 booking_sede_id='ac100000-0000-4000-a000-000000000030',booking_settings='{"version":1,"published":false,"external_busy_policy":"internal"}'
 WHERE id='ac100000-0000-4000-a000-000000000031';
 IF NOT FOUND THEN RAISE EXCEPTION 'EIC_ARCORE_DRAFT_UPDATE_MISSING';END IF;
 PERFORM public.commercial_save_resource_access('ac100000-0000-4000-a000-000000000001','calendar','ac100000-0000-4000-a000-000000000031','{"mode":"admin","grants":[]}');
 IF NOT public.commercial_can_access('ac100000-0000-4000-a000-000000000001','pipeline',(created->>'id')::uuid,'view') OR NOT public.commercial_can_access('ac100000-0000-4000-a000-000000000001','calendar','ac100000-0000-4000-a000-000000000031','configure') THEN RAISE EXCEPTION 'EIC_ARCORE_ADMIN_ACCESS_LOST';END IF;
END $activation$;
RESET ROLE;
INSERT INTO public.orders(id,company_id,description,total_amount,order_type,valorizzazione,commercial_pipeline_id)
VALUES('ac100000-0000-4000-a000-000000000042','ac100000-0000-4000-a000-000000000001','Forbidden pipeline synthetic',456789,'appaltatore_lavoro','a_misura',current_setting('eic.fixture.arcore')::uuid);
DO $catalog$
BEGIN
 IF (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN('20290801170000','20290801170100','20290801170200','20290801170300','20290801170400','20290801170500','20290801170600'))<>7 THEN RAISE EXCEPTION 'EIC_ARCORE_FINANCIAL_HISTORY_INCOMPLETE';END IF;
 IF strpos(pg_get_viewdef('private.commessa_importi_lettori_scoperti'::regclass),'pg_proc')=0 OR strpos(pg_get_viewdef('private.commessa_importi_lettori_scoperti'::regclass),'office_projection_fields')=0 THEN RAISE EXCEPTION 'EIC_ARCORE_UNCOVERED_VIEW_STUBBED';END IF;
 IF (SELECT count(*) FROM (VALUES ('public.acquisti_materiali_da_ordinare(uuid)'),('public.calculate_order_salesperson_commission(uuid,uuid,text,numeric)'),('public.campo_acquisto_verifica(uuid,text,numeric,uuid,text)'),('public.cg_lavori_in_corso(uuid,integer)'),('public.chiudi_movimento_senza_fattura(uuid,text,text,text,text,text,uuid,uuid,uuid)'),('public.cliente_rate_commesse(uuid)'),('public.commessa_aggiungi_voci(uuid,jsonb)'),('public.commessa_avvia(uuid)'),('public.commessa_crea_con_silvio(uuid)'),('public.commessa_generale_crea(uuid,text,text,uuid,numeric,text)'),('public.commessa_generale_riepilogo(uuid)'),('public.commessa_prepara_forniture(uuid,jsonb,uuid)'),('public.commessa_salva(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)'),('public.commesse_da_completare(uuid,uuid,integer)'),('public.contratto_importato_collega(uuid,text,text,text,date)'),('public.converti_modulo_commessa_atomic(text,uuid,boolean,boolean,text,uuid[])'),('public.crea_commessa_preventivo_atomic(uuid,jsonb,jsonb,jsonb,jsonb,integer)'),('public.create_order_atomic(jsonb,jsonb,jsonb,uuid,jsonb)'),('public.cruscotto_indicatori(uuid)'),('public.cruscotto_trend_12m(uuid)'),('public.data_attesa_rata(text,date,uuid,uuid,timestamp with time zone,date,date,date,date,uuid,integer,numeric,text)'),('public.duplica_lavoro_atomic(text,uuid,boolean,boolean,text,uuid)'),('public.generale_applicativo_crea(uuid,uuid,jsonb)'),('public.generale_figlia_prezza(uuid)'),('public.generale_unita_elenco(uuid)'),('public.generale_unita_movimento_aggiungi(uuid,text,numeric,date,text)'),('public.get_company_order_stats()'),('public.get_cruscotto_stats(uuid,date,date)'),('public.get_dashboard_kpis(uuid,timestamp with time zone,timestamp with time zone,uuid)'),('public.get_total_orders_value()'),('public.materiale_rientro_magazzino(uuid,numeric,uuid,numeric)'),('public.set_order_trashed(uuid,uuid,boolean,boolean)'),('public.silvio_detect_frodi_anomalie(uuid)'),('public.silvio_universal_search(uuid,text,integer)'),('public.warehouse_register_uscita_v2(uuid,jsonb,jsonb,uuid,jsonb,text)')) expected(signature) JOIN pg_proc original ON original.oid=to_regprocedure(expected.signature) JOIN pg_proc clone ON clone.pronamespace='private'::regnamespace AND clone.proname='commercial_rls_rpc_'||original.oid AND clone.proargtypes=original.proargtypes WHERE NOT clone.prosecdef AND has_function_privilege('authenticated',clone.oid,'EXECUTE'))<>35 THEN RAISE EXCEPTION 'EIC_ARCORE_REAL_CLONES_MISSING';END IF;
 IF EXISTS(SELECT 1 FROM private.commessa_importi_lettori_scoperti) THEN RAISE EXCEPTION 'EIC_ARCORE_UNCOVERED_READERS';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.commercial_resource_policies'::regclass AND tgname='zz_commessa_importi_guardia' AND tgenabled='O') THEN RAISE EXCEPTION 'EIC_ARCORE_GUARD_DISABLED';END IF;
 IF (SELECT count(*) FROM public.commercial_resource_policies WHERE company_id='ac100000-0000-4000-a000-000000000001' AND resource_type='pipeline')<>1 THEN RAISE EXCEPTION 'EIC_ARCORE_MISSING_POLICY';END IF;
 IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE resource_type='pipeline' AND resource_id IN('ac100000-0000-4000-a000-000000000021','ac100000-0000-4000-a000-000000000022','ac100000-0000-4000-a000-000000000023')) THEN RAISE EXCEPTION 'EIC_ARCORE_LEGACY_POLICY_CHANGED';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.marketing_calendars WHERE id='ac100000-0000-4000-a000-000000000031' AND booking_settings->>'published'='false' AND booking_slug='arcore-ci-private-draft') THEN RAISE EXCEPTION 'EIC_ARCORE_DRAFT_NOT_SAVED';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_installments WHERE order_id='ac100000-0000-4000-a000-000000000040' AND is_paid) THEN RAISE EXCEPTION 'EIC_ARCORE_PAID_CHILD_SEED_MISSING';END IF;
 IF EXISTS(SELECT 1 FROM public.public_booking_calendars WHERE id='ac100000-0000-4000-a000-000000000031') THEN RAISE EXCEPTION 'EIC_ARCORE_DRAFT_PUBLICLY_LISTED';END IF;
END $catalog$;
-- Run as fixture owner after ALL migrations. This checks formula freshness,
-- alongside the separate runtime authorization/masking tests. No stored digest
-- or historical body baseline: correctly refreshed adapters may evolve together.
DO $margin_adapter_base_drift$
DECLARE base_relation record;public_reader record;native_reader record;binding record;
 base_sql text;bound_sql text;marker text;evaluator record;projector record;
 prior_path text:=current_setting('search_path');
BEGIN
 PERFORM set_config('search_path','',true);
 SELECT * INTO base_relation FROM pg_class WHERE oid=to_regclass('private.office_order_economics_base');
 IF NOT FOUND OR base_relation.relkind<>'v'
 OR has_table_privilege('authenticated',base_relation.oid,'SELECT') OR has_table_privilege('anon',base_relation.oid,'SELECT')
 OR has_table_privilege('service_role',base_relation.oid,'SELECT') THEN RAISE EXCEPTION 'EIC_ARCORE_MARGIN_BASE_DRIFT_ACL';END IF;
 base_sql:=pg_get_viewdef(base_relation.oid,true);
 bound_sql:=rtrim(base_sql,E' \n\r\t');
 IF right(bound_sql,1)<>';' THEN RAISE EXCEPTION 'EIC_ARCORE_MARGIN_BASE_DRIFT_QUERY';END IF;
 bound_sql:=left(bound_sql,length(bound_sql)-1);
 FOR binding IN SELECT * FROM (VALUES
  ('public.marginalita_costo_oda(uuid)','TABLE(order_id uuid, importo numeric)'),
  ('public.oda_copertura_righe(uuid)','TABLE(order_item_id uuid, order_id uuid, coperta numeric, valore_oda numeric)')
 ) b(signature,result_shape) LOOP
  SELECT * INTO public_reader FROM pg_proc WHERE oid=to_regprocedure(binding.signature);
  IF NOT FOUND OR public_reader.prokind<>'f' OR public_reader.prosecdef OR public_reader.pronargs<>1
  OR public_reader.proargtypes<>'2950'::oidvector OR pg_get_function_result(public_reader.oid)<>binding.result_shape
  OR public_reader.proowner<>base_relation.relowner THEN RAISE EXCEPTION 'EIC_ARCORE_MARGIN_BASE_DRIFT_PUBLIC';END IF;
  SELECT * INTO native_reader FROM pg_proc WHERE pronamespace='private'::regnamespace
   AND proname='commercial_raw_rpc_'||public_reader.oid AND proargtypes=public_reader.proargtypes;
  IF NOT FOUND OR native_reader.prokind<>'f' OR NOT native_reader.prosecdef OR native_reader.proowner<>base_relation.relowner
  OR pg_get_function_result(native_reader.oid)<>binding.result_shape
  -- 20290823151000: il ramo ristretto d'ufficio chiama il corpo ufficiale, aperto ad authenticated
  -- (schema private fuori dall'API); anon, service_role e altri ruoli restano esclusi.
  OR has_function_privilege('anon',native_reader.oid,'EXECUTE')
  OR has_function_privilege('service_role',native_reader.oid,'EXECUTE')
  OR EXISTS(SELECT 1 FROM aclexplode(coalesce(native_reader.proacl,acldefault('f',native_reader.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee<>native_reader.proowner AND a.grantee<>'authenticated'::regrole) THEN RAISE EXCEPTION 'EIC_ARCORE_MARGIN_BASE_DRIFT_RAW';END IF;
  marker:='public.'||public_reader.proname||'(o.id)';
  IF strpos(bound_sql,marker)=0 THEN RAISE EXCEPTION 'EIC_ARCORE_MARGIN_BASE_DRIFT_CALLSITE';END IF;
  bound_sql:=replace(bound_sql,marker,format('private.%I(o.id)',native_reader.proname));
 END LOOP;
 SELECT * INTO evaluator FROM pg_proc WHERE oid=to_regprocedure('public.ordine_margine_valuta(uuid,text)');
 SELECT * INTO projector FROM pg_proc WHERE oid=to_regprocedure('private.office_order_economics_projection()');
 IF evaluator.oid IS NULL OR NOT evaluator.prosecdef OR evaluator.prorettype<>'jsonb'::regtype
 OR projector.oid IS NULL OR NOT projector.prosecdef OR NOT projector.proretset
 OR projector.prorettype<>base_relation.reltype THEN RAISE EXCEPTION 'EIC_ARCORE_MARGIN_BASE_DRIFT_ADAPTER';END IF;
 IF strpos(evaluator.prosrc,bound_sql)=0 THEN RAISE EXCEPTION 'EIC_ARCORE_MARGIN_EVALUATOR_BASE_DRIFT';END IF;
 IF strpos(projector.prosrc,bound_sql)=0 THEN RAISE EXCEPTION 'EIC_ARCORE_MARGIN_PROJECTOR_BASE_DRIFT';END IF;
 PERFORM set_config('search_path',prior_path,true);
END $margin_adapter_base_drift$;

-- The global aggregate remains available to actual platform staff only.
DO $platform_total$
DECLARE expected_count bigint;expected_value numeric;actual record;
BEGIN
 SELECT count(*),coalesce(sum(total_amount),0) INTO expected_count,expected_value FROM public.orders;
 PERFORM set_config('request.jwt.claim.sub','ac100000-0000-4000-a000-000000000015',true);
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"ac100000-0000-4000-a000-000000000015"}',true);
 SET LOCAL ROLE authenticated;
 SELECT * INTO actual FROM public.get_total_orders_value();
 IF actual.total_count IS DISTINCT FROM expected_count OR actual.total_value IS DISTINCT FROM expected_value THEN RAISE EXCEPTION 'EIC_ARCORE_PLATFORM_TOTAL_PERMISSION_LOST';END IF;
 RESET ROLE;
END $platform_total$;
-- Independent operational, finance-authorized, salesperson and foreign actors.
DO $roles$
DECLARE actor uuid;amount numeric;can_view boolean;i integer;blocked boolean;saved jsonb;protected_before jsonb;protected_after jsonb;expected_economics jsonb;actual_economics jsonb;financial_key text;baseline_sql text;baseline_binding record;baseline_public record;baseline_raw record;baseline_cost_seed boolean;baseline_prior_path text:=current_setting('search_path');legacy_snapshot jsonb:=current_setting('eic.fixture.legacy_pipeline_access')::jsonb;legacy_pipeline uuid;legacy_action text;legacy_allowed boolean;
BEGIN
 SELECT jsonb_object_agg(f.column_name,to_jsonb(o)->f.column_name) INTO protected_before
 FROM private.office_projection_fields f CROSS JOIN public.orders o
 WHERE f.table_name='orders' AND o.id='ac100000-0000-4000-a000-000000000040';
 -- The owner reference must use the native calculation directly: the shared
 -- base deliberately retains public dispatchers, which reject nested definer
 -- reads once a company is configured. Derive a local query without changing
 -- the real view, helper bodies, grants or actor-facing projection.
 PERFORM set_config('search_path','',true);
 baseline_sql:=rtrim(pg_get_viewdef('private.office_order_economics_base'::regclass,true),E' \n\r\t');
 IF right(baseline_sql,1)<>';' THEN RAISE EXCEPTION 'EIC_ARCORE_ECONOMICS_BASE_QUERY';END IF;
 baseline_sql:=left(baseline_sql,length(baseline_sql)-1);
 FOR baseline_binding IN SELECT * FROM (VALUES
  ('public.marginalita_costo_oda(uuid)',1),('public.oda_copertura_righe(uuid)',3)
 ) b(signature,call_count) LOOP
  SELECT * INTO baseline_public FROM pg_proc WHERE oid=to_regprocedure(baseline_binding.signature);
  SELECT * INTO baseline_raw FROM pg_proc WHERE pronamespace='private'::regnamespace
   AND proname='commercial_raw_rpc_'||baseline_public.oid AND proargtypes=baseline_public.proargtypes;
  IF baseline_public.oid IS NULL OR baseline_raw.oid IS NULL OR NOT baseline_raw.prosecdef
   -- 20290823151000: corpo ufficiale aperto ad authenticated per il ramo ristretto d'ufficio (fuori dall'API).
   OR has_function_privilege('anon',baseline_raw.oid,'EXECUTE')
   OR has_function_privilege('service_role',baseline_raw.oid,'EXECUTE') THEN RAISE EXCEPTION 'EIC_ARCORE_ECONOMICS_BASE_HELPER';END IF;
  IF cardinality(string_to_array(baseline_sql,'public.'||baseline_public.proname||'(o.id)'))<>baseline_binding.call_count+1 THEN RAISE EXCEPTION 'EIC_ARCORE_ECONOMICS_BASE_CALLSITE';END IF;
  baseline_sql:=replace(baseline_sql,'public.'||baseline_public.proname||'(o.id)',format('private.%I(o.id)',baseline_raw.proname));
 END LOOP;
 EXECUTE 'SELECT to_jsonb(b) FROM ('||baseline_sql||') b WHERE b.id=$1' INTO expected_economics USING 'ac100000-0000-4000-a000-000000000040'::uuid;
 IF expected_economics IS NULL THEN RAISE EXCEPTION 'EIC_ARCORE_ECONOMICS_BASE_SEED_MISSING';END IF;
 EXECUTE 'SELECT EXISTS(SELECT 1 FROM ('||baseline_sql||') b WHERE b.id=$1 AND b.costo_diretto=200)' INTO baseline_cost_seed USING 'ac100000-0000-4000-a000-000000000043'::uuid;
 IF baseline_cost_seed IS NOT TRUE THEN RAISE EXCEPTION 'EIC_ARCORE_NONZERO_COST_SEED_MISSING';END IF;
 PERFORM set_config('search_path',baseline_prior_path,true);
 FOR actor IN SELECT ('ac100000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid FROM generate_series(11,14)n LOOP
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor)::text,true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.get_total_orders_value();RAISE EXCEPTION 'EIC_ARCORE_OPERATIONAL_PLATFORM_TOTAL_ALLOWED';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
  IF EXISTS(SELECT 1 FROM public.v_ordine_marginalita e WHERE e.id='ac100000-0000-4000-a000-000000000042'
    OR(e.id='ac100000-0000-4000-a000-000000000041' AND actor<>'ac100000-0000-4000-a000-000000000014')
    OR(e.id IN('ac100000-0000-4000-a000-000000000040','ac100000-0000-4000-a000-000000000043') AND actor='ac100000-0000-4000-a000-000000000014')) THEN RAISE EXCEPTION 'EIC_ARCORE_ECONOMICS_PRIVATE_OR_FOREIGN_LEAK';END IF;
  IF actor IN('ac100000-0000-4000-a000-000000000011','ac100000-0000-4000-a000-000000000012') THEN
   SELECT to_jsonb(e) INTO actual_economics FROM public.v_ordine_marginalita e WHERE e.id='ac100000-0000-4000-a000-000000000040';
   IF actual_economics IS NULL THEN RAISE EXCEPTION 'EIC_ARCORE_ECONOMICS_VISIBLE_ORDER_LOST';END IF;
   FOREACH financial_key IN ARRAY ARRAY['preventivo_contratto','variazioni_approvate','preventivo_totale','costo_acquisti','costo_diretto','costo_errori','costo_manodopera','costo_provvigioni','costo_materiali_magazzino','movimenti_magazzino_senza_costo','costo_rimborsi_km','rimborsi_km_da_approvare','numero_rimborsi_km_da_approvare','consuntivo','margine','margine_perc'] LOOP
    IF actor='ac100000-0000-4000-a000-000000000012' THEN
     IF actual_economics->financial_key IS DISTINCT FROM expected_economics->financial_key THEN RAISE EXCEPTION 'EIC_ARCORE_ECONOMICS_FINANCE_PERMISSION_LOST';END IF;
    ELSIF actual_economics->financial_key IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'EIC_ARCORE_ECONOMICS_FINANCIAL_MASK_LOST';END IF;
   END LOOP;
   SELECT to_jsonb(e) INTO actual_economics FROM public.v_ordine_marginalita e WHERE e.id='ac100000-0000-4000-a000-000000000043';
   IF actual_economics IS NULL THEN RAISE EXCEPTION 'EIC_ARCORE_NONZERO_COST_ORDER_LOST';END IF;
   IF actor='ac100000-0000-4000-a000-000000000012' THEN
    IF actual_economics->'costo_diretto' IS DISTINCT FROM to_jsonb(200::numeric) THEN RAISE EXCEPTION 'EIC_ARCORE_NONZERO_COST_PERMISSION_LOST';END IF;
    IF NOT (actual_economics ? 'costo_provvigioni') OR actual_economics->'costo_provvigioni' IS DISTINCT FROM to_jsonb(150::numeric) THEN RAISE EXCEPTION 'EIC_ARCORE_COMMISSION_PROJECTION_LOST';END IF;
   ELSIF actual_economics->'costo_diretto' IS DISTINCT FROM 'null'::jsonb
    OR actual_economics->'costo_provvigioni' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'EIC_ARCORE_NONZERO_COST_MASK_LOST';END IF;
  END IF;
   IF public.commercial_can_access('ac100000-0000-4000-a000-000000000001','calendar','ac100000-0000-4000-a000-000000000031','view') OR EXISTS(SELECT 1 FROM public.marketing_calendars WHERE id='ac100000-0000-4000-a000-000000000031') THEN RAISE EXCEPTION 'EIC_ARCORE_PRIVATE_DRAFT_LEAK';END IF;
  IF actor='ac100000-0000-4000-a000-000000000014' THEN
   IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='ac100000-0000-4000-a000-000000000040') THEN RAISE EXCEPTION 'EIC_ARCORE_FOREIGN_ORDER_LEAK';END IF;
  ELSE
   IF public.commercial_can_access('ac100000-0000-4000-a000-000000000001','pipeline',current_setting('eic.fixture.arcore')::uuid,'view') THEN RAISE EXCEPTION 'EIC_ARCORE_PRIVATE_PIPELINE_LEAK';END IF;
   FOR i IN 21..23 LOOP
    legacy_pipeline:=('ac100000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid;
    FOREACH legacy_action IN ARRAY ARRAY['view','view_opportunities','create','edit','delete','assign','move','export','view_values','view_stats','manage_automations','configure'] LOOP
     legacy_allowed:=public.commercial_can_access('ac100000-0000-4000-a000-000000000001','pipeline',legacy_pipeline,legacy_action);
     IF to_jsonb(legacy_allowed) IS DISTINCT FROM legacy_snapshot->(actor||'/'||legacy_pipeline||'/'||legacy_action) THEN
      RAISE EXCEPTION 'EIC_ARCORE_EXISTING_ACCESS_CHANGED actor=% pipeline=% action=%',right(actor::text,2),i,legacy_action;
     END IF;
    END LOOP;
   END LOOP;
   IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='ac100000-0000-4000-a000-000000000042') THEN RAISE EXCEPTION 'EIC_ARCORE_FORBIDDEN_PIPELINE_ORDER_LEAK';END IF;
   IF actor<>'ac100000-0000-4000-a000-000000000013' AND NOT EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='ac100000-0000-4000-a000-000000000040') THEN RAISE EXCEPTION 'EIC_ARCORE_OPERATIONAL_ORDER_LOST';END IF;
   IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='ac100000-0000-4000-a000-000000000041') THEN RAISE EXCEPTION 'EIC_ARCORE_CROSS_TENANT_AMOUNT_LEAK';END IF;
   SELECT total_amount INTO amount FROM public.orders_visibili WHERE id='ac100000-0000-4000-a000-000000000040';
   IF actor='ac100000-0000-4000-a000-000000000012' THEN
    IF amount IS DISTINCT FROM 12345::numeric THEN RAISE EXCEPTION 'EIC_ARCORE_FINANCE_PERMISSION_LOST';END IF;
   ELSIF amount IS NOT NULL THEN RAISE EXCEPTION 'EIC_ARCORE_FINANCIAL_AMOUNT_LEAK';END IF;
   BEGIN
    PERFORM total_amount FROM public.orders WHERE id='ac100000-0000-4000-a000-000000000040';
    RAISE EXCEPTION 'EIC_ARCORE_RAW_COLUMN_READ_ALLOWED';
   EXCEPTION WHEN insufficient_privilege THEN NULL;END;
  END IF;
  IF actor='ac100000-0000-4000-a000-000000000011' THEN
   saved:=public.commessa_salva('ac100000-0000-4000-a000-000000000040',
    '{"description":"Operational description updated"}',NULL,NULL,NULL,NULL,NULL);
   IF saved IS NULL THEN RAISE EXCEPTION 'EIC_ARCORE_OPERATIONAL_SAVE_MISSING';END IF;
   saved:=public.commessa_salva('ac100000-0000-4000-a000-000000000043',
    '{"description":"Operational commission description updated"}',NULL,NULL,NULL,NULL,NULL);
   IF saved IS NULL THEN RAISE EXCEPTION 'EIC_ARCORE_COMMISSION_DESCRIPTION_SAVE_MISSING';END IF;
   -- These are the essential red-regression preconditions: the child exists
   -- but its row is hidden, and no parent paid flag can accidentally mask loss
   -- of the new privileged history check.
   IF EXISTS(SELECT 1 FROM public.order_installments WHERE order_id='ac100000-0000-4000-a000-000000000040') THEN RAISE EXCEPTION 'EIC_ARCORE_PAID_CHILD_NOT_HIDDEN';END IF;
   IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='ac100000-0000-4000-a000-000000000040'
    AND (coalesce(deposit_paid,false) OR coalesce(deposit_2_paid,false) OR coalesce(balance_paid,false) OR coalesce(financing_paid,false))) THEN RAISE EXCEPTION 'EIC_ARCORE_PAID_PARENT_FLAGS_NOT_FALSE';END IF;
   blocked:=false;
   BEGIN
    PERFORM public.set_order_trashed('ac100000-0000-4000-a000-000000000040','ac100000-0000-4000-a000-000000000001',true,false);
   EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'Questa commessa non va nel cestino:%' THEN blocked:=true;ELSE RAISE;END IF;
   END;
   IF NOT blocked THEN RAISE EXCEPTION 'EIC_ARCORE_HIDDEN_PAID_DEPENDENCY_IGNORED';END IF;
  END IF;
  IF actor='ac100000-0000-4000-a000-000000000012' THEN
   UPDATE public.order_installments SET trigger_evento='firma_contratto'
    WHERE id='ac100000-0000-4000-a000-000000000062';
   IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.order_installments
    WHERE id='ac100000-0000-4000-a000-000000000062' AND expected_date='2026-12-01') THEN RAISE EXCEPTION 'EIC_ARCORE_NATIVE_INSTALLMENT_DATE_LOST';END IF;
  END IF;
  -- Module permission is present: the commercial boundary must reject the
  -- forbidden pipeline before a true-amount helper can expose its row.
  BEGIN
   PERFORM public.calculate_order_salesperson_commission('ac100000-0000-4000-a000-000000000042','ac100000-0000-4000-a000-000000000099','percentage_sold',10);
   RAISE EXCEPTION 'EIC_ARCORE_FORBIDDEN_COMMISSION_READ';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
   WHEN raise_exception THEN IF SQLERRM<>'order_not_found' THEN RAISE;END IF;
  END;
  BEGIN
   PERFORM public.set_order_trashed('ac100000-0000-4000-a000-000000000042','ac100000-0000-4000-a000-000000000001',true,false);
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  IF actor='ac100000-0000-4000-a000-000000000011' THEN
   SELECT jsonb_object_agg(f.column_name,to_jsonb(o)->f.column_name) INTO protected_after
   FROM private.office_projection_fields f CROSS JOIN public.orders o
   WHERE f.table_name='orders' AND o.id='ac100000-0000-4000-a000-000000000040';
   IF protected_after IS DISTINCT FROM protected_before THEN RAISE EXCEPTION 'EIC_ARCORE_OPERATIONAL_SAVE_CHANGED_PROTECTED_COLUMNS';END IF;
   IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id='ac100000-0000-4000-a000-000000000043' AND total_amount=1500
    AND description='Operational commission description updated')
   OR NOT EXISTS(SELECT 1 FROM public.order_salespeople WHERE order_id='ac100000-0000-4000-a000-000000000043'
    AND salesperson_id='ac100000-0000-4000-a000-000000000061' AND commission_amount=150) THEN RAISE EXCEPTION 'EIC_ARCORE_COMMISSION_DESCRIPTION_REFRESH_LOST';END IF;
  END IF;
  IF actor='ac100000-0000-4000-a000-000000000011' AND NOT EXISTS(
   SELECT 1 FROM public.orders WHERE id='ac100000-0000-4000-a000-000000000040'
    AND total_amount=12345 AND description='Operational description updated' AND deleted_at IS NULL
  ) THEN RAISE EXCEPTION 'EIC_ARCORE_OPERATIONAL_SAVE_CHANGED_PROTECTED_DATA';END IF;
  IF (SELECT deleted_at FROM public.orders WHERE id='ac100000-0000-4000-a000-000000000042') IS NOT NULL THEN RAISE EXCEPTION 'EIC_ARCORE_FORBIDDEN_MUTATION';END IF;
 END LOOP;
END $roles$;
-- Exercise both native callback families under actual backend authority;
-- changing claims alone would not satisfy the BEFORE trigger's role guard.
SET LOCAL request.jwt.claim.sub='';
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL request.jwt.claim.role='service_role';
SET LOCAL ROLE service_role;
DO $commission_service_callbacks$
BEGIN
 UPDATE public.order_salespeople SET commission_value=20
 WHERE order_id='ac100000-0000-4000-a000-000000000043' AND salesperson_id='ac100000-0000-4000-a000-000000000061';
 IF NOT FOUND THEN RAISE EXCEPTION 'EIC_ARCORE_SERVICE_COMMISSION_ROW_MISSING';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_salespeople WHERE order_id='ac100000-0000-4000-a000-000000000043'
  AND salesperson_id='ac100000-0000-4000-a000-000000000061' AND commission_amount=300) THEN RAISE EXCEPTION 'EIC_ARCORE_SERVICE_COMMISSION_CALCULATION_LOST';END IF;
 -- A value-preserving update tests the installment callback after all paid-row
 -- privacy assertions; the paid seed and original amount are left intact.
 UPDATE public.order_installments SET amount=amount WHERE order_id='ac100000-0000-4000-a000-000000000040';
 IF NOT FOUND THEN RAISE EXCEPTION 'EIC_ARCORE_SERVICE_INSTALLMENT_ROW_MISSING';END IF;
END $commission_service_callbacks$;
RESET ROLE;
ROLLBACK;
