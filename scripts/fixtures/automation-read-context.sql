-- Full-schema regression. Invented data only; all mutations roll back.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL track_functions='all';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode) VALUES
('ac960000-0000-4000-a000-000000000001','Automation read test','read-context@example.invalid','active','comped','native'),
('ac960000-0000-4000-a000-000000000002','Foreign test company','foreign-context@example.invalid','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('ac960000-0000-4000-a000-000000000010','actor-context@example.invalid');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email) VALUES
('ac960000-0000-4000-a000-000000000010','ac960000-0000-4000-a000-000000000001','Synthetic','Actor','actor-context@example.invalid');
INSERT INTO public.user_roles(user_id,role) VALUES('ac960000-0000-4000-a000-000000000010','company_admin');
INSERT INTO public.marketing_pipelines(id,company_id,name) VALUES
('ac960000-0000-4000-a000-000000000020','ac960000-0000-4000-a000-000000000001','Restricted synthetic pipeline');
INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode) VALUES
('ac960000-0000-4000-a000-000000000001','pipeline','ac960000-0000-4000-a000-000000000020','admin');
INSERT INTO public.marketing_contacts(id,company_id,first_name,commercial_pipeline_id) VALUES
('ac960000-0000-4000-a000-000000000031','ac960000-0000-4000-a000-000000000001','Visible one',NULL),
('ac960000-0000-4000-a000-000000000032','ac960000-0000-4000-a000-000000000001','Visible two',NULL),
('ac960000-0000-4000-a000-000000000033','ac960000-0000-4000-a000-000000000001','Private contact','ac960000-0000-4000-a000-000000000020'),
('ac960000-0000-4000-a000-000000000034','ac960000-0000-4000-a000-000000000002','Foreign contact',NULL);
INSERT INTO public.automation_flows(id,company_id,name,status,created_by,commercial_actor_id,config_json) VALUES
('ac960000-0000-4000-a000-000000000040','ac960000-0000-4000-a000-000000000001','Synthetic public flow','published','ac960000-0000-4000-a000-000000000010','ac960000-0000-4000-a000-000000000010','{}');
INSERT INTO public.automation_nodes(id,flow_id,company_id,node_type,config_json) VALUES
('ac960000-0000-4000-a000-000000000041','ac960000-0000-4000-a000-000000000040','ac960000-0000-4000-a000-000000000001','action','{"type":"noop"}');
INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_type,entity_id,status) VALUES
('ac960000-0000-4000-a000-000000000042','ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000040','contact','ac960000-0000-4000-a000-000000000031','active');
INSERT INTO public.automation_queue(id,enrollment_id,flow_id,company_id,current_node_id,entity_id,entity_type,status,context_json) VALUES
('ac960000-0000-4000-a000-000000000043','ac960000-0000-4000-a000-000000000042','ac960000-0000-4000-a000-000000000040','ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000041','ac960000-0000-4000-a000-000000000031','contact','processing','{}');
INSERT INTO public.automation_flows(id,company_id,name,status,created_by,commercial_actor_id,config_json) VALUES
('ac960000-0000-4000-a000-000000000050','ac960000-0000-4000-a000-000000000001','Other synthetic flow','published','ac960000-0000-4000-a000-000000000010','ac960000-0000-4000-a000-000000000010','{}');
INSERT INTO public.automation_execution_log(id,company_id,flow_id,node_id,status,created_at)
SELECT ('ac960000-0000-4000-a000-'||lpad((1000+i)::text,12,'0'))::uuid,'ac960000-0000-4000-a000-000000000001',
 CASE WHEN i<=100 THEN 'ac960000-0000-4000-a000-000000000040'::uuid ELSE 'ac960000-0000-4000-a000-000000000050'::uuid END,
 'ac960000-0000-4000-a000-000000000041','success',
 CASE WHEN i<=4 OR i>100 THEN '2026-12-10T10:00:00Z'::timestamptz ELSE '2026-12-01T10:00:00Z'::timestamptz END
