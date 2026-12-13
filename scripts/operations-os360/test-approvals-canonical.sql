-- Full replay database ONLY. All test records are synthetic; transaction always rolls back.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='3s';
INSERT INTO auth.sessions(id,user_id,created_at,updated_at,not_after) VALUES('d4000000-0000-4000-a000-000000000100','d2000000-0000-4000-a000-000000000010',now(),now(),now()+interval '1 hour');
SELECT set_config('request.jwt.claims','{"sub":"d2000000-0000-4000-a000-000000000010","role":"authenticated","session_id":"d4000000-0000-4000-a000-000000000100"}',true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000000010',true),set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.marketing_contacts(id,company_id,first_name,phone,assigned_to)VALUES('d4000000-0000-4000-a000-000000000008','d2000000-0000-4000-a000-000000000002','Collaudo approvazione','393330000000','d2000000-0000-4000-a000-000000000010');
INSERT INTO public.automation_flows(id,company_id,name,created_by,status,version,config_json)VALUES('d4000000-0000-4000-a000-000000000006','d2000000-0000-4000-a000-000000000002','Collaudo ricevuta — annullato','d2000000-0000-4000-a000-000000000010','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":60},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}');
INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES('d4000000-0000-4000-a000-000000000007','d2000000-0000-4000-a000-000000000002','d4000000-0000-4000-a000-000000000006','action','{"item_id":"crea_task","titolo":"Attività approvata sintetica","assegnato_a":"d2000000-0000-4000-a000-000000000010"}');
SELECT set_config('request.jwt.claim.role','service_role',true);
SET LOCAL ROLE service_role;
INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES('d4000000-0000-4000-a000-000000000011','d2000000-0000-4000-a000-000000000002','d4000000-0000-4000-a000-000000000006','d4000000-0000-4000-a000-000000000008','contact',1,'active');
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES('d4000000-0000-4000-a000-000000000012','d2000000-0000-4000-a000-000000000002','d4000000-0000-4000-a000-000000000006','d4000000-0000-4000-a000-000000000011','d4000000-0000-4000-a000-000000000007','d4000000-0000-4000-a000-000000000008','contact','pending','{"payload":{}}');
DO $$DECLARE c uuid:='d2000000-0000-4000-a000-000000000002';q uuid:='d4000000-0000-4000-a000-000000000012';f uuid:='d4000000-0000-4000-a000-000000000006';p jsonb;r jsonb;BEGIN
 p:=public.operations_approval_prepare(c,q);
 IF p->>'state'<>'pending' OR public.operations_approval_prepare(c,q)->>'proposal_id' IS DISTINCT FROM p->>'proposal_id' THEN RAISE EXCEPTION 'Duplicate proposal';END IF;
 RAISE NOTICE 'PASS full-replay pending proposal persists once';
 PERFORM set_config('request.jwt.claim.role','authenticated',true);EXECUTE 'SET LOCAL ROLE authenticated';
 IF jsonb_array_length(public.operations_approvals_list(c,f))<>1 THEN RAISE EXCEPTION 'Authorized preview missing';END IF;
 IF EXISTS(SELECT 1 FROM public.ai_action_proposals WHERE id=(p->>'proposal_id')::uuid) THEN RAISE EXCEPTION 'Generic proposal visibility leak';END IF;
 RAISE NOTICE 'PASS full-replay minimized preview and native restrictive RLS';
 r:=public.operations_approval_decide(c,(p->>'proposal_id')::uuid,p->>'hash','approved');IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'Decision failed';END IF;
 IF public.operations_approval_decide(c,(p->>'proposal_id')::uuid,p->>'hash','approved')->>'changed'<>'false' THEN RAISE EXCEPTION 'Duplicate decision';END IF;
 RAISE NOTICE 'PASS full-replay selective decision CAS';
 PERFORM set_config('request.jwt.claim.role','service_role',true);EXECUTE 'SET LOCAL ROLE service_role';
 IF public.operations_approval_claim(c,q,'d4000000-0000-4000-a000-000000000080')->>'claimed'<>'true' THEN RAISE EXCEPTION 'Claim failed';END IF;
 IF public.operations_approval_claim(c,q,'d4000000-0000-4000-a000-000000000081')->>'claimed'<>'false' THEN RAISE EXCEPTION 'Duplicate claim';END IF;
 IF NOT public.operations_approval_verify(c,q,'d4000000-0000-4000-a000-000000000080') THEN RAISE EXCEPTION 'Native final verification failed';END IF;
 RAISE NOTICE 'PASS full-replay one-time claim and final current-ACL verification';
 BEGIN
  r:=public.commercial_automation_database(c,q,'tasks','insert','{"select":"id,title","returning":true}',jsonb_build_array(jsonb_build_object('id','d4000000-0000-4000-a000-000000000082','company_id',c,'title','Attività approvata sintetica','assigned_to','d2000000-0000-4000-a000-000000000010','created_by','d2000000-0000-4000-a000-000000000010','contact_id','d4000000-0000-4000-a000-000000000008','priority','normale','status','da_fare')));
  IF r->'error' IS NOT NULL AND r->'error'<>'null'::jsonb THEN RAISE EXCEPTION 'Native task insert denied: %',r;END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tasks WHERE id='d4000000-0000-4000-a000-000000000082' AND company_id=c) THEN RAISE EXCEPTION 'Approved native task missing';END IF;
  IF NOT public.operations_approval_finish(c,q,'d4000000-0000-4000-a000-000000000080',true,jsonb_build_object('task_id','d4000000-0000-4000-a000-000000000082')) THEN RAISE EXCEPTION 'Native receipt finish failed';END IF;
  RAISE NOTICE 'PASS full-replay approved task persists through existing native scoped mutation and receipt';
  RAISE EXCEPTION 'Rollback applied-effect subtest' USING ERRCODE='ZX001';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
 END;

 EXECUTE 'RESET ROLE';
 DELETE FROM auth.sessions WHERE id='d4000000-0000-4000-a000-000000000100';
 PERFORM set_config('request.jwt.claim.role','service_role',true);EXECUTE 'SET LOCAL ROLE service_role';
 IF public.operations_approval_verify(c,q,'d4000000-0000-4000-a000-000000000080') THEN RAISE EXCEPTION 'Revoked session accepted';END IF;
 RAISE NOTICE 'PASS full-replay revoked auth session blocks previously claimed consent';
END$$;
ROLLBACK;
