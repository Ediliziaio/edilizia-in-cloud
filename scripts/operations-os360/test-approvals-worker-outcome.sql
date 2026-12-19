-- Full replay database ONLY. All test records are synthetic; transaction always rolls back.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='3s';
UPDATE public.staff_permissions SET can_view_marketing_contacts=true,can_edit_marketing=true,can_view_marketing_automations=true,can_view_automazioni=true,sola_lettura=false,permessi_dettagliati=true WHERE user_id='d2000000-0000-4000-a000-000000000011' AND company_id='d2000000-0000-4000-a000-000000000002';

SELECT set_config('request.jwt.claims',jsonb_build_object('sub','d2000000-0000-4000-a000-000000000011','role','authenticated','session_id',(SELECT id FROM auth.sessions WHERE user_id='d2000000-0000-4000-a000-000000000011' AND(not_after IS NULL OR not_after>now()) ORDER BY created_at DESC LIMIT 1))::text,true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000000011',true),set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}',true);
SELECT set_config('request.jwt.claim.role','service_role',true),set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002","x-commercial-actor":"d2000000-0000-4000-a000-000000000011"}',true);
SET LOCAL ROLE service_role;
INSERT INTO public.marketing_contacts(id,company_id,first_name,phone,assigned_to)VALUES('e1880000-0000-4000-a000-000000000008','d2000000-0000-4000-a000-000000000002','Collaudo approvazione','393330000000','d2000000-0000-4000-a000-000000000011');
INSERT INTO public.automation_flows(id,company_id,name,created_by,status,version,config_json)VALUES('e1880000-0000-4000-a000-000000000006','d2000000-0000-4000-a000-000000000002','Collaudo ricevuta — annullato','d2000000-0000-4000-a000-000000000011','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"proposal","allowed_actions":["crea_task"],"approval_ttl_minutes":60},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}');
INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES('e1880000-0000-4000-a000-000000000007','d2000000-0000-4000-a000-000000000002','e1880000-0000-4000-a000-000000000006','action','{"item_id":"crea_task","titolo":"Attività approvata sintetica","assegnato_a":"d2000000-0000-4000-a000-000000000011"}');
SELECT set_config('request.jwt.claim.role','service_role',true);
SET LOCAL ROLE service_role;
INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES('e1880000-0000-4000-a000-000000000011','d2000000-0000-4000-a000-000000000002','e1880000-0000-4000-a000-000000000006','e1880000-0000-4000-a000-000000000008','contact',1,'active');
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES('e1880000-0000-4000-a000-000000000012','d2000000-0000-4000-a000-000000000002','e1880000-0000-4000-a000-000000000006','e1880000-0000-4000-a000-000000000011','e1880000-0000-4000-a000-000000000007','e1880000-0000-4000-a000-000000000008','contact','pending','{"payload":{}}');

-- Three independent native receipts: already claimed, approved but not claimed,
-- and still pending. No task or provider effect is executed in this test.
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)
 SELECT 'e1880000-0000-4000-a000-000000000013',company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json FROM public.automation_queue WHERE id='e1880000-0000-4000-a000-000000000012';
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)
 SELECT 'e1880000-0000-4000-a000-000000000014',company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json FROM public.automation_queue WHERE id='e1880000-0000-4000-a000-000000000012';
DO $outcome$
DECLARE c uuid:='d2000000-0000-4000-a000-000000000002';f uuid:='e1880000-0000-4000-a000-000000000006';q uuid:='e1880000-0000-4000-a000-000000000012';token uuid:='e1880000-0000-4000-a000-000000000015';p jsonb;r jsonb;preview jsonb;user_claims text:=current_setting('request.jwt.claims',true);
BEGIN
 p:=public.operations_approval_prepare(c,q);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.operations_approval_decide(c,(p->>'proposal_id')::uuid,p->>'hash','approved')->>'changed'<>'true' THEN RAISE EXCEPTION 'Decision denied';END IF;
 EXECUTE 'RESET ROLE';
 -- Real PostgREST worker shape: JWT JSON role, no legacy per-claim role GUC.
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);PERFORM set_config('request.jwt.claim.sub','',true);PERFORM set_config('request.jwt.claim.role','',true);EXECUTE 'SET LOCAL ROLE service_role';
 IF public.operations_approval_claim(c,q,token)->>'claimed'<>'true' THEN RAISE EXCEPTION 'Worker claim denied';END IF;
 IF NOT public.operations_approval_verify(c,q,token) THEN RAISE EXCEPTION 'Worker verification denied';END IF;
 IF auth.role() IS DISTINCT FROM 'service_role' OR NOT public.ai_is_service_role() THEN RAISE EXCEPTION 'Worker role shadowed after source probe';END IF;
 r:=public.commercial_automation_database(c,q,'tasks','insert','{"select":"id,title","returning":true}',jsonb_build_array(jsonb_build_object('id','e1880000-0000-4000-a000-000000000082','company_id',c,'title','Attività approvata sintetica','assigned_to','d2000000-0000-4000-a000-000000000011','created_by','d2000000-0000-4000-a000-000000000011','contact_id','e1880000-0000-4000-a000-000000000008','priority','normale','status','da_fare')));
 IF r->'error' IS NOT NULL AND r->'error'<>'null'::jsonb THEN RAISE EXCEPTION 'Task insert denied: %',r;END IF;
 -- Finish is a separate HTTP transaction: no legacy role left by claim/verify.
 PERFORM set_config('request.jwt.claim.role','',true);
 IF NOT public.operations_approval_finish(c,q,token,true,'{"success":true,"output":{"task_id":"e1880000-0000-4000-a000-000000000082"}}') THEN RAISE EXCEPTION 'Worker finish denied';END IF;
 IF public.operations_approval_finish(c,q,token,true,'{}') THEN RAISE EXCEPTION 'Duplicate finish accepted';END IF;
 IF (SELECT count(*) FROM public.tasks WHERE id='e1880000-0000-4000-a000-000000000082')<>1 THEN RAISE EXCEPTION 'Task not persisted once';END IF;
 PERFORM set_config('request.jwt.claims',user_claims,true);PERFORM set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000000011',true);PERFORM set_config('request.jwt.claim.role','authenticated',true);EXECUTE 'SET LOCAL ROLE authenticated';
 SELECT value INTO preview FROM jsonb_array_elements(public.operations_approvals_list(c,f)) WHERE value->>'proposal_id'=p->>'proposal_id';
 IF preview->>'state'<>'applied' OR preview->>'summary' NOT LIKE '%Attività approvata sintetica%' OR preview->'effective_action'<>'null'::jsonb OR preview->'source'<>'{}'::jsonb THEN RAISE EXCEPTION 'Minimized outcome label missing or leaking payload';END IF;
 RAISE NOTICE 'PASS worker JSON-role claim/verify/task/finish once and minimized outcome label';
END $outcome$;
ROLLBACK;
