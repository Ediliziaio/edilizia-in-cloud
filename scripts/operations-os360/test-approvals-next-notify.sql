-- Increment20: bell notification to the next approver. Genuine session claims are
-- supplied by the runner. Synthetic records only, isolated native DB, always rolled back.
BEGIN;
SET LOCAL statement_timeout='30s';SET LOCAL lock_timeout='3s';
CREATE TEMP TABLE os360_n_ids(k text PRIMARY KEY,v text) ON COMMIT DROP;
GRANT ALL ON os360_n_ids TO authenticated,service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true),set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}',true);
SET LOCAL ROLE service_role;
INSERT INTO public.marketing_contacts(id,company_id,first_name,assigned_to)VALUES('e20a0000-0000-4000-a000-000000000008','d2000000-0000-4000-a000-000000000002','Collaudo avvisi turno','d2000000-0000-4000-a000-000000000010');
-- Flow A: three levels, notifications on (key absent = default on).
INSERT INTO public.automation_flows(id,company_id,name,created_by,status,version,config_json)VALUES('e20a0000-0000-4000-a000-000000000006','d2000000-0000-4000-a000-000000000002','Collaudo avvisi turno — rollback','d2000000-0000-4000-a000-000000000010','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":60,"approval_levels":[{"label":"Responsabile","approver_id":"d2000000-0000-4000-a000-000000001910"},{"label":"Direzione","approver_id":"d2000000-0000-4000-a000-000000001911"},{"label":"Titolare","approver_id":"d2000000-0000-4000-a000-000000000010"}]},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}');
INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES('e20a0000-0000-4000-a000-000000000007','d2000000-0000-4000-a000-000000000002','e20a0000-0000-4000-a000-000000000006','action','{"item_id":"crea_task","titolo":"Verificare avvisi di turno","assegnato_a":"d2000000-0000-4000-a000-000000000010"}');
INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES('e20a0000-0000-4000-a000-000000000011','d2000000-0000-4000-a000-000000000002','e20a0000-0000-4000-a000-000000000006','e20a0000-0000-4000-a000-000000000008','contact',1,'active');
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES('e20a0000-0000-4000-a000-000000000012','d2000000-0000-4000-a000-000000000002','e20a0000-0000-4000-a000-000000000006','e20a0000-0000-4000-a000-000000000011','e20a0000-0000-4000-a000-000000000007','e20a0000-0000-4000-a000-000000000008','contact','pending','{"payload":{}}');
-- Flow B: same levels, notifications switched off.
INSERT INTO public.automation_flows(id,company_id,name,created_by,status,version,config_json)VALUES('e20a0000-0000-4000-a000-000000000026','d2000000-0000-4000-a000-000000000002','Collaudo avvisi spenti — rollback','d2000000-0000-4000-a000-000000000010','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":60,"notify_approvers":false,"approval_levels":[{"label":"Responsabile","approver_id":"d2000000-0000-4000-a000-000000001910"},{"label":"Direzione","approver_id":"d2000000-0000-4000-a000-000000001911"}]},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}');
INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES('e20a0000-0000-4000-a000-000000000027','d2000000-0000-4000-a000-000000000002','e20a0000-0000-4000-a000-000000000026','action','{"item_id":"crea_task","titolo":"Avvisi spenti","assegnato_a":"d2000000-0000-4000-a000-000000000010"}');
INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES('e20a0000-0000-4000-a000-000000000031','d2000000-0000-4000-a000-000000000002','e20a0000-0000-4000-a000-000000000026','e20a0000-0000-4000-a000-000000000008','contact',1,'active');
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES('e20a0000-0000-4000-a000-000000000032','d2000000-0000-4000-a000-000000000002','e20a0000-0000-4000-a000-000000000026','e20a0000-0000-4000-a000-000000000031','e20a0000-0000-4000-a000-000000000027','e20a0000-0000-4000-a000-000000000008','contact','pending','{"payload":{}}');
DO $$DECLARE p jsonb;BEGIN
 p:=public.operations_approval_prepare('d2000000-0000-4000-a000-000000000002','e20a0000-0000-4000-a000-000000000012');
 IF p->>'approval_levels_total'<>'3' THEN RAISE EXCEPTION 'Three-level prepare not attested';END IF;
 INSERT INTO os360_n_ids VALUES('pid',p->>'proposal_id'),('hash',p->>'hash');
 -- Repeated prepare (worker retry) must not duplicate the reminder.
 PERFORM public.operations_approval_prepare('d2000000-0000-4000-a000-000000000002','e20a0000-0000-4000-a000-000000000012');
 p:=public.operations_approval_prepare('d2000000-0000-4000-a000-000000000002','e20a0000-0000-4000-a000-000000000032');
 INSERT INTO os360_n_ids VALUES('pid_off',p->>'proposal_id');
