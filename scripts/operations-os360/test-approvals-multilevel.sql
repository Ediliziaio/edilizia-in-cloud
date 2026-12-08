-- Native full-replay synthetic fixture only; genuine GoTrue sessions already exist.
-- No provider/effect is invoked. Every fixture, vote, session/role change rolls back.
BEGIN;
SET LOCAL statement_timeout='30s';SET LOCAL lock_timeout='3s';
CREATE FUNCTION pg_temp.inc19_actor(p_actor uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE sid uuid;BEGIN
 SELECT id INTO sid FROM auth.sessions WHERE user_id=p_actor AND(not_after IS NULL OR not_after>now()) ORDER BY created_at DESC LIMIT 1;
 IF sid IS NULL THEN RAISE EXCEPTION 'Login genuine local actor required: %',p_actor;END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated','session_id',sid)::text,true);
 PERFORM set_config('request.jwt.claim.sub',p_actor::text,true);PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}',true);
END$$;
SELECT pg_temp.inc19_actor('d2000000-0000-4000-a000-000000000010');SET LOCAL ROLE authenticated;
INSERT INTO public.marketing_contacts(id,company_id,first_name,assigned_to) VALUES('e1900000-0000-4000-a000-000000000008','d2000000-0000-4000-a000-000000000002','Collaudo multilivello','d2000000-0000-4000-a000-000000000010');
INSERT INTO public.automation_flows(id,company_id,name,created_by,status,version,config_json) VALUES
('e1900000-0000-4000-a000-000000000006','d2000000-0000-4000-a000-000000000002','Test due livelli rollback','d2000000-0000-4000-a000-000000000010','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":60,"approval_levels":[{"label":"Responsabile","approver_id":"d2000000-0000-4000-a000-000000000010"},{"label":"Titolare","approver_id":"d2000000-0000-4000-a000-000000001910"}]},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}'),
('e1900000-0000-4000-a000-000000000016','d2000000-0000-4000-a000-000000000002','Test tre livelli rollback','d2000000-0000-4000-a000-000000000010','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":60,"approval_levels":[{"label":"Responsabile","approver_id":"d2000000-0000-4000-a000-000000000010"},{"label":"Ufficio","approver_id":"d2000000-0000-4000-a000-000000001910"},{"label":"Titolare","approver_id":"d2000000-0000-4000-a000-000000001911"}]},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}'),
('e1900000-0000-4000-a000-000000000026','d2000000-0000-4000-a000-000000000002','Test singolo compatibile rollback','d2000000-0000-4000-a000-000000000010','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":60,"approver_ids":["d2000000-0000-4000-a000-000000000010"]},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}');
INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,config_json)
SELECT CASE id WHEN 'e1900000-0000-4000-a000-000000000006' THEN 'e1900000-0000-4000-a000-000000000007'::uuid WHEN 'e1900000-0000-4000-a000-000000000016' THEN 'e1900000-0000-4000-a000-000000000017'::uuid ELSE 'e1900000-0000-4000-a000-000000000027'::uuid END,company_id,id,'action','{"item_id":"crea_task","titolo":"Attività multilivello sintetica","assegnato_a":"d2000000-0000-4000-a000-000000000010"}' FROM public.automation_flows WHERE id IN('e1900000-0000-4000-a000-000000000006','e1900000-0000-4000-a000-000000000016','e1900000-0000-4000-a000-000000000026');
RESET ROLE;
CREATE FUNCTION pg_temp.inc19_service() RETURNS void LANGUAGE plpgsql AS $$BEGIN
 EXECUTE 'RESET ROLE';PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);PERFORM set_config('request.jwt.claim.sub','',true);PERFORM set_config('request.jwt.claim.role','',true);
 PERFORM set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}',true);EXECUTE 'SET LOCAL ROLE service_role';
END$$;
CREATE FUNCTION pg_temp.inc19_seed(p_flow uuid DEFAULT 'e1900000-0000-4000-a000-000000000006') RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE c uuid:='d2000000-0000-4000-a000-000000000002';q uuid:=gen_random_uuid();e uuid:=gen_random_uuid();node uuid;p jsonb;BEGIN
 PERFORM pg_temp.inc19_service();SELECT id INTO node FROM public.automation_nodes WHERE flow_id=p_flow;
 INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES(e,c,p_flow,'e1900000-0000-4000-a000-000000000008','contact',1,'active');
 INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES(q,c,p_flow,e,node,'e1900000-0000-4000-a000-000000000008','contact','pending','{"payload":{}}');
 p:=public.operations_approval_prepare(c,q);RETURN p||jsonb_build_object('queue',q,'flow',p_flow);