FROM generate_series(1,200)i;
INSERT INTO public.whatsapp_messages(id,company_id,wa_message_id,direction,from_phone,to_phone,message_type,contact_id,commercial_pipeline_id)
SELECT ('ac970000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid,
 CASE WHEN i=4 THEN 'ac960000-0000-4000-a000-000000000002'::uuid ELSE 'ac960000-0000-4000-a000-000000000001'::uuid END,
 'qa-wa-'||i,'outbound','synthetic-from','synthetic-to','text',
 CASE WHEN i=4 THEN 'ac960000-0000-4000-a000-000000000034'::uuid ELSE 'ac960000-0000-4000-a000-000000000031'::uuid END,
 CASE WHEN i=3 THEN 'ac960000-0000-4000-a000-000000000020'::uuid END
FROM generate_series(1,200)i;
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
-- Keep invented rows, but allow a fresh request cache before testing revocation.
SAVEPOINT before_read_request;
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb;BEGIN
 r:=public.commercial_automation_database('ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000043','marketing_contacts','select','{"select":"id","count":"exact"}');
 IF r->>'count'<>'2' OR jsonb_array_length(r->'data')<>2 OR EXISTS(SELECT 1 FROM jsonb_array_elements(r->'data')x WHERE x->>'id' NOT IN('ac960000-0000-4000-a000-000000000031','ac960000-0000-4000-a000-000000000032')) THEN RAISE EXCEPTION 'Public flow exposed private/foreign contacts or lost visible contacts';END IF;
 BEGIN
  PERFORM public.commercial_automation_database('ac960000-0000-4000-a000-000000000002','ac960000-0000-4000-a000-000000000043','marketing_contacts','select');
  RAISE EXCEPTION 'Foreign queue accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
DO $test$ DECLARE r jsonb;before_calls bigint;after_calls bigint;BEGIN
 SELECT coalesce(sum(calls),0) INTO before_calls FROM pg_stat_xact_user_functions WHERE funcid='private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)'::regprocedure;
 SET LOCAL ROLE service_role;
 r:=public.commercial_automation_database('ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000043','automation_execution_log','select',
  '{"select":"id","count":"exact","filters":[{"field":"node_id","op":"eq","value":"ac960000-0000-4000-a000-000000000041"},{"field":"status","op":"eq","value":"success"},{"field":"created_at","op":"gte","value":"2026-12-10T00:00:00Z"}]}');
 RESET ROLE;
 IF r->>'count'<>'4' OR jsonb_array_length(r->'data')<>4 THEN RAISE EXCEPTION 'Execution history returned old or foreign-flow rows';END IF;
 SELECT coalesce(sum(calls),0) INTO after_calls FROM pg_stat_xact_user_functions WHERE funcid='private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)'::regprocedure;
 IF after_calls-before_calls<>4 THEN RAISE EXCEPTION 'Execution history projected % rows for four matches',after_calls-before_calls;END IF;
END $test$;
DO $test$ DECLARE r jsonb;before_calls bigint;after_calls bigint;identifier text;BEGIN
 SELECT coalesce(sum(calls),0) INTO before_calls FROM pg_stat_xact_user_functions WHERE funcid='private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)'::regprocedure;
 SET LOCAL ROLE service_role;
 r:=public.commercial_automation_database('ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000043','whatsapp_messages','select',
  '{"select":"id,created_at,wa_number_id,from_phone","cardinality":"maybeSingle","filters":[{"field":"company_id","op":"eq","value":"ac960000-0000-4000-a000-000000000001"},{"field":"wa_message_id","op":"eq","value":"qa-wa-1"},{"field":"direction","op":"eq","value":"outbound"}]}');
 RESET ROLE;
 IF r->'data'->>'id'<>'ac970000-0000-4000-a000-000000000001' OR r->'error'<>'null'::jsonb THEN RAISE EXCEPTION 'WhatsApp send confirmation changed';END IF;
 SELECT coalesce(sum(calls),0) INTO after_calls FROM pg_stat_xact_user_functions WHERE funcid='private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)'::regprocedure;
 IF after_calls-before_calls<>1 THEN RAISE EXCEPTION 'WhatsApp lookup projected % rows for one identifier',after_calls-before_calls;END IF;
 SET LOCAL ROLE service_role;
 FOREACH identifier IN ARRAY ARRAY['qa-wa-3','qa-wa-4'] LOOP
  r:=public.commercial_automation_database('ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000043','whatsapp_messages','select',
   jsonb_build_object('filters',jsonb_build_array(jsonb_build_object('field','wa_message_id','op','eq','value',identifier))));
  IF r->'data'<>'[]'::jsonb THEN RAISE EXCEPTION 'Identifier filter exposed private or foreign WhatsApp message';END IF;
 END LOOP;
 RESET ROLE;
END $test$;
-- commercial_member caches only within a transaction. Drop the warmed request
-- state before changing membership; separate HTTP requests do not share it.
ROLLBACK TO before_read_request;
SET LOCAL session_replication_role=replica;
UPDATE public.profiles SET company_id='ac960000-0000-4000-a000-000000000002' WHERE id='ac960000-0000-4000-a000-000000000010';
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb;BEGIN
 r:=public.commercial_automation_database('ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000043','marketing_contacts','select','{"count":"exact"}');
 IF r->'data'<>'[]'::jsonb OR r->>'count'<>'0' THEN RAISE EXCEPTION 'Revoked member retained access';END IF;
 r:=public.commercial_automation_database('ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000043','whatsapp_messages','select',
  '{"filters":[{"field":"wa_message_id","op":"eq","value":"qa-wa-1"}]}');
 IF r->'data'<>'[]'::jsonb THEN RAISE EXCEPTION 'Revoked member retained WhatsApp identifier access';END IF;
END $test$;
RESET ROLE;
UPDATE public.automation_queue SET status='completed' WHERE id='ac960000-0000-4000-a000-000000000043';
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 BEGIN
  PERFORM public.commercial_automation_database('ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000043','marketing_contacts','select');
  RAISE EXCEPTION 'Completed queue accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
DO $test$ DECLARE sig text;r text;BEGIN
 FOREACH sig IN ARRAY ARRAY['private.commercial_database_read_context(uuid,uuid)','private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)'] LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(r,sig,'EXECUTE') THEN RAISE EXCEPTION 'Internal execution context callable by %',r;END IF;
  END LOOP;
 END LOOP;
END $test$;
ROLLBACK;
