-- Independent Increment19 review; genuine session claims supplied by the runner.
-- Synthetic records only, isolated native replay database, always rolled back.
BEGIN;
SET LOCAL statement_timeout='30s';SET LOCAL lock_timeout='3s';
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true),set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}',true);
SET LOCAL ROLE service_role;
INSERT INTO public.marketing_contacts(id,company_id,first_name,assigned_to)VALUES('e19b0000-0000-4000-a000-000000000008','d2000000-0000-4000-a000-000000000002','Collaudo indipendente livelli','d2000000-0000-4000-a000-000000000010');
INSERT INTO public.automation_flows(id,company_id,name,created_by,status,version,config_json)VALUES('e19b0000-0000-4000-a000-000000000006','d2000000-0000-4000-a000-000000000002','Collaudo indipendente livelli — rollback','d2000000-0000-4000-a000-000000000010','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":60,"approval_levels":[{"label":"Responsabile","approver_id":"d2000000-0000-4000-a000-000000001910"},{"label":"Titolare","approver_id":"d2000000-0000-4000-a000-000000001911"}]},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}');
INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES('e19b0000-0000-4000-a000-000000000007','d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000006','action','{"item_id":"crea_task","titolo":"Verificare consenso ordinato","assegnato_a":"d2000000-0000-4000-a000-000000000010"}');
INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES('e19b0000-0000-4000-a000-000000000011','d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000006','e19b0000-0000-4000-a000-000000000008','contact',1,'active');
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES('e19b0000-0000-4000-a000-000000000012','d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000006','e19b0000-0000-4000-a000-000000000011','e19b0000-0000-4000-a000-000000000007','e19b0000-0000-4000-a000-000000000008','contact','pending','{"payload":{}}');
DO $$DECLARE p jsonb;BEGIN p:=public.operations_approval_prepare('d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000012');IF p->>'multilevel_schema_version'<>'1' OR p->>'approval_levels_total'<>'2' THEN RAISE EXCEPTION 'Multilevel prepare not attested';END IF;PERFORM set_config('os360.review.pid',p->>'proposal_id',true);PERFORM set_config('os360.review.hash',p->>'hash',true);END$$;
RESET ROLE;
SAVEPOINT baseline;
-- Future level cannot vote early.
SELECT set_config('request.jwt.claims',current_setting('os360.review.approver3'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001911',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$DECLARE denied boolean:=false;BEGIN BEGIN PERFORM public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',current_setting('os360.review.pid')::uuid,current_setting('os360.review.hash'),'approved');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Future approver voted early';END IF;END$$;
RESET ROLE;
SELECT set_config('request.jwt.claims',current_setting('os360.review.approver2'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001910',true);SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;BEGIN r:=public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',current_setting('os360.review.pid')::uuid,current_setting('os360.review.hash'),'approved');IF r->>'changed'<>'true' OR r->>'state'<>'pending' THEN RAISE EXCEPTION 'First vote must remain pending';END IF;END$$;
RESET ROLE;
SAVEPOINT first_vote;
-- Revocation of the FIRST session blocks a valid second approver.
DELETE FROM auth.sessions WHERE id=(current_setting('os360.review.approver2')::jsonb->>'session_id')::uuid;
SELECT set_config('request.jwt.claims',current_setting('os360.review.approver3'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001911',true);SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;BEGIN r:=public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',current_setting('os360.review.pid')::uuid,current_setting('os360.review.hash'),'approved');IF r->>'changed'='true' THEN RAISE EXCEPTION 'Second vote accepted a revoked prior session';END IF;END$$;
ROLLBACK TO first_vote;
-- Restore the first session via savepoint, then complete and claim once.
SELECT set_config('request.jwt.claims',current_setting('os360.review.approver3'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001911',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;BEGIN r:=public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',current_setting('os360.review.pid')::uuid,current_setting('os360.review.hash'),'approved');IF r->>'changed'<>'true' OR r->>'state'<>'approved' THEN RAISE EXCEPTION 'Final vote missing';END IF;END$$;
RESET ROLE;SELECT set_config('request.jwt.claims','{"role":"service_role"}',true),set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','',true);SET LOCAL ROLE service_role;
DO $$BEGIN
 IF public.operations_approval_claim('d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000012','e19b0000-0000-4000-a000-000000000080')->>'claimed'<>'true' THEN RAISE EXCEPTION 'Complete chain not claimable';END IF;
 IF public.operations_approval_claim('d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000012','e19b0000-0000-4000-a000-000000000081')->>'claimed'='true' THEN RAISE EXCEPTION 'Chain claimed twice';END IF;
 IF NOT public.operations_approval_verify('d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000012','e19b0000-0000-4000-a000-000000000080') THEN RAISE EXCEPTION 'Current complete chain rejected';END IF;
END$$;
RESET ROLE;
SAVEPOINT claimed_receipt;
-- Current role of every prior approver is required, not just the final actor.
DELETE FROM public.user_roles WHERE user_id='d2000000-0000-4000-a000-000000001910' AND role::text='company_admin';
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true),set_config('request.jwt.claim.role','service_role',true);SET LOCAL ROLE service_role;
DO $$BEGIN IF public.operations_approval_verify('d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000012','e19b0000-0000-4000-a000-000000000080') THEN RAISE EXCEPTION 'Claimed receipt survived revoked first role';END IF;END$$;
ROLLBACK TO claimed_receipt;
-- Archived source blocks the complete chain even if all approver roles remain valid.
UPDATE public.marketing_contacts SET deleted_at=clock_timestamp() WHERE id='e19b0000-0000-4000-a000-000000000008';
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true),set_config('request.jwt.claim.role','service_role',true);SET LOCAL ROLE service_role;
DO $$BEGIN IF public.operations_approval_verify('d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000012','e19b0000-0000-4000-a000-000000000080') THEN RAISE EXCEPTION 'Claimed receipt survived archived source';END IF;END$$;
ROLLBACK TO claimed_receipt;
-- Once claimed, revoking the FIRST vote still blocks final effects.
DELETE FROM auth.sessions WHERE id=(current_setting('os360.review.approver2')::jsonb->>'session_id')::uuid;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true),set_config('request.jwt.claim.role','service_role',true);SET LOCAL ROLE service_role;
DO $$BEGIN IF public.operations_approval_verify('d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000012','e19b0000-0000-4000-a000-000000000080') THEN RAISE EXCEPTION 'Claimed receipt survived revoked first approver';END IF;END$$;
ROLLBACK TO baseline;
-- Rejecting at the first level terminates the chain without any effect.
SELECT set_config('request.jwt.claims',current_setting('os360.review.approver2'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001910',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;preview jsonb;BEGIN
 r:=public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',current_setting('os360.review.pid')::uuid,current_setting('os360.review.hash'),'rejected');IF r->>'changed'<>'true' OR r->>'state'<>'rejected' THEN RAISE EXCEPTION 'Rejection did not terminate chain';END IF;
 SELECT value INTO preview FROM jsonb_array_elements(public.operations_approvals_list('d2000000-0000-4000-a000-000000000002','e19b0000-0000-4000-a000-000000000006')) WHERE value->>'proposal_id'=current_setting('os360.review.pid');
 IF preview->'approval_progress'->>'can_decide'<>'false' OR preview->'approval_progress'->>'completed'<>'0' OR preview->'approval_progress'->>'current'<>'1' THEN RAISE EXCEPTION 'Rejected DTO inconsistent';END IF;
END$$;
RESET ROLE;
DO $$DECLARE helper regprocedure;BEGIN FOR helper IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname LIKE 'operations_%_single' LOOP
 IF has_function_privilege('authenticated',helper,'EXECUTE') OR has_function_privilege('anon',helper,'EXECUTE') OR has_function_privilege('service_role',helper,'EXECUTE') THEN RAISE EXCEPTION 'Single-stage backup exposed: %',helper;END IF;
END LOOP;END$$;
ROLLBACK;