END$$;
CREATE FUNCTION pg_temp.inc19_decide(p_actor uuid,p jsonb,p_decision text DEFAULT 'approved') RETURNS jsonb LANGUAGE plpgsql AS $$BEGIN
 EXECUTE 'RESET ROLE';PERFORM pg_temp.inc19_actor(p_actor);EXECUTE 'SET LOCAL ROLE authenticated';
 RETURN public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(p->>'proposal_id')::uuid,p->>'hash',p_decision);
END$$;

SAVEPOINT two_levels;
DO $test$ DECLARE p jsonb;r jsonb;preview jsonb;deadline timestamptz;denied boolean:=false;token uuid:=gen_random_uuid();c uuid:='d2000000-0000-4000-a000-000000000002';BEGIN
 p:=pg_temp.inc19_seed();IF p->>'multilevel_schema_version'<>'1' OR p->>'approval_levels_total'<>'2' THEN RAISE EXCEPTION 'Native multilevel prepare proof missing';END IF;
 BEGIN PERFORM pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001910',p);EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Future approver skipped level one';END IF;
 r:=pg_temp.inc19_decide('d2000000-0000-4000-a000-000000000010',p);IF r->>'changed'<>'true' OR r->>'state'<>'pending' THEN RAISE EXCEPTION 'First vote did not remain pending';END IF;
 PERFORM pg_temp.inc19_service();
 SELECT expires_at INTO deadline FROM private.operations_approval_receipts WHERE proposal_id=(p->>'proposal_id')::uuid;
 IF (SELECT status FROM public.ai_action_proposals WHERE id=(p->>'proposal_id')::uuid)<>'pending' THEN RAISE EXCEPTION 'First vote confirmed proposal too soon';END IF;
 IF public.operations_approval_claim(c,(p->>'queue')::uuid,token)->>'claimed'<>'false' THEN RAISE EXCEPTION 'Early claim succeeded';END IF;
 EXECUTE 'RESET ROLE';PERFORM pg_temp.inc19_actor('d2000000-0000-4000-a000-000000001910');EXECUTE 'SET LOCAL ROLE authenticated';
 preview:=public.operations_approvals_list(c,(p->>'flow')::uuid)->0;
 IF preview->'approval_progress'->>'current'<>'2' OR preview->'approval_progress'->>'completed'<>'1' OR preview->'approval_progress'->>'can_decide'<>'true' THEN RAISE EXCEPTION 'Current next-stage DTO incorrect';END IF;
 r:=pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001910',p);IF r->>'state'<>'approved' THEN RAISE EXCEPTION 'Final approval failed';END IF;
 IF pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001910',p)->>'changed'<>'false' THEN RAISE EXCEPTION 'Duplicate final decision accepted';END IF;
 PERFORM pg_temp.inc19_service();
 IF (SELECT expires_at FROM private.operations_approval_receipts WHERE proposal_id=(p->>'proposal_id')::uuid) IS DISTINCT FROM deadline THEN RAISE EXCEPTION 'Global expiry extended';END IF;
 r:=public.operations_approval_claim(c,(p->>'queue')::uuid,token);IF r->>'claimed'<>'true' OR r->>'multilevel_schema_version'<>'1' OR r->>'approval_levels_total'<>'2' THEN RAISE EXCEPTION 'Fully approved claim proof failed';END IF;
 IF public.operations_approval_claim(c,(p->>'queue')::uuid,gen_random_uuid())->>'claimed'<>'false' THEN RAISE EXCEPTION 'Duplicate claim accepted';END IF;
 IF NOT public.operations_approval_verify(c,(p->>'queue')::uuid,token) THEN RAISE EXCEPTION 'Fully approved verify failed';END IF;
 RAISE NOTICE 'PASS two ordered levels, no early effect, correct DTO, immutable deadline, one claim';
END$test$;
ROLLBACK TO two_levels;RESET ROLE;