END$$;
RESET ROLE;

CREATE TEMP VIEW os360_turn AS SELECT n.* FROM public.notifications n WHERE n.type='operations_approval_turn' AND n.entity_id=(SELECT v::uuid FROM os360_n_ids WHERE k='pid');
DO $$DECLARE n public.notifications;BEGIN
 IF (SELECT count(*) FROM os360_turn)<>1 THEN RAISE EXCEPTION 'Prepare must notify exactly one person, got %',(SELECT count(*) FROM os360_turn);END IF;
 SELECT * INTO n FROM os360_turn;
 IF n.user_id<>'d2000000-0000-4000-a000-000000001910' OR n.is_read OR n.company_id<>'d2000000-0000-4000-a000-000000000002' THEN RAISE EXCEPTION 'First reminder wrong person/company/state';END IF;
 IF n.action_url<>'/azienda/marketing/automazioni/e20a0000-0000-4000-a000-000000000006?tab=impostazioni' OR n.entity_type<>'ai_action_proposal' THEN RAISE EXCEPTION 'Reminder link wrong: %',n.action_url;END IF;
 IF n.body NOT LIKE '%passaggio 1 di 3: Responsabile%' OR n.title<>'Tocca a te approvare' THEN RAISE EXCEPTION 'Reminder text wrong: %',n.body;END IF;
 IF EXISTS(SELECT 1 FROM public.notifications WHERE type='operations_approval_turn' AND entity_id=(SELECT v::uuid FROM os360_n_ids WHERE k='pid_off')) THEN RAISE EXCEPTION 'Switched-off flow still notified';END IF;
 -- Re-firing the trigger without a state change must not duplicate.
 UPDATE private.operations_approval_receipts SET approval_steps=approval_steps WHERE proposal_id=(SELECT v::uuid FROM os360_n_ids WHERE k='pid');
 IF (SELECT count(*) FROM os360_turn)<>1 THEN RAISE EXCEPTION 'Re-fired trigger duplicated the reminder';END IF;
END$$;
SAVEPOINT prepared;

-- 1) First approver votes: their reminder is read, only the second person is notified.
SELECT set_config('request.jwt.claims',current_setting('os360.n.approver2'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001910',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;BEGIN r:=public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_n_ids WHERE k='pid'),(SELECT v FROM os360_n_ids WHERE k='hash'),'approved');IF r->>'state'<>'pending' THEN RAISE EXCEPTION 'First vote must stay pending';END IF;END$$;
-- RLS: the first approver sees only their own (now read) reminder.
DO $$BEGIN IF (SELECT count(*) FROM public.notifications WHERE type='operations_approval_turn' AND entity_id=(SELECT v::uuid FROM os360_n_ids WHERE k='pid'))<>1 THEN RAISE EXCEPTION 'First approver sees other reminders';END IF;END$$;
RESET ROLE;
DO $$BEGIN
 IF (SELECT count(*) FROM os360_turn)<>2 OR (SELECT count(*) FROM os360_turn WHERE NOT is_read)<>1 THEN RAISE EXCEPTION 'After level 1: expected 2 reminders, 1 unread';END IF;
 IF NOT EXISTS(SELECT 1 FROM os360_turn WHERE user_id='d2000000-0000-4000-a000-000000001911' AND NOT is_read AND body LIKE '%passaggio 2 di 3: Direzione%') THEN RAISE EXCEPTION 'Second approver not notified';END IF;
 IF NOT EXISTS(SELECT 1 FROM os360_turn WHERE user_id='d2000000-0000-4000-a000-000000001910' AND is_read) THEN RAISE EXCEPTION 'First reminder not closed';END IF;
 IF EXISTS(SELECT 1 FROM os360_turn WHERE user_id='d2000000-0000-4000-a000-000000000010') THEN RAISE EXCEPTION 'Third approver notified too early';END IF;
END$$;
SAVEPOINT level1;

-- 2) Second approver votes, then tries again: one reminder for the third person only.
SELECT set_config('request.jwt.claims',current_setting('os360.n.approver3'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001911',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;denied boolean:=false;BEGIN
 r:=public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_n_ids WHERE k='pid'),(SELECT v FROM os360_n_ids WHERE k='hash'),'approved');IF r->>'state'<>'pending' THEN RAISE EXCEPTION 'Second vote must stay pending';END IF;
 BEGIN PERFORM public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_n_ids WHERE k='pid'),(SELECT v FROM os360_n_ids WHERE k='hash'),'approved');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Repeated vote accepted';END IF;
