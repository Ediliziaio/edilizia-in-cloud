-- LOCAL CANDIDATE. Add ordered consent to the existing native receipt, proposal,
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
