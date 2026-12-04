-- Disposable complete-history replay ONLY. Synthetic identities and data.
-- Restore the pre-repair invoker inside a savepoint to reproduce its real
-- helper ACL failure, then roll back that restoration and test the repair with
-- every native RLS policy, trigger and ledger callback enabled. Always rollback.
BEGIN;
SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='40s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af260000-0000-4000-a000-000000000001','Quantity chain laboratory','quantity-chain@example.test','active','comped','native'),
 ('af260000-0000-4000-a000-000000000002','Foreign laboratory','quantity-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af260000-0000-4000-a000-000000000010','quantity-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('af260000-0000-4000-a000-000000000010','af260000-0000-4000-a000-000000000001','Synthetic','Office','quantity-office@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af260000-0000-4000-a000-000000000010','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_orders,can_edit_orders,can_view_costs,can_view_order_amounts,can_view_margins,can_manage_purchasing)
 VALUES('af260000-0000-4000-a000-000000000010','af260000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,false);
INSERT INTO public.marketing_pipelines(id,company_id,name) VALUES('af260000-0000-4000-a000-000000000020','af260000-0000-4000-a000-000000000001','Private source');
INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode)
 VALUES('af260000-0000-4000-a000-000000000001','pipeline','af260000-0000-4000-a000-000000000020','admin');
INSERT INTO public.orders(id,company_id,description,total_amount,commercial_pipeline_id)
 VALUES('af260000-0000-4000-a000-000000000030','af260000-0000-4000-a000-000000000001','Plain inherited order',100,NULL),
 ('af260000-0000-4000-a000-000000000031','af260000-0000-4000-a000-000000000001','Private-source order',100,'af260000-0000-4000-a000-000000000020'),
 ('af260000-0000-4000-a000-000000000032','af260000-0000-4000-a000-000000000002','Foreign order',100,NULL);
INSERT INTO public.order_work_phases(id,company_id,order_id,name,position,status,percentuale)
 VALUES('af260000-0000-4000-a000-000000000040','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000030','Phase percentage',0,'in_corso',0),
 ('af260000-0000-4000-a000-000000000041','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000030','Child quantity phase',1,'in_corso',0),
 ('af260000-0000-4000-a000-000000000042','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000031','Private phase',0,'in_corso',0);
INSERT INTO public.order_work_subphases(id,phase_id,name,position,peso,fatta,percentuale,quantita_fatta,a_movimenti,modo_avanzamento,quantita_contratto,unita_contratto)
 VALUES('af260000-0000-4000-a000-000000000050','af260000-0000-4000-a000-000000000041','Measured work',0,1,false,0,0,true,'quantita',100,'m');
INSERT INTO public.company_fasi_settings(company_id,chi_spunta) VALUES('af260000-0000-4000-a000-000000000001','tutti');
INSERT INTO public.rendiconti_giornalieri(id,company_id,order_id,data,numero,stato,created_by) VALUES
 ('af260000-0000-4000-a000-000000000090','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000030','2026-12-04',1,'bozza','af260000-0000-4000-a000-000000000010'),
 ('af260000-0000-4000-a000-000000000091','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000030','2026-12-05',2,'confermato','af260000-0000-4000-a000-000000000010');
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af260000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af260000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af260000-0000-4000-a000-000000000010","role":"authenticated"}';