SAVEPOINT three_levels;
DO $test$ DECLARE p jsonb;r jsonb;c uuid:='d2000000-0000-4000-a000-000000000002';BEGIN
 p:=pg_temp.inc19_seed('e1900000-0000-4000-a000-000000000016');
 PERFORM pg_temp.inc19_decide('d2000000-0000-4000-a000-000000000010',p);
 PERFORM pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001910',p);
 PERFORM pg_temp.inc19_service();IF public.operations_approval_claim(c,(p->>'queue')::uuid,gen_random_uuid())->>'claimed'<>'false' THEN RAISE EXCEPTION 'Third level bypassed';END IF;
 r:=pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001911',p);IF r->>'state'<>'approved' THEN RAISE EXCEPTION 'Third vote failed';END IF;
 PERFORM pg_temp.inc19_service();IF public.operations_approval_claim(c,(p->>'queue')::uuid,gen_random_uuid())->>'claimed'<>'true' THEN RAISE EXCEPTION 'Three-level claim failed';END IF;
 RAISE NOTICE 'PASS three distinct ordered approvers';
END$test$;
ROLLBACK TO three_levels;RESET ROLE;

SAVEPOINT rejection;
DO $test$ DECLARE p jsonb;r jsonb;c uuid:='d2000000-0000-4000-a000-000000000002';BEGIN
 p:=pg_temp.inc19_seed();r:=pg_temp.inc19_decide('d2000000-0000-4000-a000-000000000010',p,'rejected');IF r->>'state'<>'rejected' THEN RAISE EXCEPTION 'First-level rejection failed';END IF;
 PERFORM pg_temp.inc19_service();IF public.operations_approval_claim(c,(p->>'queue')::uuid,gen_random_uuid())->>'claimed'<>'false' THEN RAISE EXCEPTION 'Rejected proposal claimed';END IF;
 RAISE NOTICE 'PASS rejection at first level stops the action';
END$test$;
ROLLBACK TO rejection;RESET ROLE;
DO $test$ DECLARE p jsonb;r jsonb;c uuid:='d2000000-0000-4000-a000-000000000002';BEGIN
 p:=pg_temp.inc19_seed();PERFORM pg_temp.inc19_decide('d2000000-0000-4000-a000-000000000010',p);
 r:=pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001910',p,'rejected');IF r->>'state'<>'rejected' THEN RAISE EXCEPTION 'Second-level rejection failed';END IF;
 PERFORM pg_temp.inc19_service();IF public.operations_approval_claim(c,(p->>'queue')::uuid,gen_random_uuid())->>'claimed'<>'false' THEN RAISE EXCEPTION 'Later rejected proposal claimed';END IF;
 RAISE NOTICE 'PASS rejection at either level stops the action';
END$test$;
ROLLBACK TO rejection;RESET ROLE;

SAVEPOINT revoked_session;
DO $test$ DECLARE p jsonb;r jsonb;sid uuid;c uuid:='d2000000-0000-4000-a000-000000000002';BEGIN
 p:=pg_temp.inc19_seed();PERFORM pg_temp.inc19_decide('d2000000-0000-4000-a000-000000000010',p);
 EXECUTE 'RESET ROLE';SELECT (approval_steps->0->>'session_id')::uuid INTO sid FROM private.operations_approval_receipts WHERE proposal_id=(p->>'proposal_id')::uuid;DELETE FROM auth.sessions WHERE id=sid;
 r:=pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001910',p);IF r->>'changed'<>'false' OR r->>'state'<>'invalid' THEN RAISE EXCEPTION 'Prior revoked session accepted';END IF;
 PERFORM pg_temp.inc19_service();IF public.operations_approval_claim(c,(p->>'queue')::uuid,gen_random_uuid())->>'claimed'<>'false' THEN RAISE EXCEPTION 'Revoked chain claimed';END IF;
 RAISE NOTICE 'PASS earlier session revocation invalidates later consent';
END$test$;
ROLLBACK TO revoked_session;RESET ROLE;

