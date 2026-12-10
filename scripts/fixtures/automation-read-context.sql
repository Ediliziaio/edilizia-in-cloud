-- Full-schema regression. Invented data only; all mutations roll back.
BEGIN;
SET LOCAL statement_timeout='30s';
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
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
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
SET LOCAL session_replication_role=replica;
UPDATE public.profiles SET company_id='ac960000-0000-4000-a000-000000000002' WHERE id='ac960000-0000-4000-a000-000000000010';
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb;BEGIN
 r:=public.commercial_automation_database('ac960000-0000-4000-a000-000000000001','ac960000-0000-4000-a000-000000000043','marketing_contacts','select','{"count":"exact"}');
 IF r->'data'<>'[]'::jsonb OR r->>'count'<>'0' THEN RAISE EXCEPTION 'Revoked member retained access';END IF;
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
