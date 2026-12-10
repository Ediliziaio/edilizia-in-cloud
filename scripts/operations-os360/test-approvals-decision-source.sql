-- Full replay database ONLY. All test records are synthetic; transaction always rolls back.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='3s';
UPDATE public.staff_permissions SET can_view_marketing_contacts=true,can_edit_marketing=true,can_view_marketing_automations=true,can_view_automazioni=true,sola_lettura=false,permessi_dettagliati=true WHERE user_id='d2000000-0000-4000-a000-000000000011' AND company_id='d2000000-0000-4000-a000-000000000002';

SELECT set_config('request.jwt.claims',jsonb_build_object('sub','d2000000-0000-4000-a000-000000000011','role','authenticated','session_id',(SELECT id FROM auth.sessions WHERE user_id='d2000000-0000-4000-a000-000000000011' AND(not_after IS NULL OR not_after>now()) ORDER BY created_at DESC LIMIT 1))::text,true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000000011',true),set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}',true);
SELECT set_config('request.jwt.claim.role','service_role',true),set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002","x-commercial-actor":"d2000000-0000-4000-a000-000000000011"}',true);
SET LOCAL ROLE service_role;
INSERT INTO public.marketing_contacts(id,company_id,first_name,phone,assigned_to)VALUES('e1800000-0000-4000-a000-000000000008','d2000000-0000-4000-a000-000000000002','Collaudo approvazione','393330000000','d2000000-0000-4000-a000-000000000011');
INSERT INTO public.automation_flows(id,company_id,name,created_by,status,version,config_json)VALUES('e1800000-0000-4000-a000-000000000006','d2000000-0000-4000-a000-000000000002','Collaudo ricevuta — annullato','d2000000-0000-4000-a000-000000000011','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"proposal","allowed_actions":["crea_task"],"approval_ttl_minutes":60},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}');
INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES('e1800000-0000-4000-a000-000000000007','d2000000-0000-4000-a000-000000000002','e1800000-0000-4000-a000-000000000006','action','{"item_id":"crea_task","titolo":"Attività approvata sintetica","assegnato_a":"d2000000-0000-4000-a000-000000000011"}');
SELECT set_config('request.jwt.claim.role','service_role',true);
SET LOCAL ROLE service_role;
INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES('e1800000-0000-4000-a000-000000000011','d2000000-0000-4000-a000-000000000002','e1800000-0000-4000-a000-000000000006','e1800000-0000-4000-a000-000000000008','contact',1,'active');
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES('e1800000-0000-4000-a000-000000000012','d2000000-0000-4000-a000-000000000002','e1800000-0000-4000-a000-000000000006','e1800000-0000-4000-a000-000000000011','e1800000-0000-4000-a000-000000000007','e1800000-0000-4000-a000-000000000008','contact','pending','{"payload":{}}');

-- Three independent native receipts: already claimed, approved but not claimed,
-- and still pending. No task or provider effect is executed in this test.
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)
 SELECT 'e1800000-0000-4000-a000-000000000013',company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json FROM public.automation_queue WHERE id='e1800000-0000-4000-a000-000000000012';
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)
 SELECT 'e1800000-0000-4000-a000-000000000014',company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json FROM public.automation_queue WHERE id='e1800000-0000-4000-a000-000000000012';
DO $test$
DECLARE c uuid:='d2000000-0000-4000-a000-000000000002';f uuid:='e1800000-0000-4000-a000-000000000006';
 q1 uuid:='e1800000-0000-4000-a000-000000000012';q2 uuid:='e1800000-0000-4000-a000-000000000013';q3 uuid:='e1800000-0000-4000-a000-000000000014';
 token uuid:='e1800000-0000-4000-a000-000000000015';a jsonb;b jsonb;pending jsonb;r jsonb;denied boolean:=false;claims text;sub text;claim_role text;headers text;db_role text;
BEGIN
 a:=public.operations_approval_prepare(c,q1);b:=public.operations_approval_prepare(c,q2);pending:=public.operations_approval_prepare(c,q3);
 IF a->>'state'<>'pending' OR b->>'state'<>'pending' OR pending->>'state'<>'pending' THEN RAISE EXCEPTION 'Independent proposals not pending';END IF;
 PERFORM set_config('request.jwt.claim.role','authenticated',true);EXECUTE 'SET LOCAL ROLE authenticated';
 IF NOT EXISTS(SELECT 1 FROM public.marketing_contacts WHERE id='e1800000-0000-4000-a000-000000000008') THEN RAISE EXCEPTION 'Positive source not visible';END IF;
 IF jsonb_array_length(public.operations_approvals_list(c,f))<>3 THEN RAISE EXCEPTION 'Positive previews missing';END IF;
 IF public.operations_approval_decide(c,(a->>'proposal_id')::uuid,a->>'hash','approved')->>'changed'<>'true' THEN RAISE EXCEPTION 'Positive A decision denied';END IF;
 IF public.operations_approval_decide(c,(b->>'proposal_id')::uuid,b->>'hash','approved')->>'changed'<>'true' THEN RAISE EXCEPTION 'Positive B decision denied';END IF;
 EXECUTE 'RESET ROLE';PERFORM set_config('request.jwt.claim.role','service_role',true);EXECUTE 'SET LOCAL ROLE service_role';
 IF public.operations_approval_claim(c,q1,token)->>'claimed'<>'true' THEN RAISE EXCEPTION 'Positive claim denied';END IF;
 IF NOT public.operations_approval_verify(c,q1,token) THEN RAISE EXCEPTION 'Positive verification denied';END IF;
 PERFORM set_config('os360.review.pending_id',pending->>'proposal_id',true);PERFORM set_config('os360.review.pending_hash',pending->>'hash',true);
 RAISE NOTICE 'PASS: positive source/list/decisions/claim/verification';
