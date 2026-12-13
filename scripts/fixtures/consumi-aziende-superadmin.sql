BEGIN;
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method) VALUES
('af990000-0000-4000-a000-000000000001','Consumption QA','usage@example.invalid','active','comped');
INSERT INTO auth.users(id) VALUES('af990000-0000-4000-a000-000000000002');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email) VALUES
('af990000-0000-4000-a000-000000000002','af990000-0000-4000-a000-000000000001','Usage','QA','usage@example.invalid');
INSERT INTO public.user_roles(user_id,role) VALUES('af990000-0000-4000-a000-000000000002','company_admin');
INSERT INTO public.api_usage_log(company_id,endpoint,status_code,response_time_ms,created_at) VALUES
('af990000-0000-4000-a000-000000000001','/synthetic',200,100,now()-interval '1 hour'),
('af990000-0000-4000-a000-000000000001','/synthetic',500,300,now()-interval '1 hour'),
('af990000-0000-4000-a000-000000000001','/synthetic',200,999,now()-interval '8 days');
INSERT INTO public.ai_call_ledger(idempotency_key,company_id,task_key,tier_key,model_used,applied_markup_pct,cost_real_eur,tokens_in,tokens_out,duration_ms,created_at)
VALUES('synthetic-consumption-test','af990000-0000-4000-a000-000000000001','test','test','synthetic',0,0.25,100,50,1000,now()-interval '1 hour');
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"af990000-0000-4000-a000-000000000002"}';
SET LOCAL request.jwt.claim.sub='af990000-0000-4000-a000-000000000002';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN PERFORM public.admin_consumi_aziende(1); RAISE EXCEPTION 'Company admin read all tenants';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
UPDATE public.user_roles SET role='super_admin' WHERE user_id='af990000-0000-4000-a000-000000000002';
SET LOCAL ROLE authenticated;
DO $test$ DECLARE r jsonb;a jsonb;BEGIN
 r:=public.admin_consumi_aziende(1);
 SELECT x INTO a FROM jsonb_array_elements(r->'righe')x WHERE x->>'company_id'='af990000-0000-4000-a000-000000000001' AND x->>'fonte'='API integrazioni';
 IF a IS NULL OR (a->>'operazioni')::int<>2 OR (a->>'errori')::int<>1 OR (a->>'durata_media_ms')::numeric<>200 THEN RAISE EXCEPTION 'Incorrect API counts: %',a;END IF;
 SELECT x INTO a FROM jsonb_array_elements(r->'righe')x WHERE x->>'company_id'='af990000-0000-4000-a000-000000000001' AND x->>'fonte'='AI';
 IF a IS NULL OR (a->>'operazioni')::int<>1 OR (a->>'costo_eur')::numeric<>0.25 OR (a->>'tokens')::int<>150 THEN RAISE EXCEPTION 'Incorrect AI counts: %',a;END IF;
 BEGIN PERFORM public.admin_consumi_aziende(365);RAISE EXCEPTION 'Unbounded period accepted';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
END $test$;
RESET ROLE;
UPDATE public.profiles SET is_blocked=true WHERE id='af990000-0000-4000-a000-000000000002';
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN PERFORM public.admin_consumi_aziende(1);RAISE EXCEPTION 'Blocked admin read all tenants';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
ROLLBACK;
