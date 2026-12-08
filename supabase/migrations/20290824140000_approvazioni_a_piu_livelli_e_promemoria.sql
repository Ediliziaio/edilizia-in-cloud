-- OS360 tappa 5 (docs/operations-os360/PIANO_SQL_IN_PRODUZIONE.md): approvazioni a più livelli,
-- avviso a chi tocca, promemoria/escalation (cron ogni 5 minuti) e data di attivazione dei flussi da catalogo.
-- Da sql-candidates, in quest'ordine: operations-approvals-multilevel, -next-notify, -followup, operations-catalog-activation.

-- ===== operations-approvals-multilevel.sql
-- audit, queue and worker. No new effect executor, public payload or table grant.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
ALTER TABLE private.operations_approval_receipts ADD COLUMN IF NOT EXISTS approval_steps jsonb NOT NULL DEFAULT '[]'::jsonb;
DO $constraint$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='private.operations_approval_receipts'::regclass AND conname='operations_approval_steps_shape') THEN
  ALTER TABLE private.operations_approval_receipts ADD CONSTRAINT operations_approval_steps_shape CHECK(jsonb_typeof(approval_steps)='array' AND jsonb_array_length(approval_steps)<=3);
 END IF;
END $constraint$;
-- Capture the reviewed increment18 implementations privately exactly once. They
-- remain callable only by the owner of the definer wrappers, never by API roles.
DO $capture$
DECLARE spec text[];definition text;signature text;
BEGIN
 FOREACH spec SLICE 1 IN ARRAY ARRAY[
  ['private.operations_approver_allowed(uuid,uuid,jsonb)','private.operations_approver_allowed_single'],
  ['public.operations_approval_prepare(uuid,uuid)','private.operations_approval_prepare_single'],
  ['public.operations_approval_decide(uuid,uuid,text,text)','private.operations_approval_decide_single'],
  ['public.operations_approval_claim(uuid,uuid,uuid)','private.operations_approval_claim_single'],
  ['public.operations_approval_verify(uuid,uuid,uuid,jsonb)','private.operations_approval_verify_single'],
  ['public.operations_approvals_list(uuid,uuid)','private.operations_approvals_list_single'],
  ['public.operations_approval_capabilities(uuid)','private.operations_approval_capabilities_single']
 ] LOOP
  signature:=replace(spec[1],split_part(spec[1],'(',1),spec[2]);
  IF to_regprocedure(signature) IS NULL THEN
   IF to_regprocedure(spec[1]) IS NULL THEN RAISE EXCEPTION 'Missing increment18 approval dependency: %',spec[1];END IF;
   definition:=pg_get_functiondef(spec[1]::regprocedure);
   EXECUTE replace(definition,split_part(spec[1],'(',1)||'(',spec[2]||'(');
  END IF;
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',signature);
 END LOOP;
END $capture$;