END $test$;
RESET ROLE;
UPDATE public.staff_permissions SET can_view_marketing_contacts=false WHERE user_id='d2000000-0000-4000-a000-000000000011' AND company_id='d2000000-0000-4000-a000-000000000002';
-- Native helper memoizes per transaction: reset only this synthetic actor's
-- changed permission to model a new request while keeping a rollback-only test.
SELECT set_config('permessi.ad200000000004000a000000000000011_can_view_marketing_contacts','',true);
SELECT set_config('request.jwt.claim.role','service_role',true);SET LOCAL ROLE service_role;
DO $test$
DECLARE c uuid:='d2000000-0000-4000-a000-000000000002';f uuid:='e1800000-0000-4000-a000-000000000006';
 q1 uuid:='e1800000-0000-4000-a000-000000000012';q2 uuid:='e1800000-0000-4000-a000-000000000013';q3 uuid:='e1800000-0000-4000-a000-000000000014';
 token uuid:='e1800000-0000-4000-a000-000000000015';r jsonb;denied boolean:=false;claims text;sub text;claim_role text;headers text;db_role text;
BEGIN
 PERFORM set_config('request.jwt.claim.role','authenticated',true);EXECUTE 'SET LOCAL ROLE authenticated';
 IF EXISTS(SELECT 1 FROM public.marketing_contacts WHERE id='e1800000-0000-4000-a000-000000000008') THEN RAISE EXCEPTION 'Revoked source still visible';END IF;
 IF jsonb_array_length(public.operations_approvals_list(c,f))<>0 THEN RAISE EXCEPTION 'Revoked preview still visible';END IF;
 BEGIN
  r:=public.operations_approval_decide(c,current_setting('os360.review.pending_id')::uuid,current_setting('os360.review.pending_hash'),'approved');denied:=coalesce(r->>'changed','false')<>'true';
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'Hidden source accepted direct ID/hash approval';END IF;
 EXECUTE 'RESET ROLE';PERFORM set_config('request.jwt.claim.role','service_role',true);EXECUTE 'SET LOCAL ROLE service_role';
 db_role:=current_user;claims:=current_setting('request.jwt.claims',true);sub:=current_setting('request.jwt.claim.sub',true);claim_role:=current_setting('request.jwt.claim.role',true);headers:=current_setting('request.headers',true);
 IF public.operations_approval_verify(c,q1,token) THEN RAISE EXCEPTION 'Claimed receipt survived source revocation';END IF;
 IF public.operations_approval_claim(c,q2,token)->>'claimed'='true' THEN RAISE EXCEPTION 'Approved receipt claimed after source revocation';END IF;
 IF public.operations_approval_claim(c,q3,token)->>'claimed'='true' THEN RAISE EXCEPTION 'Unapproved receipt claimed';END IF;
 IF current_user IS DISTINCT FROM db_role OR current_setting('request.jwt.claims',true) IS DISTINCT FROM claims OR current_setting('request.jwt.claim.sub',true) IS DISTINCT FROM sub OR current_setting('request.jwt.claim.role',true) IS DISTINCT FROM claim_role OR current_setting('request.headers',true) IS DISTINCT FROM headers THEN RAISE EXCEPTION 'Source probe failed to restore request context';END IF;
 RAISE NOTICE 'PASS: positive decision/list/claim/verify; revoked source hidden; direct decision denied; claim and verify revoked; request context restored';
END $test$;
RESET ROLE;
DO $acl$
DECLARE fn regprocedure;rol text;permission text;
BEGIN
 FOREACH fn IN ARRAY ARRAY['private.operations_approval_actor_row_visible(uuid,uuid,text,uuid)'::regprocedure,'private.operations_approval_actor_source_visible(uuid,uuid,jsonb)'::regprocedure] LOOP
  IF EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) acl WHERE p.oid=fn AND acl.grantee=0 AND acl.privilege_type='EXECUTE') THEN RAISE EXCEPTION 'Helper executable by PUBLIC';END IF;
  IF has_function_privilege('anon',fn,'EXECUTE') THEN RAISE EXCEPTION 'Helper executable by anon';END IF;
  IF has_function_privilege('authenticated',fn,'EXECUTE') THEN RAISE EXCEPTION 'Helper directly executable by authenticated';END IF;
  IF has_function_privilege('service_role',fn,'EXECUTE') THEN RAISE EXCEPTION 'Helper directly executable by service role';END IF;
 END LOOP;

 IF (SELECT rolbypassrls OR rolsuper FROM pg_roles WHERE rolname=(SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='private.operations_approval_actor_row_visible(uuid,uuid,text,uuid)'::regprocedure)) THEN RAISE EXCEPTION 'Row probe owner bypasses RLS';END IF;
 RAISE NOTICE 'PASS: helpers private, no PUBLIC/anon/authenticated/service execute; row probe owner cannot bypass RLS';
END $acl$;
SET LOCAL ROLE authenticated;
DO $direct$ DECLARE denied boolean:=false;BEGIN
 BEGIN
  PERFORM private.operations_approval_actor_row_visible('d2000000-0000-4000-a000-000000000010','d2000000-0000-4000-a000-000000000002','contact','e1800000-0000-4000-a000-000000000008');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Authenticated directly invoked arbitrary-actor helper';END IF;
 RAISE NOTICE 'PASS: authenticated direct arbitrary-actor probe denied';
END $direct$;
RESET ROLE;
ROLLBACK;