SAVEPOINT revoked_after_claim;
DO $test$ DECLARE p jsonb;sid uuid;token uuid:=gen_random_uuid();c uuid:='d2000000-0000-4000-a000-000000000002';BEGIN
 p:=pg_temp.inc19_seed();PERFORM pg_temp.inc19_decide('d2000000-0000-4000-a000-000000000010',p);PERFORM pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001910',p);
 PERFORM pg_temp.inc19_service();IF public.operations_approval_claim(c,(p->>'queue')::uuid,token)->>'claimed'<>'true' THEN RAISE EXCEPTION 'Initial claim failed';END IF;
 EXECUTE 'RESET ROLE';SELECT (approval_steps->0->>'session_id')::uuid INTO sid FROM private.operations_approval_receipts WHERE proposal_id=(p->>'proposal_id')::uuid;DELETE FROM auth.sessions WHERE id=sid;
 PERFORM pg_temp.inc19_service();IF public.operations_approval_verify(c,(p->>'queue')::uuid,token) THEN RAISE EXCEPTION 'Earlier session revocation ignored at final verify';END IF;
 RAISE NOTICE 'PASS all earlier approvals rechecked after claim';
END$test$;
ROLLBACK TO revoked_after_claim;RESET ROLE;

SAVEPOINT expiry;
DO $test$ DECLARE p jsonb;r jsonb;BEGIN
 p:=pg_temp.inc19_seed();PERFORM pg_temp.inc19_decide('d2000000-0000-4000-a000-000000000010',p);
 EXECUTE 'RESET ROLE';UPDATE private.operations_approval_receipts SET expires_at=now()-interval '1 second' WHERE proposal_id=(p->>'proposal_id')::uuid;
 r:=pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001910',p);IF r->>'state'<>'invalid' THEN RAISE EXCEPTION 'Expired chain accepted';END IF;
 RAISE NOTICE 'PASS global expiry never resets at the next level';
END$test$;
ROLLBACK TO expiry;RESET ROLE;

SAVEPOINT revision;
DO $test$ DECLARE p jsonb;r jsonb;BEGIN
 p:=pg_temp.inc19_seed();PERFORM pg_temp.inc19_decide('d2000000-0000-4000-a000-000000000010',p);
 EXECUTE 'RESET ROLE';UPDATE public.automation_flows SET version=version+1 WHERE id=(p->>'flow')::uuid;
 r:=pg_temp.inc19_decide('d2000000-0000-4000-a000-000000001910',p);IF r->>'state'<>'invalid' THEN RAISE EXCEPTION 'Changed flow version accepted';END IF;
 RAISE NOTICE 'PASS new flow revision invalidates the complete chain';
END$test$;
ROLLBACK TO revision;RESET ROLE;

SAVEPOINT legacy;
DO $test$ DECLARE p jsonb;r jsonb;c uuid:='d2000000-0000-4000-a000-000000000002';BEGIN
 p:=pg_temp.inc19_seed('e1900000-0000-4000-a000-000000000026');r:=pg_temp.inc19_decide('d2000000-0000-4000-a000-000000000010',p);
 IF r->>'state'<>'approved' THEN RAISE EXCEPTION 'Single approval changed behavior';END IF;
 PERFORM pg_temp.inc19_service();IF public.operations_approval_claim(c,(p->>'queue')::uuid,gen_random_uuid())->>'claimed'<>'true' THEN RAISE EXCEPTION 'Legacy claim failed';END IF;
 RAISE NOTICE 'PASS existing single-level policy remains compatible';
END$test$;
ROLLBACK TO legacy;RESET ROLE;

DO $test$ DECLARE signature text;BEGIN
 FOREACH signature IN ARRAY ARRAY['private.operations_approval_prepare_single(uuid,uuid)','private.operations_approval_decide_single(uuid,uuid,text,text)','private.operations_approval_claim_single(uuid,uuid,uuid)','private.operations_approval_verify_single(uuid,uuid,uuid,jsonb)','private.operations_approver_allowed_single(uuid,uuid,jsonb)','private.operations_approvals_list_single(uuid,uuid)','private.operations_approval_capabilities_single(uuid)'] LOOP
  IF has_function_privilege('authenticated',signature,'EXECUTE') OR has_function_privilege('anon',signature,'EXECUTE') OR has_function_privilege('service_role',signature,'EXECUTE') THEN RAISE EXCEPTION 'Single-entry API bypass exposed: %',signature;END IF;
 END LOOP;
 RAISE NOTICE 'PASS old single-stage entry points are private and revoked';
END$test$;
ROLLBACK;