CREATE OR REPLACE FUNCTION private.operations_approval_levels(p_policy jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE levels jsonb:=p_policy->'approval_levels';item jsonb;seen text[]:='{}';id text;
BEGIN
 IF NOT coalesce(p_policy?'approval_levels',false) THEN RETURN NULL;END IF;
 IF p_policy->>'mode' IS DISTINCT FROM 'approval' OR jsonb_typeof(levels) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid approval levels';END IF;
 IF jsonb_array_length(levels) NOT BETWEEN 2 AND 3 THEN RAISE EXCEPTION 'Two or three approval levels required';END IF;
 IF p_policy?'approver_ids' THEN
  IF jsonb_typeof(p_policy->'approver_ids') IS DISTINCT FROM 'array' OR p_policy->'approver_ids'<>'[]'::jsonb THEN RAISE EXCEPTION 'Choose levels or a single approver list';END IF;
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(levels) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR jsonb_typeof(item->'label') IS DISTINCT FROM 'string' OR char_length(item->>'label') NOT BETWEEN 1 AND 60 OR btrim(item->>'label')='' OR (item-ARRAY['label','approver_id'])<>'{}'::jsonb
   OR jsonb_typeof(item->'approver_id') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Invalid approval level';END IF;
  id:=lower(item->>'approver_id');
  IF id!~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' OR id=ANY(seen) THEN RAISE EXCEPTION 'Distinct valid approvers required';END IF;
  seen:=array_append(seen,id);
 END LOOP;
 RETURN levels;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_levels(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.operations_approver_allowed(p_actor uuid,p_company uuid,p_snapshot jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE levels jsonb;
BEGIN
 levels:=private.operations_approval_levels(p_snapshot->'policy');
 IF levels IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(levels) x WHERE lower(x->>'approver_id')=p_actor::text) THEN RETURN false;END IF;
 RETURN private.operations_approver_allowed_single(p_actor,p_company,p_snapshot);
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION private.operations_approver_allowed(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.operations_approval_steps_valid(p_receipt private.operations_approval_receipts,p_require_complete boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE levels jsonb;vote jsonb;idx integer:=0;actor uuid;sid uuid;seen uuid[]:='{}';
BEGIN
 levels:=private.operations_approval_levels(p_receipt.snapshot->'policy');
 IF levels IS NULL THEN RETURN true;END IF;
 IF jsonb_typeof(p_receipt.approval_steps) IS DISTINCT FROM 'array' OR jsonb_array_length(p_receipt.approval_steps)>jsonb_array_length(levels)
 OR (p_require_complete AND jsonb_array_length(p_receipt.approval_steps)<>jsonb_array_length(levels)) THEN RETURN false;END IF;
 FOR vote IN SELECT value FROM jsonb_array_elements(p_receipt.approval_steps) LOOP
  idx:=idx+1;actor:=private.commercial_uuid(vote->>'approver_id');sid:=private.commercial_uuid(vote->>'session_id');
  IF vote->>'level' IS DISTINCT FROM idx::text OR vote->>'decision' IS DISTINCT FROM 'approved' OR vote->>'hash' IS DISTINCT FROM p_receipt.snapshot_hash
   OR actor IS NULL OR actor=ANY(seen) OR lower(levels->(idx-1)->>'approver_id') IS DISTINCT FROM actor::text
   OR NOT private.operations_approver_allowed_single(actor,p_receipt.company_id,p_receipt.snapshot)
   OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=sid AND s.user_id=actor AND(s.not_after IS NULL OR s.not_after>clock_timestamp())) THEN RETURN false;END IF;
  seen:=array_append(seen,actor);
 END LOOP;
 RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_steps_valid(private.operations_approval_receipts,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.operations_approval_prepare(p_company uuid,p_queue uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;r private.operations_approval_receipts;captured jsonb;levels jsonb;
BEGIN
 -- This service RPC may be a fresh HTTP transaction with JSON-only JWT claims.
 IF auth.role()='service_role' AND nullif(current_setting('request.jwt.claim.role',true),'') IS NULL THEN PERFORM set_config('request.jwt.claim.role','service_role',true);END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company::text||':'||p_queue::text,36004));
 BEGIN captured:=private.operations_approval_snapshot(p_company,p_queue);
 EXCEPTION WHEN OTHERS THEN
  SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND queue_id=p_queue FOR UPDATE;
  IF FOUND AND coalesce(r.snapshot->'policy'?'approval_levels',false) THEN
   UPDATE private.operations_approval_receipts SET state='invalid' WHERE company_id=p_company AND queue_id=p_queue AND state IN('pending','approved');
   UPDATE public.ai_action_proposals SET status='expired' WHERE id=r.proposal_id AND company_id=p_company AND status IN('pending','confirmed');
   levels:=private.operations_approval_levels(r.snapshot->'policy');
   RETURN jsonb_build_object('state','invalid','proposal_id',r.proposal_id,'multilevel_schema_version',1,'approval_levels_total',jsonb_array_length(levels));
  END IF;
  RAISE;
 END;
 levels:=private.operations_approval_levels(captured->'policy');
 result:=private.operations_approval_prepare_single(p_company,p_queue);
 IF levels IS NULL THEN RETURN result;END IF;
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND queue_id=p_queue FOR UPDATE;
 IF r.state IN('pending','approved') AND NOT private.operations_approval_steps_valid(r,r.state='approved') THEN
  UPDATE private.operations_approval_receipts SET state='invalid' WHERE company_id=p_company AND queue_id=p_queue;
  UPDATE public.ai_action_proposals SET status='expired' WHERE id=r.proposal_id AND company_id=p_company AND status IN('pending','confirmed');
  RETURN jsonb_build_object('state','invalid','proposal_id',r.proposal_id,'multilevel_schema_version',1,'approval_levels_total',jsonb_array_length(levels));
 END IF;
 RETURN result||jsonb_build_object('multilevel_schema_version',1,'approval_levels_total',jsonb_array_length(levels));
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_prepare(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_prepare(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.operations_approval_decide(p_company uuid,p_proposal uuid,p_hash text,p_decision text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r private.operations_approval_receipts;levels jsonb;idx integer;fresh jsonb;digest text;vote jsonb;result jsonb;sid uuid;
BEGIN
 sid:=private.operations_approval_session();IF sid IS NULL THEN RAISE EXCEPTION 'Active session required' USING ERRCODE='42501';END IF;
 IF p_decision NOT IN('approved','rejected') OR p_decision IS NULL THEN RAISE EXCEPTION 'Invalid approval decision';END IF;
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND proposal_id=p_proposal FOR UPDATE;
 IF NOT FOUND OR NOT private.operations_approver_allowed(auth.uid(),p_company,r.snapshot) THEN RAISE EXCEPTION 'Approval access denied' USING ERRCODE='42501';END IF;
 levels:=private.operations_approval_levels(r.snapshot->'policy');
 IF levels IS NULL THEN RETURN private.operations_approval_decide_single(p_company,p_proposal,p_hash,p_decision);END IF;
 IF r.state<>'pending' THEN RETURN jsonb_build_object('changed',false,'state',r.state);END IF;
 idx:=jsonb_array_length(r.approval_steps)+1;
 IF idx>jsonb_array_length(levels) OR lower(levels->(idx-1)->>'approver_id') IS DISTINCT FROM auth.uid()::text THEN RAISE EXCEPTION 'Wait for your approval level' USING ERRCODE='42501';END IF;
 BEGIN fresh:=private.operations_approval_snapshot(p_company,r.queue_id);EXCEPTION WHEN OTHERS THEN fresh:=NULL;END;
 digest:=CASE WHEN fresh IS NULL THEN NULL ELSE encode(sha256(convert_to(fresh::text,'UTF8')),'hex') END;
 IF fresh IS NULL OR r.snapshot_hash IS DISTINCT FROM p_hash OR r.snapshot_hash<>digest OR r.expires_at<=clock_timestamp() OR NOT private.operations_approval_steps_valid(r,false)
 OR NOT EXISTS(SELECT 1 FROM public.ai_action_proposals p WHERE p.id=p_proposal AND p.company_id=p_company AND p.status='pending' AND p.payload=r.snapshot AND p.user_edited_payload IS NULL) THEN
  UPDATE private.operations_approval_receipts SET state='invalid' WHERE company_id=p_company AND proposal_id=p_proposal;
  UPDATE public.ai_action_proposals SET status='expired' WHERE id=p_proposal AND company_id=p_company AND status='pending';
  RETURN jsonb_build_object('changed',false,'state','invalid');
 END IF;
 vote:=jsonb_build_object('level',idx,'approver_id',auth.uid(),'session_id',sid,'decided_at',clock_timestamp(),'hash',r.snapshot_hash,'decision',p_decision);
 UPDATE private.operations_approval_receipts SET approval_steps=approval_steps||jsonb_build_array(vote) WHERE company_id=p_company AND proposal_id=p_proposal AND state='pending';
 IF p_decision='rejected' OR idx=jsonb_array_length(levels) THEN
  result:=private.operations_approval_decide_single(p_company,p_proposal,p_hash,p_decision);
  RETURN result||jsonb_build_object('level',idx,'total',jsonb_array_length(levels));
 END IF;
 INSERT INTO public.action_proposals_audit_log(proposal_id,company_id,event_type,event_data,user_id)
 VALUES(p_proposal,p_company,'approved',jsonb_build_object('source','operations_os','hash',r.snapshot_hash,'level',idx,'total',jsonb_array_length(levels),'waiting_for_next',true),auth.uid());
 RETURN jsonb_build_object('changed',true,'state','pending','level',idx,'total',jsonb_array_length(levels));
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_decide(uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approval_decide(uuid,uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.operations_approval_claim(p_company uuid,p_queue uuid,p_token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prepared jsonb;r private.operations_approval_receipts;levels jsonb;
BEGIN
 prepared:=public.operations_approval_prepare(p_company,p_queue);
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND queue_id=p_queue FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('claimed',false,'state','invalid');END IF;
 levels:=private.operations_approval_levels(r.snapshot->'policy');
 IF levels IS NOT NULL THEN
  IF r.state<>'approved' OR NOT private.operations_approval_steps_valid(r,true) THEN RETURN jsonb_build_object('claimed',false,'state',prepared->>'state','multilevel_schema_version',1,'approval_levels_total',jsonb_array_length(levels));END IF;
  RETURN private.operations_approval_claim_single(p_company,p_queue,p_token)||jsonb_build_object('multilevel_schema_version',1,'approval_levels_total',jsonb_array_length(levels));
 END IF;
 RETURN private.operations_approval_claim_single(p_company,p_queue,p_token);
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_claim(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_claim(uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.operations_approval_verify(p_company uuid,p_queue uuid,p_token uuid,p_send jsonb DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r private.operations_approval_receipts;levels jsonb;config jsonb;
BEGIN
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND queue_id=p_queue;
 IF FOUND THEN
  levels:=private.operations_approval_levels(r.snapshot->'policy');
  IF levels IS NOT NULL AND NOT private.operations_approval_steps_valid(r,true) THEN RETURN false;END IF;
 ELSE
  SELECT f.config_json->'operations_policy' INTO config FROM public.automation_flows f JOIN public.automation_queue q ON q.flow_id=f.id AND q.company_id=f.company_id WHERE q.id=p_queue AND q.company_id=p_company;
  PERFORM private.operations_approval_levels(config);
 END IF;
 RETURN private.operations_approval_verify_single(p_company,p_queue,p_token,p_send);
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_verify(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_verify(uuid,uuid,uuid,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.operations_approvals_list(p_company uuid,p_flow uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb:='[]';item jsonb;r private.operations_approval_receipts;levels jsonb;steps jsonb;stage jsonb;idx integer;completed integer;name text;valid boolean;state text;
BEGIN
 -- Reuse the canonical, current-source native list and its exact visibility scope.
 FOR item IN SELECT value FROM jsonb_array_elements(private.operations_approvals_list_single(p_company,p_flow)) LOOP
  SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND proposal_id=(item->>'proposal_id')::uuid;
  levels:=private.operations_approval_levels(r.snapshot->'policy');
  IF levels IS NOT NULL THEN
   steps:='[]';completed:=0;idx:=0;
   valid:=private.operations_approval_steps_valid(r,r.state IN('approved','claimed','applied'));
   IF r.state IN('pending','approved') AND NOT valid THEN item:=item||jsonb_build_object('state','invalid');END IF;
   FOR stage IN SELECT value FROM jsonb_array_elements(levels) LOOP
    idx:=idx+1;name:=NULL;
    IF private.operations_approver_allowed_single((stage->>'approver_id')::uuid,p_company,r.snapshot) THEN
     SELECT nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'') INTO name FROM public.profiles p WHERE p.id=(stage->>'approver_id')::uuid;
    END IF;
    state:=coalesce(r.approval_steps->(idx-1)->>'decision','pending');
    IF state='approved' THEN completed:=completed+1;END IF;
    steps:=steps||jsonb_build_array(jsonb_build_object('label',stage->>'label','approver_id',lower(stage->>'approver_id'),'approver_name',name,'state',state));
   END LOOP;
   item:=item||jsonb_build_object('approval_progress',jsonb_build_object('total',jsonb_array_length(levels),'current',least(completed+1,jsonb_array_length(levels)+1),'completed',completed,
    'can_decide',item->>'state'='pending' AND valid AND r.expires_at>clock_timestamp() AND jsonb_array_length(r.approval_steps)<jsonb_array_length(levels) AND lower(levels->jsonb_array_length(r.approval_steps)->>'approver_id')=auth.uid()::text,'steps',steps));
  END IF;
  result:=result||jsonb_build_array(item);
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.operations_approvals_list(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approvals_list(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.operations_approval_capabilities(p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 RETURN private.operations_approval_capabilities_single(p_company)||jsonb_build_object('multilevel_schema_version',1);
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_capabilities(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approval_capabilities(uuid) TO authenticated;

-- ===== operations-approvals-next-notify.sql
-- Bell notification to the person whose approval turn it is, reusing
-- public.notifications. No new table, no grant, no change to the reviewed
-- prepare/decide/claim functions: an AFTER trigger on the private receipt reads
-- the state they already write. A notification failure never blocks a vote.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

-- One turn notification per company, person and proposal. An approver appears
-- at most once in the levels, so this is also "one per level".
CREATE UNIQUE INDEX IF NOT EXISTS operations_approval_turn_unique
 ON public.notifications(company_id,user_id,entity_id)
 WHERE type='operations_approval_turn';

CREATE OR REPLACE FUNCTION private.operations_approval_turn_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE levels jsonb;total integer;idx integer;next_id uuid;flow uuid;flow_name text;label text;
BEGIN
 BEGIN
  levels:=private.operations_approval_levels(NEW.snapshot->'policy');
 EXCEPTION WHEN OTHERS THEN RETURN NULL;
 END;
 IF levels IS NULL THEN RETURN NULL;END IF;
 total:=jsonb_array_length(levels);
 idx:=jsonb_array_length(NEW.approval_steps)+1;
 IF NEW.state='pending' AND idx<=total THEN next_id:=lower(levels->(idx-1)->>'approver_id')::uuid;END IF;

 BEGIN
  -- Whoever is no longer the current turn (voted, rejected, expired, invalid,
  -- approved) sees the old reminder as read. Nothing is deleted.
  UPDATE public.notifications SET is_read=true
   WHERE type='operations_approval_turn' AND company_id=NEW.company_id AND entity_id=NEW.proposal_id
     AND NOT is_read AND user_id IS DISTINCT FROM next_id;

  IF next_id IS NULL OR NEW.snapshot->'policy'->'notify_approvers'='false'::jsonb
   OR NEW.expires_at<=clock_timestamp()
   OR NOT private.operations_approval_steps_valid(NEW,false)
   OR NOT private.operations_approver_allowed_single(next_id,NEW.company_id,NEW.snapshot)
   OR NOT EXISTS(SELECT 1 FROM public.ai_action_proposals p WHERE p.id=NEW.proposal_id AND p.company_id=NEW.company_id AND p.status='pending') THEN
   RETURN NULL;
  END IF;

  SELECT f.id,nullif(btrim(f.name),'') INTO flow,flow_name
   FROM public.automation_queue q JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id
   WHERE q.id=NEW.queue_id AND q.company_id=NEW.company_id;
  IF flow IS NULL THEN RETURN NULL;END IF;
  label:=btrim(levels->(idx-1)->>'label');

  INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
  VALUES(NEW.company_id,next_id,'operations_approval_turn','Tocca a te approvare',
   left(format('%s · passaggio %s di %s: %s',coalesce(flow_name,'Automazione'),idx,total,label),300),
   'ai_action_proposal',NEW.proposal_id,'/azienda/marketing/automazioni/'||flow||'?tab=impostazioni')
  ON CONFLICT (company_id,user_id,entity_id) WHERE type='operations_approval_turn' DO NOTHING;
 EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'operations_approval_turn_notify: %',SQLERRM;
 END;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_notify() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS operations_approval_turn_notify ON private.operations_approval_receipts;
CREATE TRIGGER operations_approval_turn_notify
 AFTER INSERT OR UPDATE OF approval_steps,state ON private.operations_approval_receipts
 FOR EACH ROW EXECUTE FUNCTION private.operations_approval_turn_notify();

-- A proposal can leave 'pending' without touching the receipt (e.g. the generic
-- expire_old_action_proposals job): close its open turn reminders as well.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_close() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
BEGIN
 BEGIN
  UPDATE public.notifications SET is_read=true
   WHERE type='operations_approval_turn' AND company_id=NEW.company_id AND entity_id=NEW.id AND NOT is_read;
 EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'operations_approval_turn_close: %',SQLERRM;
 END;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_close() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS operations_approval_turn_close ON public.ai_action_proposals;
CREATE TRIGGER operations_approval_turn_close
 AFTER UPDATE OF status ON public.ai_action_proposals
 FOR EACH ROW WHEN (OLD.status='pending' AND NEW.status IS DISTINCT FROM 'pending')
 EXECUTE FUNCTION private.operations_approval_turn_close();

-- ===== operations-approvals-followup.sql
-- Follow-up of the 2–3 step approvals, always on the existing bell:
--  * an expired request closes the open reminders even without a vote (sweep);
--  * whoever regains the permission while it's their turn receives the reminder (sweep);
--  * reminder to the same person after N minutes, and alert to the flow author after M minutes,
--    both optional (policy approval_reminder_minutes / approval_escalation_minutes);
--  * the author learns the outcome: approved, rejected, no longer valid, expired.
-- No decision changes hands: reminder and escalation only inform. One alert per person, request
-- and step (unique index). The sweep takes "now" as a parameter so time can be simulated.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE UNIQUE INDEX IF NOT EXISTS operations_approval_followup_unique
 ON public.notifications(company_id,user_id,entity_id,action_url)
 WHERE type IN ('operations_approval_reminder','operations_approval_escalation','operations_approval_outcome');

-- Minutes read from the frozen policy; NULL if absent or invalid.
CREATE OR REPLACE FUNCTION private.operations_approval_minutes(p_policy jsonb,p_key text) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN jsonb_typeof(p_policy->p_key)='number' AND (p_policy->>p_key)::numeric=trunc((p_policy->>p_key)::numeric)
  AND (p_policy->>p_key)::numeric BETWEEN 15 AND 1440 THEN (p_policy->>p_key)::numeric::integer END
$$;
-- Start of the current turn, from the receipt (not from the notification, which its recipient can edit):
-- step 1 = creation of the request; step N = time of the previous vote.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_started(p_receipt private.operations_approval_receipts) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN jsonb_array_length(p_receipt.approval_steps)=0
  THEN (SELECT p.created_at FROM public.ai_action_proposals p WHERE p.id=p_receipt.proposal_id AND p.company_id=p_receipt.company_id)
  ELSE (p_receipt.approval_steps->(jsonb_array_length(p_receipt.approval_steps)-1)->>'decided_at')::timestamptz END
$$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_started(private.operations_approval_receipts) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.operations_approval_minutes(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;

-- Same rules as the increment 20 trigger, now reusable by the sweep.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_sync(p_receipt private.operations_approval_receipts,p_now timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE levels jsonb;total integer;idx integer;next_id uuid;flow uuid;flow_name text;label text;r private.operations_approval_receipts:=p_receipt;aperta boolean;
BEGIN
 BEGIN levels:=private.operations_approval_levels(r.snapshot->'policy');EXCEPTION WHEN OTHERS THEN RETURN NULL;END;
 IF levels IS NULL THEN RETURN NULL;END IF;
 total:=jsonb_array_length(levels);idx:=jsonb_array_length(r.approval_steps)+1;
 aperta:=EXISTS(SELECT 1 FROM public.ai_action_proposals p WHERE p.id=r.proposal_id AND p.company_id=r.company_id AND p.status='pending');
 IF r.state='pending' AND aperta AND idx<=total AND r.expires_at>p_now THEN next_id:=lower(levels->(idx-1)->>'approver_id')::uuid;END IF;
 -- Turn reminders and reminders of anyone who is no longer up: read.
 UPDATE public.notifications SET is_read=true
  WHERE type IN ('operations_approval_turn','operations_approval_reminder') AND company_id=r.company_id AND entity_id=r.proposal_id
    AND NOT is_read AND user_id IS DISTINCT FROM next_id;
 -- «Approvazione ferma» for a step that is no longer waiting (decided, moved on, closed): read.
 UPDATE public.notifications SET is_read=true
  WHERE type='operations_approval_escalation' AND company_id=r.company_id AND entity_id=r.proposal_id AND NOT is_read
    AND (next_id IS NULL OR action_url NOT LIKE '%&passaggio='||idx);
 IF next_id IS NULL OR r.snapshot->'policy'->'notify_approvers'='false'::jsonb
  OR NOT private.operations_approval_steps_valid(r,false)
  OR NOT private.operations_approver_allowed_single(next_id,r.company_id,r.snapshot) THEN
  RETURN NULL;
 END IF;
 SELECT f.id,nullif(btrim(f.name),'') INTO flow,flow_name FROM public.automation_queue q JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id
  WHERE q.id=r.queue_id AND q.company_id=r.company_id;
 IF flow IS NULL THEN RETURN NULL;END IF;
 label:=btrim(levels->(idx-1)->>'label');
 INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
 VALUES(r.company_id,next_id,'operations_approval_turn','Tocca a te approvare',
  left(format('%s · passaggio %s di %s: %s',coalesce(flow_name,'Automazione'),idx,total,label),300),
  'ai_action_proposal',r.proposal_id,'/azienda/marketing/automazioni/'||flow||'?tab=impostazioni')
 ON CONFLICT (company_id,user_id,entity_id) WHERE type='operations_approval_turn' DO NOTHING;
 RETURN next_id;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_sync(private.operations_approval_receipts,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- One single outcome to the flow author, once per request.
CREATE OR REPLACE FUNCTION private.operations_approval_outcome_notify(p_receipt private.operations_approval_receipts,p_outcome text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE flow uuid;flow_name text;author uuid;title text;
BEGIN
 IF p_receipt.snapshot->'policy'->'notify_approvers'='false'::jsonb THEN RETURN;END IF;
 SELECT f.id,nullif(btrim(f.name),''),f.created_by INTO flow,flow_name,author FROM public.automation_queue q JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id
  WHERE q.id=p_receipt.queue_id AND q.company_id=p_receipt.company_id;
 IF flow IS NULL OR author IS NULL OR NOT private.commercial_member(author,p_receipt.company_id) THEN RETURN;END IF;
 title:=CASE p_outcome WHEN 'approved' THEN 'Richiesta approvata' WHEN 'rejected' THEN 'Richiesta rifiutata' WHEN 'expired' THEN 'Richiesta scaduta senza decisione' ELSE 'Richiesta non più valida' END;
 INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
 VALUES(p_receipt.company_id,author,'operations_approval_outcome',title,left(coalesce(flow_name,'Automazione'),300),
  'ai_action_proposal',p_receipt.proposal_id,'/azienda/marketing/automazioni/'||flow||'?tab=impostazioni&esito=1')
 ON CONFLICT (company_id,user_id,entity_id,action_url) WHERE type IN ('operations_approval_reminder','operations_approval_escalation','operations_approval_outcome') DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_outcome_notify(private.operations_approval_receipts,text) FROM PUBLIC,anon,authenticated,service_role;

-- The increment 20 trigger now uses the shared function and also notifies the outcome.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
BEGIN
 BEGIN
  PERFORM private.operations_approval_turn_sync(NEW,clock_timestamp());
  IF TG_OP='UPDATE' AND OLD.state='pending' AND NEW.state IN('approved','rejected','invalid')
   AND private.operations_approval_levels(NEW.snapshot->'policy') IS NOT NULL THEN
   PERFORM private.operations_approval_outcome_notify(NEW,CASE WHEN NEW.state='invalid' AND NEW.expires_at<=clock_timestamp() THEN 'expired' ELSE NEW.state END);
  END IF;
 EXCEPTION WHEN OTHERS THEN RAISE WARNING 'operations_approval_turn_notify: %',SQLERRM;
 END;
 RETURN NULL;
END $$;

-- The sweep: called by the cron every 5 minutes; p_now only for tests.
-- Each request is re-read and locked (SKIP LOCKED: if someone is voting, it is handled next time).
-- Expired requests are handled once (open alerts or outcome still to send): they never take
-- the place of the live ones.
CREATE OR REPLACE FUNCTION private.operations_approval_followup(p_now timestamptz DEFAULT clock_timestamp()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE k record;r private.operations_approval_receipts;levels jsonb;idx integer;next_id uuid;turn_at timestamptz;remind integer;escalate integer;ttl integer;
 flow uuid;flow_name text;author uuid;url text;label text;n_exp integer:=0;n_rem integer:=0;n_esc integer:=0;n_turn integer:=0;n_skip integer:=0;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended('operations_approval_followup',0)) THEN RETURN jsonb_build_object('skipped',true);END IF;
 FOR k IN
  (SELECT company_id,proposal_id FROM private.operations_approval_receipts x
    WHERE x.state='pending' AND x.snapshot->'policy'?'approval_levels' AND x.expires_at<=p_now
      AND (EXISTS(SELECT 1 FROM public.notifications n WHERE n.company_id=x.company_id AND n.entity_id=x.proposal_id AND NOT n.is_read
                   AND n.type IN('operations_approval_turn','operations_approval_reminder','operations_approval_escalation'))
           OR (x.snapshot->'policy'->'notify_approvers' IS DISTINCT FROM 'false'::jsonb
               AND NOT EXISTS(SELECT 1 FROM public.notifications n WHERE n.company_id=x.company_id AND n.entity_id=x.proposal_id AND n.type='operations_approval_outcome')))
    ORDER BY x.expires_at LIMIT 100)
  UNION ALL
  (SELECT company_id,proposal_id FROM private.operations_approval_receipts x
    WHERE x.state='pending' AND x.snapshot->'policy'?'approval_levels' AND x.expires_at>p_now
    ORDER BY x.expires_at LIMIT 200)
 LOOP
  BEGIN
   SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=k.company_id AND proposal_id=k.proposal_id AND state='pending' FOR UPDATE SKIP LOCKED;
   IF NOT FOUND THEN n_skip:=n_skip+1;CONTINUE;END IF;
   levels:=private.operations_approval_levels(r.snapshot->'policy');
   IF levels IS NULL THEN CONTINUE;END IF;
   IF r.expires_at<=p_now THEN
    UPDATE public.notifications SET is_read=true WHERE type IN('operations_approval_turn','operations_approval_reminder','operations_approval_escalation')
     AND company_id=r.company_id AND entity_id=r.proposal_id AND NOT is_read;
    PERFORM private.operations_approval_outcome_notify(r,'expired');
    n_exp:=n_exp+1;CONTINUE;
   END IF;
   next_id:=private.operations_approval_turn_sync(r,p_now);
   IF next_id IS NULL THEN CONTINUE;END IF;
   n_turn:=n_turn+1;
   remind:=private.operations_approval_minutes(r.snapshot->'policy','approval_reminder_minutes');
   escalate:=private.operations_approval_minutes(r.snapshot->'policy','approval_escalation_minutes');
   ttl:=coalesce(private.operations_approval_minutes(r.snapshot->'policy','approval_ttl_minutes'),60);
   IF remind>=ttl THEN remind:=NULL;END IF;
   IF escalate>=ttl THEN escalate:=NULL;END IF;
   turn_at:=private.operations_approval_turn_started(r);
   IF turn_at IS NULL OR (remind IS NULL AND escalate IS NULL) THEN CONTINUE;END IF;
   idx:=jsonb_array_length(r.approval_steps)+1;label:=btrim(levels->(idx-1)->>'label');
   SELECT f.id,nullif(btrim(f.name),''),f.created_by INTO flow,flow_name,author FROM public.automation_queue q JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id
    WHERE q.id=r.queue_id AND q.company_id=r.company_id;
   IF flow IS NULL THEN CONTINUE;END IF;
   url:='/azienda/marketing/automazioni/'||flow||'?tab=impostazioni&passaggio='||idx;
   IF remind IS NOT NULL AND turn_at<=p_now-make_interval(mins=>remind) THEN
    INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
    VALUES(r.company_id,next_id,'operations_approval_reminder','Promemoria: aspetta la tua approvazione',
     left(format('%s · passaggio %s: %s',coalesce(flow_name,'Automazione'),idx,label),300),'ai_action_proposal',r.proposal_id,url)
    ON CONFLICT (company_id,user_id,entity_id,action_url) WHERE type IN ('operations_approval_reminder','operations_approval_escalation','operations_approval_outcome') DO NOTHING;
    IF FOUND THEN n_rem:=n_rem+1;END IF;
   END IF;
   IF escalate IS NOT NULL AND turn_at<=p_now-make_interval(mins=>escalate) AND author IS NOT NULL AND author<>next_id
    AND private.commercial_member(author,r.company_id) THEN
    INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
    VALUES(r.company_id,author,'operations_approval_escalation','Approvazione ferma',
     left(format('%s · passaggio %s (%s) aspetta da più di %s',coalesce(flow_name,'Automazione'),idx,label,
      CASE WHEN escalate<60 THEN escalate||' minuti' WHEN escalate=60 THEN '1 ora' WHEN escalate%60=0 THEN (escalate/60)||' ore' ELSE replace(round(escalate/60.0,1)::text,'.',',')||' ore' END),300),
     'ai_action_proposal',r.proposal_id,url)
    ON CONFLICT (company_id,user_id,entity_id,action_url) WHERE type IN ('operations_approval_reminder','operations_approval_escalation','operations_approval_outcome') DO NOTHING;
    IF FOUND THEN n_esc:=n_esc+1;END IF;
   END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'operations_approval_followup %: %',k.proposal_id,SQLERRM;
  END;
 END LOOP;
 RETURN jsonb_build_object('expired',n_exp,'turns',n_turn,'reminders',n_rem,'escalations',n_esc,'busy',n_skip);
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_followup(timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- A proposal that leaves «pending» through another path also closes reminders and escalations.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_close() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
BEGIN
 BEGIN
  UPDATE public.notifications SET is_read=true
   WHERE type IN('operations_approval_turn','operations_approval_reminder','operations_approval_escalation')
     AND company_id=NEW.company_id AND entity_id=NEW.id AND NOT is_read;
 EXCEPTION WHEN OTHERS THEN RAISE WARNING 'operations_approval_turn_close: %',SQLERRM;
 END;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_close() FROM PUBLIC,anon,authenticated,service_role;

-- Light SQL job, no secrets. Rescheduled idempotently.
DO $cron$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='operations-approval-followup';
  PERFORM cron.schedule('operations-approval-followup','*/5 * * * *','SELECT private.operations_approval_followup()');
 END IF;
END $cron$;

-- ===== operations-catalog-activation.sql
-- when (config_json.operations_attivo_dal). The periodic producer considers only delays that start
-- from that day: activating it never pulls in the backlog (133 overdue tasks in Demo Azienda 2).
-- Only on catalogue flows (operations_catalog_id); every other flow unchanged.
-- After the review:
--  * also stamps a restore from the bin (the status comes back via trg_automazione_cestino_stato:
--    this trigger is called zz_ to run after it);
--  * the date can't be edited by hand: only a new publication updates it;
--  * catalogue flows already published get today's date (from now on, no backlog).
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION private.operations_catalog_activation_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE pubblica boolean;
BEGIN
 IF NOT coalesce(NEW.config_json ? 'operations_catalog_id',false) THEN RETURN NEW;END IF;
 pubblica:=NEW.status='published' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'published');
 IF pubblica THEN
  NEW.config_json:=jsonb_set(NEW.config_json,'{operations_attivo_dal}',to_jsonb(clock_timestamp()));
 ELSIF TG_OP='UPDATE' AND NEW.config_json->'operations_attivo_dal' IS DISTINCT FROM OLD.config_json->'operations_attivo_dal' THEN
  -- Not a publication: the activation date stays the one that was recorded.
  NEW.config_json:=CASE WHEN OLD.config_json ? 'operations_attivo_dal'
   THEN jsonb_set(NEW.config_json,'{operations_attivo_dal}',OLD.config_json->'operations_attivo_dal')
   ELSE NEW.config_json-'operations_attivo_dal' END;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.operations_catalog_activation_stamp() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS operations_catalog_activation_stamp ON public.automation_flows;
DROP TRIGGER IF EXISTS zz_operations_catalog_activation_stamp ON public.automation_flows;
CREATE TRIGGER zz_operations_catalog_activation_stamp
 BEFORE INSERT OR UPDATE ON public.automation_flows
 FOR EACH ROW EXECUTE FUNCTION private.operations_catalog_activation_stamp();

-- Catalogue flows already published without a date: activation = now.
UPDATE public.automation_flows f SET config_json=jsonb_set(f.config_json,'{operations_attivo_dal}',to_jsonb(clock_timestamp()))
 WHERE f.status='published' AND f.deleted_at IS NULL AND f.config_json ? 'operations_catalog_id' AND NOT f.config_json ? 'operations_attivo_dal';