END$$;
RESET ROLE;
DO $$BEGIN
 IF (SELECT count(*) FROM os360_turn WHERE user_id='d2000000-0000-4000-a000-000000000010')<>1 OR (SELECT count(*) FROM os360_turn WHERE NOT is_read)<>1 THEN RAISE EXCEPTION 'After level 2: third approver must have exactly one unread reminder';END IF;
END$$;
-- 3) Final vote: chain approved, every reminder read, exactly three in total.
SELECT set_config('request.jwt.claims',current_setting('os360.n.admin'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000000010',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;BEGIN r:=public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_n_ids WHERE k='pid'),(SELECT v FROM os360_n_ids WHERE k='hash'),'approved');IF r->>'state'<>'approved' THEN RAISE EXCEPTION 'Final vote must approve, got %',r;END IF;END$$;
RESET ROLE;
DO $$BEGIN IF (SELECT count(*) FROM os360_turn)<>3 OR EXISTS(SELECT 1 FROM os360_turn WHERE NOT is_read) THEN RAISE EXCEPTION 'Approved chain: expected 3 reminders, all read';END IF;END$$;

-- 4) Rejection at level 2 closes the reminder and notifies nobody else.
ROLLBACK TO level1;
SELECT set_config('request.jwt.claims',current_setting('os360.n.approver3'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001911',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;BEGIN r:=public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_n_ids WHERE k='pid'),(SELECT v FROM os360_n_ids WHERE k='hash'),'rejected');IF r->>'state'<>'rejected' THEN RAISE EXCEPTION 'Rejection missing';END IF;END$$;
RESET ROLE;
DO $$BEGIN IF (SELECT count(*) FROM os360_turn)<>2 OR EXISTS(SELECT 1 FROM os360_turn WHERE NOT is_read) THEN RAISE EXCEPTION 'Rejected chain: reminders must stay 2 and all read';END IF;END$$;

-- 5) Next approver lost the role before their turn: no reminder to a revoked identity.
ROLLBACK TO prepared;
DELETE FROM public.user_roles WHERE user_id='d2000000-0000-4000-a000-000000001911' AND role::text='company_admin';
SELECT set_config('request.jwt.claims',current_setting('os360.n.approver2'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001910',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$BEGIN PERFORM public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_n_ids WHERE k='pid'),(SELECT v FROM os360_n_ids WHERE k='hash'),'approved');END$$;
RESET ROLE;
DO $$BEGIN IF EXISTS(SELECT 1 FROM os360_turn WHERE user_id='d2000000-0000-4000-a000-000000001911') THEN RAISE EXCEPTION 'Revoked approver notified';END IF;END$$;

-- 6) Expired request: the vote invalidates it, the open reminder is closed, no new one.
ROLLBACK TO prepared;
UPDATE private.operations_approval_receipts SET expires_at=clock_timestamp()-interval '1 minute' WHERE proposal_id=(SELECT v::uuid FROM os360_n_ids WHERE k='pid');
SELECT set_config('request.jwt.claims',current_setting('os360.n.approver2'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001910',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;BEGIN r:=public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_n_ids WHERE k='pid'),(SELECT v FROM os360_n_ids WHERE k='hash'),'approved');IF r->>'state'<>'invalid' THEN RAISE EXCEPTION 'Expired vote must invalidate, got %',r;END IF;END$$;
RESET ROLE;
DO $$BEGIN IF (SELECT count(*) FROM os360_turn)<>1 OR EXISTS(SELECT 1 FROM os360_turn WHERE NOT is_read) THEN RAISE EXCEPTION 'Expired chain: one reminder, read';END IF;END$$;

-- 6b) Generic job expires the proposal without touching the receipt: reminder closed.
ROLLBACK TO prepared;
UPDATE public.ai_action_proposals SET status='expired' WHERE id=(SELECT v::uuid FROM os360_n_ids WHERE k='pid');
DO $$BEGIN IF EXISTS(SELECT 1 FROM os360_turn WHERE NOT is_read) THEN RAISE EXCEPTION 'Expired proposal left an unread reminder';END IF;END$$;

-- 7) The trigger function is not callable by API roles; the user cannot forge the dedup row twice.
DO $$BEGIN
 IF has_function_privilege('authenticated','private.operations_approval_turn_close()','EXECUTE') OR has_function_privilege('service_role','private.operations_approval_turn_close()','EXECUTE') OR has_function_privilege('authenticated','private.operations_approval_turn_notify()','EXECUTE') OR has_function_privilege('anon','private.operations_approval_turn_notify()','EXECUTE') OR has_function_privilege('service_role','private.operations_approval_turn_notify()','EXECUTE') THEN RAISE EXCEPTION 'Trigger function exposed';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_indexes WHERE indexname='operations_approval_turn_unique' AND indexdef LIKE '%UNIQUE%') THEN RAISE EXCEPTION 'Dedup index missing';END IF;
END$$;
ROLLBACK;
