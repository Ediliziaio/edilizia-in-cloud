-- Increment 21: expiry, permission change, reminders, escalation and outcome. Simulated time
-- (p_now), genuine session claims from the runner, synthetic data, ALWAYS rolled back.
BEGIN;
SET LOCAL statement_timeout='60s';SET LOCAL lock_timeout='3s';
CREATE TEMP TABLE os360_f(k text PRIMARY KEY,v text) ON COMMIT DROP;
GRANT ALL ON os360_f TO authenticated,service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true),set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.headers','{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}',true);
SET LOCAL ROLE service_role;
INSERT INTO public.marketing_contacts(id,company_id,first_name,assigned_to)VALUES('e21a0000-0000-4000-a000-000000000008','d2000000-0000-4000-a000-000000000002','Collaudo solleciti','d2000000-0000-4000-a000-000000000010');
INSERT INTO public.automation_flows(id,company_id,name,created_by,status,version,config_json)VALUES
('e21a0000-0000-4000-a000-000000000006','d2000000-0000-4000-a000-000000000002','Collaudo solleciti — rollback','d2000000-0000-4000-a000-000000000010','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":1440,"approval_reminder_minutes":60,"approval_escalation_minutes":120,"approval_levels":[{"label":"Responsabile","approver_id":"d2000000-0000-4000-a000-000000001910"},{"label":"Direzione","approver_id":"d2000000-0000-4000-a000-000000001911"}]},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}'),
('e21a0000-0000-4000-a000-000000000026','d2000000-0000-4000-a000-000000000002','Collaudo solleciti spenti — rollback','d2000000-0000-4000-a000-000000000010','published',1,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":1440,"notify_approvers":false,"approval_levels":[{"label":"Responsabile","approver_id":"d2000000-0000-4000-a000-000000001910"},{"label":"Direzione","approver_id":"d2000000-0000-4000-a000-000000001911"}]},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}');
INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES
('e21a0000-0000-4000-a000-000000000007','d2000000-0000-4000-a000-000000000002','e21a0000-0000-4000-a000-000000000006','action','{"item_id":"crea_task","titolo":"Solleciti","assegnato_a":"d2000000-0000-4000-a000-000000000010"}'),
('e21a0000-0000-4000-a000-000000000027','d2000000-0000-4000-a000-000000000002','e21a0000-0000-4000-a000-000000000026','action','{"item_id":"crea_task","titolo":"Solleciti spenti","assegnato_a":"d2000000-0000-4000-a000-000000000010"}');
INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES
('e21a0000-0000-4000-a000-000000000011','d2000000-0000-4000-a000-000000000002','e21a0000-0000-4000-a000-000000000006','e21a0000-0000-4000-a000-000000000008','contact',1,'active'),
('e21a0000-0000-4000-a000-000000000031','d2000000-0000-4000-a000-000000000002','e21a0000-0000-4000-a000-000000000026','e21a0000-0000-4000-a000-000000000008','contact',1,'active');
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES
('e21a0000-0000-4000-a000-000000000012','d2000000-0000-4000-a000-000000000002','e21a0000-0000-4000-a000-000000000006','e21a0000-0000-4000-a000-000000000011','e21a0000-0000-4000-a000-000000000007','e21a0000-0000-4000-a000-000000000008','contact','pending','{"payload":{}}'),
('e21a0000-0000-4000-a000-000000000032','d2000000-0000-4000-a000-000000000002','e21a0000-0000-4000-a000-000000000026','e21a0000-0000-4000-a000-000000000031','e21a0000-0000-4000-a000-000000000027','e21a0000-0000-4000-a000-000000000008','contact','pending','{"payload":{}}');
DO $$DECLARE p jsonb;BEGIN
 p:=public.operations_approval_prepare('d2000000-0000-4000-a000-000000000002','e21a0000-0000-4000-a000-000000000012');
 INSERT INTO os360_f VALUES('pid',p->>'proposal_id'),('hash',p->>'hash');
 p:=public.operations_approval_prepare('d2000000-0000-4000-a000-000000000002','e21a0000-0000-4000-a000-000000000032');
 INSERT INTO os360_f VALUES('pid_off',p->>'proposal_id');
END$$;
RESET ROLE;
CREATE TEMP VIEW os360_n AS SELECT n.* FROM public.notifications n WHERE n.entity_id=(SELECT v::uuid FROM os360_f WHERE k='pid') AND n.type LIKE 'operations_approval_%';
CREATE TEMP VIEW os360_t0 AS SELECT min(created_at) t FROM os360_n WHERE type='operations_approval_turn';
CREATE FUNCTION pg_temp.conta(p_type text,p_user text) RETURNS integer LANGUAGE sql AS $$SELECT count(*)::integer FROM os360_n WHERE type=p_type AND user_id=p_user::uuid$$;
CREATE FUNCTION pg_temp.giro(p_min integer) RETURNS jsonb LANGUAGE sql AS $$SELECT private.operations_approval_followup((SELECT t FROM os360_t0)+make_interval(mins=>p_min))$$;
-- X5 (review): the approver moves the date of their own alert forward: the reminder must arrive anyway.
SELECT set_config('request.jwt.claims',current_setting('os360.f.approver2'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001910',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
UPDATE public.notifications SET created_at=now()+interval '2 hours' WHERE type='operations_approval_turn' AND entity_id=(SELECT v::uuid FROM os360_f WHERE k='pid');
RESET ROLE;
CREATE OR REPLACE TEMP VIEW os360_t0 AS SELECT p.created_at t FROM public.ai_action_proposals p WHERE p.id=(SELECT v::uuid FROM os360_f WHERE k='pid');
DO $$BEGIN
 IF pg_temp.conta('operations_approval_turn','d2000000-0000-4000-a000-000000001910')<>1 THEN RAISE EXCEPTION 'A: first turn missing';END IF;
 -- B: 30 minutes, nothing.
 PERFORM pg_temp.giro(30);
 IF (SELECT count(*) FROM os360_n WHERE type IN('operations_approval_reminder','operations_approval_escalation'))<>0 THEN RAISE EXCEPTION 'B: reminder too early';END IF;
 -- C: 61 minutes, one reminder to the first person, even with two passes.
 PERFORM pg_temp.giro(61);PERFORM pg_temp.giro(62);
 IF pg_temp.conta('operations_approval_reminder','d2000000-0000-4000-a000-000000001910')<>1 THEN RAISE EXCEPTION 'C: expected 1 reminder, got %',pg_temp.conta('operations_approval_reminder','d2000000-0000-4000-a000-000000001910');END IF;
 IF (SELECT count(*) FROM os360_n WHERE type='operations_approval_escalation')<>0 THEN RAISE EXCEPTION 'C: escalation too early';END IF;
 -- D: 121 minutes, one alert to the author, none to the others.
 PERFORM pg_temp.giro(121);PERFORM pg_temp.giro(130);
 IF pg_temp.conta('operations_approval_escalation','d2000000-0000-4000-a000-000000000010')<>1 OR (SELECT count(*) FROM os360_n WHERE type='operations_approval_escalation')<>1 THEN RAISE EXCEPTION 'D: escalation must be exactly one to the author';END IF;
 IF (SELECT body FROM os360_n WHERE type='operations_approval_escalation') NOT LIKE '%passaggio 1 (Responsabile)%' THEN RAISE EXCEPTION 'D: escalation text wrong';END IF;
 IF (SELECT action_url FROM os360_n WHERE type='operations_approval_escalation') NOT LIKE '%?tab=impostazioni&passaggio=1' THEN RAISE EXCEPTION 'D: escalation link wrong';END IF;
 -- K: flow with alerts off, nothing at all.
 PERFORM private.operations_approval_followup(clock_timestamp()+interval '5 hours');
 IF EXISTS(SELECT 1 FROM public.notifications WHERE entity_id=(SELECT v::uuid FROM os360_f WHERE k='pid_off') AND type LIKE 'operations_approval_%') THEN RAISE EXCEPTION 'K: switched-off flow notified';END IF;
END$$;
SAVEPOINT prepared;

-- F: first approver votes: their reminders closed; at step 2 the timer restarts.
SELECT set_config('request.jwt.claims',current_setting('os360.f.approver2'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001910',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$BEGIN PERFORM public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_f WHERE k='pid'),(SELECT v FROM os360_f WHERE k='hash'),'approved');END$$;
RESET ROLE;
DO $$DECLARE t2 timestamptz;BEGIN
 IF EXISTS(SELECT 1 FROM os360_n WHERE user_id='d2000000-0000-4000-a000-000000001910' AND type IN('operations_approval_turn','operations_approval_reminder') AND NOT is_read) THEN RAISE EXCEPTION 'F: first approver reminders still open';END IF;
 SELECT created_at INTO t2 FROM os360_n WHERE type='operations_approval_turn' AND user_id='d2000000-0000-4000-a000-000000001911';
 IF t2 IS NULL THEN RAISE EXCEPTION 'F: second turn missing';END IF;
 PERFORM private.operations_approval_followup(t2+interval '61 minutes');
 IF pg_temp.conta('operations_approval_reminder','d2000000-0000-4000-a000-000000001911')<>1 THEN RAISE EXCEPTION 'F: second reminder missing';END IF;
 PERFORM private.operations_approval_followup(t2+interval '121 minutes');
 IF (SELECT count(*) FROM os360_n WHERE type='operations_approval_escalation')<>2 OR NOT EXISTS(SELECT 1 FROM os360_n WHERE type='operations_approval_escalation' AND action_url LIKE '%passaggio=2') THEN RAISE EXCEPTION 'F: one escalation per step expected';END IF;
 IF EXISTS(SELECT 1 FROM os360_n WHERE type='operations_approval_escalation' AND action_url LIKE '%passaggio=1' AND NOT is_read) THEN RAISE EXCEPTION 'F: step 1 escalation still open after the vote';END IF;
END$$;
SAVEPOINT level1;

-- I: final approval: one outcome to the author, «approvata».
SELECT set_config('request.jwt.claims',current_setting('os360.f.approver3'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001911',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$BEGIN PERFORM public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_f WHERE k='pid'),(SELECT v FROM os360_f WHERE k='hash'),'approved');END$$;
RESET ROLE;
DO $$BEGIN
 IF (SELECT count(*) FROM os360_n WHERE type='operations_approval_outcome')<>1 OR (SELECT title FROM os360_n WHERE type='operations_approval_outcome')<>'Richiesta approvata' THEN RAISE EXCEPTION 'I: approved outcome missing';END IF;
 IF EXISTS(SELECT 1 FROM os360_n WHERE type IN('operations_approval_turn','operations_approval_reminder','operations_approval_escalation') AND NOT is_read) THEN RAISE EXCEPTION 'I: reminders or escalations still open after approval';END IF;
 PERFORM private.operations_approval_followup(clock_timestamp()+interval '30 hours');
 IF (SELECT count(*) FROM os360_n WHERE type='operations_approval_outcome')<>1 THEN RAISE EXCEPTION 'I: duplicated outcome';END IF;
END$$;

-- H: rejection at step 2: one outcome «rifiutata».
ROLLBACK TO level1;
SELECT set_config('request.jwt.claims',current_setting('os360.f.approver3'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001911',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$BEGIN PERFORM public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_f WHERE k='pid'),(SELECT v FROM os360_f WHERE k='hash'),'rejected');END$$;
RESET ROLE;
DO $$BEGIN IF (SELECT title FROM os360_n WHERE type='operations_approval_outcome')<>'Richiesta rifiutata' OR (SELECT count(*) FROM os360_n WHERE type='operations_approval_outcome')<>1 THEN RAISE EXCEPTION 'H: rejected outcome wrong';END IF;END$$;

-- G: expired without a vote: reminders closed, one «scaduta» to the author, even with two passes.
ROLLBACK TO prepared;
DO $$BEGIN
 PERFORM private.operations_approval_followup((SELECT expires_at FROM private.operations_approval_receipts WHERE proposal_id=(SELECT v::uuid FROM os360_f WHERE k='pid'))+interval '1 minute');
 PERFORM private.operations_approval_followup((SELECT expires_at FROM private.operations_approval_receipts WHERE proposal_id=(SELECT v::uuid FROM os360_f WHERE k='pid'))+interval '6 minutes');
 IF EXISTS(SELECT 1 FROM os360_n WHERE type IN('operations_approval_turn','operations_approval_reminder') AND NOT is_read) THEN RAISE EXCEPTION 'G: reminders still open after expiry';END IF;
 IF (SELECT count(*) FROM os360_n WHERE type='operations_approval_outcome')<>1 OR (SELECT title FROM os360_n WHERE type='operations_approval_outcome')<>'Richiesta scaduta senza decisione' THEN RAISE EXCEPTION 'G: expired outcome wrong';END IF;
 IF EXISTS(SELECT 1 FROM os360_n WHERE type='operations_approval_escalation' AND NOT is_read) THEN RAISE EXCEPTION 'G: escalation still open after expiry';END IF;
 -- Handled once: it no longer takes the place of the live ones.
 IF EXISTS(SELECT 1 FROM private.operations_approval_receipts x WHERE x.proposal_id=(SELECT v::uuid FROM os360_f WHERE k='pid'))
    AND (private.operations_approval_followup((SELECT expires_at FROM private.operations_approval_receipts WHERE proposal_id=(SELECT v::uuid FROM os360_f WHERE k='pid'))+interval '20 minutes')->>'expired')::integer<>0 THEN
  RAISE EXCEPTION 'G: expired request processed again';
 END IF;
END$$;

-- G2 (review): expiry seen by the worker (prepare → invalid): the author reads «scaduta», not «non più valida».
ROLLBACK TO prepared;
UPDATE private.operations_approval_receipts SET expires_at=clock_timestamp()-interval '1 minute' WHERE proposal_id=(SELECT v::uuid FROM os360_f WHERE k='pid');
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true),set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true);SET LOCAL ROLE service_role;
DO $$BEGIN PERFORM public.operations_approval_prepare('d2000000-0000-4000-a000-000000000002','e21a0000-0000-4000-a000-000000000012');END$$;
RESET ROLE;
DO $$BEGIN
 IF (SELECT state FROM private.operations_approval_receipts WHERE proposal_id=(SELECT v::uuid FROM os360_f WHERE k='pid'))<>'invalid' THEN RAISE EXCEPTION 'G2: prepare should invalidate';END IF;
 IF (SELECT title FROM os360_n WHERE type='operations_approval_outcome')<>'Richiesta scaduta senza decisione' THEN RAISE EXCEPTION 'G2: wrong reason: %',(SELECT title FROM os360_n WHERE type='operations_approval_outcome');END IF;
END$$;

-- X2 (review): proposal closed through the generic path: reminder and escalation closed too.
ROLLBACK TO prepared;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true),set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true);SET LOCAL ROLE service_role;
SELECT public.expire_old_action_proposals() WHERE false;
UPDATE public.ai_action_proposals SET status='expired' WHERE id=(SELECT v::uuid FROM os360_f WHERE k='pid');
RESET ROLE;
DO $$BEGIN IF EXISTS(SELECT 1 FROM os360_n WHERE type IN('operations_approval_turn','operations_approval_reminder','operations_approval_escalation') AND NOT is_read) THEN RAISE EXCEPTION 'X2: alerts open after generic expiry';END IF;END$$;

-- J: the second person loses the role before their turn. The permissions fingerprint is part of
-- what was approved, so the vote invalidates the request: nobody is called on a void request,
-- the author learns «non più valida», and giving the role back does not reopen anything.
ROLLBACK TO prepared;
CREATE TEMP TABLE os360_ruolo ON COMMIT DROP AS SELECT * FROM public.user_roles WHERE user_id='d2000000-0000-4000-a000-000000001911' AND role::text='company_admin';
DELETE FROM public.user_roles WHERE user_id='d2000000-0000-4000-a000-000000001911' AND role::text='company_admin';
SELECT set_config('request.jwt.claims',current_setting('os360.f.approver2'),true),set_config('request.jwt.claim.sub','d2000000-0000-4000-a000-000000001910',true),set_config('request.jwt.claim.role','authenticated',true);SET LOCAL ROLE authenticated;
DO $$BEGIN PERFORM public.operations_approval_decide('d2000000-0000-4000-a000-000000000002',(SELECT v::uuid FROM os360_f WHERE k='pid'),(SELECT v FROM os360_f WHERE k='hash'),'approved');END$$;
RESET ROLE;
INSERT INTO public.user_roles SELECT * FROM os360_ruolo;
DO $$BEGIN
 PERFORM private.operations_approval_followup(clock_timestamp());
 IF (SELECT state FROM private.operations_approval_receipts WHERE proposal_id=(SELECT v::uuid FROM os360_f WHERE k='pid'))<>'invalid' THEN RAISE EXCEPTION 'J: request should be invalid';END IF;
 IF pg_temp.conta('operations_approval_turn','d2000000-0000-4000-a000-000000001911')<>0 THEN RAISE EXCEPTION 'J: approver called on a void request';END IF;
 IF (SELECT count(*) FROM os360_n WHERE type='operations_approval_outcome')<>1 OR (SELECT title FROM os360_n WHERE type='operations_approval_outcome')<>'Richiesta non più valida' THEN RAISE EXCEPTION 'J: invalid outcome missing';END IF;
 IF EXISTS(SELECT 1 FROM os360_n WHERE type IN('operations_approval_turn','operations_approval_reminder') AND NOT is_read) THEN RAISE EXCEPTION 'J: reminders open on a void request';END IF;
END$$;

-- Z: closed functions.
DO $$DECLARE f text;BEGIN
 FOREACH f IN ARRAY ARRAY['private.operations_approval_followup(timestamptz)','private.operations_approval_turn_sync(private.operations_approval_receipts,timestamptz)','private.operations_approval_outcome_notify(private.operations_approval_receipts,text)'] LOOP
  IF has_function_privilege('authenticated',f,'EXECUTE') OR has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('service_role',f,'EXECUTE') THEN RAISE EXCEPTION 'Z: % exposed',f;END IF;
 END LOOP;
END$$;
ROLLBACK;