CREATE FUNCTION pg_temp.quantity_native_call(_stage text,_rows jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER AS $test$
DECLARE diagnostic_context text;names text;
BEGIN
 RETURN public.avanzamento_del_giorno_salva('af260000-0000-4000-a000-000000000030','2026-12-04','rendiconto','af260000-0000-4000-a000-000000000090',_rows);
EXCEPTION WHEN OTHERS THEN
 GET STACKED DIAGNOSTICS diagnostic_context=PG_EXCEPTION_CONTEXT;
 SELECT string_agg(DISTINCT m[1],',' ORDER BY m[1]) INTO names
 FROM regexp_matches(diagnostic_context,'(?:PL/pgSQL|SQL) function ([a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?)','g')m;
 RAISE EXCEPTION 'EIC_AUTH_QUANTITY_% code=% routines=%',_stage,SQLSTATE,coalesce(names,'none');
END;
$test$;

SAVEPOINT original_invoker;
DO $restore_original_only_in_fixture$
DECLARE entry_oid oid:='public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb)'::regprocedure;raw record;definition text;
BEGIN
 SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||entry_oid;
 IF raw.oid IS NULL OR NOT raw.prosecdef THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_ORIGINAL_MISSING';END IF;
 definition:=replace(pg_get_functiondef(raw.oid),format('FUNCTION private.%I(',raw.proname),format('FUNCTION private.commercial_rls_rpc_%s(',entry_oid));
 definition:=regexp_replace(definition,'\mSECURITY[[:space:]]+DEFINER\M','SECURITY INVOKER','i');
 EXECUTE definition;
END;
$restore_original_only_in_fixture$;
SET LOCAL ROLE authenticated;
DO $prove_original_failure$
DECLARE rejected boolean:=false;
BEGIN
 IF NOT public.puo_modificare_commessa('af260000-0000-4000-a000-000000000030')
  OR NOT private.commercial_rpc_restricted(NULL,ARRAY['af260000-0000-4000-a000-000000000030','af260000-0000-4000-a000-000000000090']::uuid[]) THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_ORIGINAL_AUTHORITY';END IF;
 BEGIN
  PERFORM public.avanzamento_del_giorno_salva('af260000-0000-4000-a000-000000000030','2026-12-04','rendiconto','af260000-0000-4000-a000-000000000090','[{"fase_id":"af260000-0000-4000-a000-000000000040","percentuale":25}]');
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM !~ 'permission denied for function avanzamento_apri_fase' THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_ORIGINAL_FAILURE_CLASS';END IF;
  rejected:=true;
 END;
 IF NOT rejected THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_ORIGINAL_NOT_REPRODUCED';END IF;
END;
$prove_original_failure$;
RESET ROLE;
ROLLBACK TO SAVEPOINT original_invoker;
RELEASE SAVEPOINT original_invoker;

SET LOCAL ROLE authenticated;
DO $office_native_quantity$
DECLARE result jsonb;
BEGIN
 result:=pg_temp.quantity_native_call('OFFICE_FIRST','[{"fase_id":"af260000-0000-4000-a000-000000000040","percentuale":25},{"sottofase_id":"af260000-0000-4000-a000-000000000050","quantita":12.5}]');
 IF (result->>'scritti')::integer<>2 OR (result->>'fermi')::integer<>0 THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_FIRST_RESULT';END IF;
END;
$office_native_quantity$;
RESET ROLE;
DO $verify_native_identity$
BEGIN
 IF (SELECT count(*) FROM public.avanzamento_movimenti WHERE documento_id='af260000-0000-4000-a000-000000000090')<>2
  OR EXISTS(SELECT 1 FROM public.avanzamento_movimenti WHERE documento_id='af260000-0000-4000-a000-000000000090'
   AND(company_id<>'af260000-0000-4000-a000-000000000001' OR order_id<>'af260000-0000-4000-a000-000000000030' OR created_by IS DISTINCT FROM 'af260000-0000-4000-a000-000000000010'))
  OR NOT EXISTS(SELECT 1 FROM public.order_work_phases WHERE id='af260000-0000-4000-a000-000000000040' AND percentuale=25)
  OR NOT EXISTS(SELECT 1 FROM public.order_work_subphases WHERE id='af260000-0000-4000-a000-000000000050' AND quantita_fatta=12.5) THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_NATIVE_DERIVATION';END IF;
END;
$verify_native_identity$;
UPDATE public.staff_permissions SET can_view_costs=false,can_view_order_amounts=false,can_view_margins=false WHERE user_id='af260000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $without_financial_read$
DECLARE result jsonb;
BEGIN
 IF public.has_permission_for_company(auth.uid(),'can_view_costs','af260000-0000-4000-a000-000000000001')
  OR public.has_permission_for_company(auth.uid(),'can_view_order_amounts','af260000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_FINANCIAL_FIXTURE';END IF;
 result:=pg_temp.quantity_native_call('WITHOUT_FINANCIAL','[{"fase_id":"af260000-0000-4000-a000-000000000040","percentuale":20},{"sottofase_id":"af260000-0000-4000-a000-000000000050","quantita":10}]');
 IF (result->>'scritti')::integer<>2 THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_REPLACEMENT_RESULT';END IF;
 BEGIN
  PERFORM public.avanzamento_del_giorno_salva('af260000-0000-4000-a000-000000000031','2026-12-04','rendiconto','af260000-0000-4000-a000-000000000090','[{"fase_id":"af260000-0000-4000-a000-000000000042","percentuale":25}]');
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_PRIVATE_SOURCE_OPENED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  PERFORM public.avanzamento_del_giorno_salva('af260000-0000-4000-a000-000000000032','2026-12-04','rendiconto','af260000-0000-4000-a000-000000000090','[]');
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_FOREIGN_COMPANY_OPENED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 result:=pg_temp.quantity_native_call('ZERO_REMOVAL','[{"fase_id":"af260000-0000-4000-a000-000000000040","percentuale":0},{"sottofase_id":"af260000-0000-4000-a000-000000000050","quantita":0}]');
 IF (result->>'togliti')::integer<>2 THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_ZERO_RESULT';END IF;
 BEGIN
  PERFORM public.avanzamento_del_giorno_salva('af260000-0000-4000-a000-000000000030','2026-12-05','rendiconto','af260000-0000-4000-a000-000000000091','[{"fase_id":"af260000-0000-4000-a000-000000000040","percentuale":25}]');
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_CONFIRMED_DOCUMENT_OPENED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  PERFORM public.avanzamento_del_giorno_salva('af260000-0000-4000-a000-000000000030','2026-12-05','campo','af260000-0000-4000-a000-000000000091','[{"fase_id":"af260000-0000-4000-a000-000000000040","percentuale":25}]');
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_DOCUMENT_ORIGIN_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END;
$without_financial_read$;
RESET ROLE;
DO $quantity_final_checks$
BEGIN
 IF EXISTS(SELECT 1 FROM public.avanzamento_movimenti WHERE documento_id='af260000-0000-4000-a000-000000000090')
  OR EXISTS(SELECT 1 FROM public.order_work_phases WHERE id='af260000-0000-4000-a000-000000000042' AND percentuale<>0)
  OR EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af260000-0000-4000-a000-000000000010' AND action_permissions IS NOT NULL)
  OR has_function_privilege('authenticated','private.authorization_native_quantity_body(uuid,date,text,uuid,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','private.avanzamento_registra(uuid,uuid,date,text,numeric,numeric,text,uuid,text,boolean,text)','EXECUTE') THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_FINAL_BOUNDARY';END IF;
END;
$quantity_final_checks$;
ROLLBACK;
