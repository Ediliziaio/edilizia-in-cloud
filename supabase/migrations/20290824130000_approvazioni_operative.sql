-- OS360 tappa 4 (docs/operations-os360/PIANO_SQL_IN_PRODUZIONE.md): approvazioni delle automazioni operative (un livello).
-- Da sql-candidates, in quest'ordine: operations-approvals, -trigger, -visibility, -verification, -source-rls,
-- operations-approval-approvers, operations-approvals-decision-source, -worker-finish, -outcome-labels.
-- Le patch al testo delle funzioni si fermano con 55000 se il punto di riferimento manca (verificato in produzione).

-- ===== operations-approvals.sql
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE IF NOT EXISTS private.operations_approval_receipts(
 company_id uuid NOT NULL,queue_id uuid NOT NULL REFERENCES public.automation_queue(id),proposal_id uuid NOT NULL UNIQUE REFERENCES public.ai_action_proposals(id),
 snapshot jsonb NOT NULL,snapshot_hash text NOT NULL,state text NOT NULL CHECK(state IN('pending','approved','rejected','invalid','claimed','applied','failed')),
 approver_id uuid,approval_session_id uuid,decided_at timestamptz,expires_at timestamptz NOT NULL,claim_token uuid,claimed_at timestamptz,finished_at timestamptz,result jsonb,
 PRIMARY KEY(company_id,queue_id));
ALTER TABLE private.operations_approval_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.operations_approval_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON private.operations_approval_receipts TO service_role;
CREATE INDEX IF NOT EXISTS operations_approval_flow_idx ON private.operations_approval_receipts(company_id,(snapshot->>'flow_id'),expires_at DESC);
CREATE OR REPLACE FUNCTION private.operations_approval_session() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE sid uuid;
BEGIN
 BEGIN sid:=nullif(auth.jwt()->>'session_id','')::uuid;EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;END;
 IF EXISTS(SELECT 1 FROM auth.sessions x WHERE x.id=sid AND x.user_id=auth.uid() AND(x.not_after IS NULL OR x.not_after>now())) THEN RETURN sid;END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_session() FROM PUBLIC,anon,authenticated;


CREATE OR REPLACE FUNCTION private.operations_approval_phone(p_phone text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$DECLARE value text;BEGIN value:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');value:=regexp_replace(value,'^00','');IF length(value)=10 AND left(value,1)='3' THEN value:='39'||value;END IF;RETURN CASE WHEN length(value)>=8 THEN value ELSE '' END;END $$;
REVOKE ALL ON FUNCTION private.operations_approval_phone(text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.operations_approval_snapshot(p_company uuid,p_queue uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;f public.automation_flows;n public.automation_nodes;e public.automation_enrollments;cfg jsonb;mode text;source jsonb;fence jsonb;action text;direct_actor uuid;sender jsonb;assignee jsonb;
BEGIN
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Approval queue unavailable' USING ERRCODE='42501';END IF;
 SELECT * INTO f FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company;
 SELECT * INTO n FROM public.automation_nodes WHERE id=q.current_node_id AND flow_id=q.flow_id AND company_id=p_company;
 SELECT * INTO e FROM public.automation_enrollments WHERE id=q.enrollment_id AND flow_id=q.flow_id AND company_id=p_company;
 cfg:=f.config_json->'operations_policy';mode:=cfg->>'mode';action:=coalesce(n.config_json->>'action_type',n.config_json->>'item_id');
 IF f.id IS NULL OR n.id IS NULL OR e.id IS NULL OR q.status NOT IN('pending','processing') OR f.status<>'published' OR f.deleted_at IS NOT NULL OR e.status NOT IN('active','waiting') OR e.flow_version IS DISTINCT FROM f.version OR n.node_type<>'action'
 OR cfg->>'schema_version' IS DISTINCT FROM '1' OR cfg->>'channel' IS DISTINCT FROM 'whatsapp_meta' OR mode IS NULL OR mode NOT IN('manual','proposal','approval') OR jsonb_typeof(cfg->'allowed_actions') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Approval policy unavailable' USING ERRCODE='42501';END IF;
 action:=CASE action WHEN 'create_task' THEN 'crea_task' WHEN 'send_whatsapp' THEN 'invia_whatsapp' ELSE action END;
 IF n.config_json->>'item_id' IS NOT NULL AND (CASE n.config_json->>'item_id' WHEN 'create_task' THEN 'crea_task' WHEN 'send_whatsapp' THEN 'invia_whatsapp' ELSE n.config_json->>'item_id' END) IS DISTINCT FROM action THEN RAISE EXCEPTION 'Conflicting action identifiers' USING ERRCODE='42501';END IF;
 -- A frozen first release supports literal task text and literal Meta text to the source contact.
 -- Dynamic templates/secondary recipients need their own render snapshots, not a misleading consent.
 IF (action='crea_task' AND coalesce(n.config_json->>'task_assigned_to',n.config_json->>'assegnato_a','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') OR action NOT IN('crea_task','invia_whatsapp') OR NOT coalesce((cfg->'allowed_actions')?action,false) OR n.config_json::text LIKE '%{{%'
 OR (action='invia_whatsapp' AND (q.entity_type<>'contact' OR coalesce(n.config_json->>'modello_whatsapp',n.config_json->>'whatsapp_template','')<>'' )) THEN RAISE EXCEPTION 'Approval requires supported frozen literal action' USING ERRCODE='42501';END IF;
 IF mode='manual' THEN
  SELECT r.actor_id INTO direct_actor FROM private.commercial_direct_trigger_requests r WHERE r.company_id=p_company AND r.event_id=(q.context_json->>'source_event_id')::uuid AND r.flow_id=f.id;
  IF direct_actor IS NULL OR NOT private.commercial_member(direct_actor,p_company) OR NOT coalesce((private.commercial_decision(direct_actor,p_company,'automation',f.id,'manage_automations')->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Verified manual command required' USING ERRCODE='42501';END IF;
 END IF;
 IF action='crea_task' AND (NOT private.commercial_member(coalesce(n.config_json->>'task_assigned_to',n.config_json->>'assegnato_a')::uuid,p_company) OR NOT public.commercial_automation_recipient_allowed(p_company,p_queue,coalesce(n.config_json->>'task_assigned_to',n.config_json->>'assegnato_a')::uuid)) THEN RAISE EXCEPTION 'Approval assignee revoked' USING ERRCODE='42501';END IF;
 IF action='crea_task' THEN SELECT jsonb_build_object('id',p.id,'name',concat_ws(' ',to_jsonb(p)->>'first_name',to_jsonb(p)->>'last_name')) INTO assignee FROM public.profiles p WHERE p.id=coalesce(n.config_json->>'task_assigned_to',n.config_json->>'assegnato_a')::uuid;END IF;
 IF NOT coalesce(public.commercial_automation_action_allowed(p_company,p_queue,n.config_json),false) THEN RAISE EXCEPTION 'Approval action revoked' USING ERRCODE='42501';END IF;
 fence:=public.commercial_automation_render_fence(p_company,p_queue);
 source:=public.commercial_automation_record(p_company,p_queue,q.entity_type,q.entity_id::uuid);
 IF source IS NULL THEN RAISE EXCEPTION 'Approval source unavailable' USING ERRCODE='42501';END IF;
 IF action='invia_whatsapp' THEN
  IF coalesce(n.config_json->>'whatsapp_to',n.config_json->>'numero','')<>'' AND private.operations_approval_phone(coalesce(n.config_json->>'whatsapp_to',n.config_json->>'numero')) IS DISTINCT FROM private.operations_approval_phone(source->>'phone') THEN RAISE EXCEPTION 'Approval recipient differs from source' USING ERRCODE='42501';END IF;
  SELECT jsonb_build_object('id',w.id,'phone_number_id',w.phone_number_id,'numero',w.numero) INTO sender FROM public.ai_whatsapp_numbers w WHERE w.company_id=p_company AND w.stato='active' AND w.webhook_verified AND w.access_token_encrypted IS NOT NULL AND coalesce(w.phone_number_id,'')<>'' AND w.deleted_at IS NULL AND (coalesce(n.config_json->>'modello_whatsapp_numero','')='' OR w.id::text=n.config_json->>'modello_whatsapp_numero') ORDER BY w.updated_at DESC,w.id LIMIT 1;
  IF sender IS NULL THEN RAISE EXCEPTION 'Approval Meta sender unavailable' USING ERRCODE='42501';END IF;
 END IF;
 RETURN jsonb_build_object('effective_day',(clock_timestamp() AT TIME ZONE 'Europe/Rome')::date,'company_id',p_company,'queue_id',q.id,'flow_id',f.id,'flow_version',f.version,'node_id',n.id,'node_config',n.config_json,'policy',cfg,'source',source,'sender',sender,'assignee',assignee,'context',q.context_json-'_defer_count','fence',fence,'actor_id',fence->'actor_id');
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_snapshot(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.operations_approver_allowed(p_actor uuid,p_company uuid,p_snapshot jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE policy jsonb:=p_snapshot->'policy';owner uuid:=(p_snapshot->>'actor_id')::uuid;flow uuid:=(p_snapshot->>'flow_id')::uuid;ids jsonb:=policy->'approver_ids';s jsonb:=p_snapshot->'fence'->'scope';
BEGIN
 IF p_actor IS NULL OR NOT private.commercial_member(p_actor,p_company) OR EXISTS(SELECT 1 FROM public.staff_permissions x WHERE x.user_id=p_actor AND x.company_id=p_company AND x.sola_lettura) THEN RETURN false;END IF;
 IF NOT coalesce((private.commercial_decision(p_actor,p_company,'automation',flow,'manage_automations')->>'allowed')::boolean,false)
 OR NOT private.commercial_actor_scope_allowed(p_actor,p_company,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),'manage_automations') THEN RETURN false;END IF;
 IF policy->>'mode' IN('manual','proposal') THEN RETURN p_actor=owner;END IF;
 IF NOT private.commercial_admin(p_actor,p_company) THEN RETURN false;END IF;
 IF ids IS NOT NULL AND (jsonb_typeof(ids)<>'array' OR jsonb_array_length(ids)>20 OR (jsonb_array_length(ids)>0 AND NOT ids? p_actor::text)) THEN RETURN false;END IF;
 IF policy->>'separate_approver'='true' AND p_actor=owner THEN RETURN false;END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION private.operations_approver_allowed(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.operations_manual_trigger_allowed(p_company uuid,p_event uuid,p_flow uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM private.commercial_direct_trigger_requests r WHERE r.company_id=p_company AND r.event_id=p_event AND r.flow_id=p_flow AND private.commercial_member(r.actor_id,p_company) AND coalesce((private.commercial_decision(r.actor_id,p_company,'automation',p_flow,'manage_automations')->>'allowed')::boolean,false))
$$;
REVOKE ALL ON FUNCTION public.operations_manual_trigger_allowed(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_manual_trigger_allowed(uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.operations_approval_prepare(p_company uuid,p_queue uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE captured jsonb;digest text;r private.operations_approval_receipts;proposal uuid;owner uuid;ttl integer;deadline timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company::text||':'||p_queue::text,36004));
 captured:=private.operations_approval_snapshot(p_company,p_queue);digest:=encode(sha256(convert_to(captured::text,'UTF8')),'hex');owner:=(captured->>'actor_id')::uuid;
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND queue_id=p_queue FOR UPDATE;
 IF FOUND THEN
  IF r.snapshot_hash<>digest OR r.expires_at<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM public.ai_action_proposals p WHERE p.id=r.proposal_id AND p.company_id=p_company AND p.action_type='operations_automation_step' AND p.payload=r.snapshot AND p.user_edited_payload IS NULL AND p.status=CASE WHEN r.state='pending' THEN 'pending' WHEN r.state IN('approved','claimed') THEN 'confirmed' WHEN r.state='applied' THEN 'applied' ELSE p.status END) THEN
   UPDATE private.operations_approval_receipts SET state='invalid' WHERE company_id=p_company AND queue_id=p_queue AND state IN('pending','approved');
   UPDATE public.ai_action_proposals SET status='expired' WHERE id=r.proposal_id AND company_id=p_company AND status IN('pending','confirmed');
   RETURN jsonb_build_object('state','invalid','proposal_id',r.proposal_id);
  END IF;
  IF r.state='approved' AND (NOT private.operations_approver_allowed(r.approver_id,p_company,captured) OR NOT EXISTS(SELECT 1 FROM auth.sessions x WHERE x.id=r.approval_session_id AND x.user_id=r.approver_id AND(x.not_after IS NULL OR x.not_after>clock_timestamp()))) THEN UPDATE private.operations_approval_receipts SET state='invalid' WHERE company_id=p_company AND queue_id=p_queue;RETURN jsonb_build_object('state','invalid','proposal_id',r.proposal_id);END IF;
  RETURN jsonb_build_object('state',r.state,'proposal_id',r.proposal_id,'hash',r.snapshot_hash);
 END IF;
 ttl:=coalesce((captured->'policy'->>'approval_ttl_minutes')::integer,60);IF ttl NOT BETWEEN 1 AND 1440 THEN RAISE EXCEPTION 'Invalid approval expiry';END IF;deadline:=clock_timestamp()+make_interval(mins=>ttl);
 INSERT INTO public.ai_action_proposals(company_id,user_id,persona_key,action_type,summary,payload,risk_level,status,expires_at,auto_generated)
 VALUES(p_company,owner,'operations_os','operations_automation_step','Operations OS: '||coalesce(captured->'node_config'->>'titolo',captured->'node_config'->>'item_id','azione Meta'),captured,'yellow','pending',deadline,false) RETURNING id INTO proposal;
 INSERT INTO private.operations_approval_receipts(company_id,queue_id,proposal_id,snapshot,snapshot_hash,state,expires_at)VALUES(p_company,p_queue,proposal,captured,digest,'pending',deadline);
 INSERT INTO public.action_proposals_audit_log(proposal_id,company_id,event_type,event_data,user_id)VALUES(proposal,p_company,'created',jsonb_build_object('source','operations_os','hash',digest),owner);
 RETURN jsonb_build_object('state','pending','proposal_id',proposal,'hash',digest);
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_prepare(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_prepare(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.operations_approval_capabilities(p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF private.operations_approval_session() IS NULL OR NOT private.commercial_member(auth.uid(),p_company) THEN RAISE EXCEPTION 'Company denied' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('schema_version',1,'modes',jsonb_build_array('manual','proposal','approval'),'actions',jsonb_build_array('crea_task','invia_whatsapp'));
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_capabilities(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approval_capabilities(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.operations_approvals_list(p_company uuid,p_flow uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF private.operations_approval_session() IS NULL OR NOT private.commercial_member(auth.uid(),p_company) OR NOT public.commercial_flow_visible(p_company,p_flow,'manage_automations') THEN RAISE EXCEPTION 'Approval access denied' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(x),'[]'::jsonb) INTO result FROM(SELECT r.proposal_id,r.snapshot_hash AS hash,r.state,r.expires_at,r.snapshot->'node_config' AS action,r.snapshot->'assignee' AS assignee,jsonb_build_object('id',r.snapshot->'source'->'id','first_name',r.snapshot->'source'->'first_name','last_name',r.snapshot->'source'->'last_name','phone',r.snapshot->'source'->'phone') AS source,p.summary
 FROM private.operations_approval_receipts r JOIN public.ai_action_proposals p ON p.id=r.proposal_id AND p.company_id=r.company_id WHERE r.company_id=p_company AND r.snapshot->>'flow_id'=p_flow::text AND private.operations_approver_allowed(auth.uid(),p_company,r.snapshot) ORDER BY p.created_at DESC LIMIT 50)x;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.operations_approvals_list(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approvals_list(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.operations_approval_decide(p_company uuid,p_proposal uuid,p_hash text,p_decision text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r private.operations_approval_receipts;fresh jsonb;digest text;
BEGIN
 IF private.operations_approval_session() IS NULL THEN RAISE EXCEPTION 'Active session required' USING ERRCODE='42501';END IF;
 IF p_decision NOT IN('approved','rejected') THEN RAISE EXCEPTION 'Invalid approval decision';END IF;
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND proposal_id=p_proposal FOR UPDATE;
 IF NOT FOUND OR NOT private.operations_approver_allowed(auth.uid(),p_company,r.snapshot) THEN RAISE EXCEPTION 'Approval access denied' USING ERRCODE='42501';END IF;
 IF r.state<>'pending' THEN RETURN jsonb_build_object('changed',false,'state',r.state);END IF;
 fresh:=private.operations_approval_snapshot(p_company,r.queue_id);digest:=encode(sha256(convert_to(fresh::text,'UTF8')),'hex');
 IF r.snapshot_hash IS DISTINCT FROM p_hash OR r.snapshot_hash<>digest OR r.expires_at<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM public.ai_action_proposals p WHERE p.id=p_proposal AND p.company_id=p_company AND p.status='pending' AND p.payload=r.snapshot AND p.user_edited_payload IS NULL) THEN
  UPDATE private.operations_approval_receipts SET state='invalid' WHERE company_id=p_company AND proposal_id=p_proposal;
  UPDATE public.ai_action_proposals SET status='expired' WHERE company_id=p_company AND id=p_proposal AND status='pending';RETURN jsonb_build_object('changed',false,'state','invalid');
 END IF;
 UPDATE private.operations_approval_receipts SET state=p_decision,approver_id=auth.uid(),approval_session_id=private.operations_approval_session(),decided_at=clock_timestamp() WHERE company_id=p_company AND proposal_id=p_proposal AND state='pending';
 UPDATE public.ai_action_proposals SET status=CASE p_decision WHEN 'approved' THEN 'confirmed' ELSE 'rejected' END,resolved_by=auth.uid(),resolved_at=clock_timestamp() WHERE id=p_proposal AND company_id=p_company AND status='pending';
 INSERT INTO public.action_proposals_audit_log(proposal_id,company_id,event_type,event_data,user_id)VALUES(p_proposal,p_company,CASE p_decision WHEN 'approved' THEN 'approved' ELSE 'rejected' END,jsonb_build_object('source','operations_os','hash',p_hash),auth.uid());
 UPDATE public.automation_queue SET execute_at=clock_timestamp() WHERE company_id=p_company AND id=r.queue_id AND status='pending';
 RETURN jsonb_build_object('changed',true,'state',p_decision);
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_decide(uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approval_decide(uuid,uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.operations_approval_claim(p_company uuid,p_queue uuid,p_token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prepared jsonb;r private.operations_approval_receipts;
BEGIN
 IF p_token IS NULL THEN RAISE EXCEPTION 'Claim token required';END IF;
 prepared:=public.operations_approval_prepare(p_company,p_queue);
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND queue_id=p_queue FOR UPDATE;
 IF r.state<>'approved' OR prepared->>'state'<>'approved' THEN RETURN jsonb_build_object('claimed',false,'state',prepared->>'state');END IF;
 IF NOT private.operations_approver_allowed(r.approver_id,p_company,r.snapshot) THEN RETURN jsonb_build_object('claimed',false,'state','invalid');END IF;
 UPDATE private.operations_approval_receipts SET state='claimed',claim_token=p_token,claimed_at=clock_timestamp() WHERE company_id=p_company AND queue_id=p_queue AND state='approved';
 RETURN jsonb_build_object('claimed',true,'proposal_id',r.proposal_id,'hash',r.snapshot_hash,'snapshot',r.snapshot);
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_claim(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_claim(uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.operations_approval_finish(p_company uuid,p_queue uuid,p_token uuid,p_success boolean,p_result jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r private.operations_approval_receipts;
BEGIN
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND queue_id=p_queue FOR UPDATE;
 IF NOT FOUND OR r.state<>'claimed' OR r.claim_token IS DISTINCT FROM p_token THEN RETURN false;END IF;
 UPDATE private.operations_approval_receipts SET state=CASE WHEN p_success THEN 'applied' ELSE 'failed' END,finished_at=clock_timestamp(),result=p_result WHERE company_id=p_company AND queue_id=p_queue;
 UPDATE public.ai_action_proposals SET status=CASE WHEN p_success THEN 'applied' ELSE 'failed' END,applied_at=clock_timestamp(),applied_result=p_result WHERE company_id=p_company AND id=r.proposal_id AND status='confirmed';
 INSERT INTO public.action_proposals_audit_log(proposal_id,company_id,event_type,event_data,user_id)VALUES(r.proposal_id,p_company,CASE WHEN p_success THEN 'executed' ELSE 'execution_failed' END,jsonb_build_object('source','operations_os','hash',r.snapshot_hash),r.approver_id);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_finish(uuid,uuid,uuid,boolean,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_finish(uuid,uuid,uuid,boolean,jsonb) TO service_role;

-- Generic Silvio execution/edit cards do not understand this queue-bound receipt type.
-- It remains in the native proposal store; only the minimized, current-ACL RPC exposes its preview.
DROP POLICY IF EXISTS operations_approval_frozen_visibility ON public.ai_action_proposals;
CREATE POLICY operations_approval_frozen_visibility ON public.ai_action_proposals AS RESTRICTIVE FOR SELECT TO authenticated
USING(action_type<>'operations_automation_step');

CREATE OR REPLACE FUNCTION public.operations_approval_verify(p_company uuid,p_queue uuid,p_token uuid,p_send jsonb DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r private.operations_approval_receipts;fresh jsonb;policy jsonb;phone text;message text;f public.automation_flows;
BEGIN
 SELECT fl.* INTO f FROM public.automation_flows fl JOIN public.automation_queue q ON q.flow_id=fl.id AND q.company_id=fl.company_id WHERE q.id=p_queue AND q.company_id=p_company;
 IF NOT FOUND THEN RETURN false;END IF;
 IF NOT coalesce(f.config_json?'operations_policy',false) THEN RETURN true;END IF;
 policy:=f.config_json->'operations_policy';
 IF policy->>'schema_version' IS DISTINCT FROM '1' OR policy->>'channel' IS DISTINCT FROM 'whatsapp_meta' THEN RETURN false;END IF;
 IF policy->>'mode'='automatic' THEN RETURN true;END IF;
 IF policy->>'mode' NOT IN('manual','proposal','approval') OR policy->>'mode' IS NULL THEN RETURN false;END IF;
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND queue_id=p_queue;
 IF NOT FOUND OR r.state<>'claimed' OR r.claim_token IS DISTINCT FROM p_token OR r.expires_at<=clock_timestamp() OR NOT private.operations_approver_allowed(r.approver_id,p_company,r.snapshot)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions x WHERE x.id=r.approval_session_id AND x.user_id=r.approver_id AND(x.not_after IS NULL OR x.not_after>clock_timestamp())) THEN RETURN false;END IF;
 BEGIN fresh:=private.operations_approval_snapshot(p_company,p_queue);EXCEPTION WHEN OTHERS THEN RETURN false;END;
 IF r.snapshot_hash<>encode(sha256(convert_to(fresh::text,'UTF8')),'hex') THEN RETURN false;END IF;
 IF p_send IS NOT NULL THEN
  IF coalesce(r.snapshot->'node_config'->>'action_type',r.snapshot->'node_config'->>'item_id') NOT IN('invia_whatsapp','send_whatsapp') THEN RETURN false;END IF;
  phone:=private.operations_approval_phone(r.snapshot->'source'->>'phone');
  message:=btrim(coalesce(nullif(r.snapshot->'node_config'->>'whatsapp_body',''),nullif(r.snapshot->'node_config'->>'whatsapp_text',''),r.snapshot->'node_config'->>'messaggio',''));
  IF p_send->>'type' IS DISTINCT FROM 'text' OR p_send->>'to' IS DISTINCT FROM phone OR p_send->>'text' IS DISTINCT FROM message OR p_send->>'contact_id' IS DISTINCT FROM r.snapshot->'source'->>'id' OR p_send->>'wa_number_id' IS DISTINCT FROM r.snapshot->'sender'->>'id' OR p_send->>'sender_graph_id' IS DISTINCT FROM r.snapshot->'sender'->>'phone_number_id' THEN RETURN false;END IF;
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_verify(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_verify(uuid,uuid,uuid,jsonb) TO service_role;

-- ===== operations-approvals-trigger.sql
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE OR REPLACE FUNCTION private.operations_proposal_transition_allowed(p_old public.ai_action_proposals,p_new public.ai_action_proposals) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt private.operations_approval_receipts;
BEGIN
 IF p_old.action_type<>'operations_automation_step' OR p_new.action_type<>p_old.action_type OR private.operations_approval_session() IS NULL THEN RETURN false;END IF;
 IF (to_jsonb(p_old)-ARRAY['status','resolved_by','resolved_at']) IS DISTINCT FROM (to_jsonb(p_new)-ARRAY['status','resolved_by','resolved_at']) THEN RETURN false;END IF;
 SELECT * INTO receipt FROM private.operations_approval_receipts WHERE proposal_id=p_old.id AND company_id=p_old.company_id;
 IF NOT FOUND OR receipt.snapshot IS DISTINCT FROM p_new.payload OR NOT private.operations_approver_allowed(auth.uid(),p_old.company_id,receipt.snapshot) THEN RETURN false;END IF;
 IF p_old.status<>'pending' THEN RETURN false;END IF;
 IF receipt.state='invalid' AND p_new.status='expired' AND p_new.resolved_by IS NOT DISTINCT FROM p_old.resolved_by AND p_new.resolved_at IS NOT DISTINCT FROM p_old.resolved_at THEN RETURN true;END IF;
 RETURN receipt.state IN('approved','rejected') AND receipt.approver_id=auth.uid() AND receipt.approval_session_id=private.operations_approval_session()
 AND p_new.resolved_by=auth.uid() AND p_new.resolved_at IS NOT NULL AND p_new.status=CASE receipt.state WHEN 'approved' THEN 'confirmed' ELSE 'rejected' END;
END $$;
REVOKE ALL ON FUNCTION private.operations_proposal_transition_allowed(public.ai_action_proposals,public.ai_action_proposals) FROM PUBLIC,anon,authenticated;
DO $patch$
DECLARE definition text;marker text:=E'BEGIN\n  IF public.ai_is_service_role()';replacement text;
BEGIN
 definition:=pg_get_functiondef('public.guard_ai_action_proposal_user_update()'::regprocedure);
 IF strpos(definition,'private.operations_proposal_transition_allowed(OLD,NEW)')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Native Silvio proposal guard changed: review adapter placement' USING ERRCODE='55000';END IF;
 replacement:=E'BEGIN\n  IF NEW.action_type=''operations_automation_step'' AND private.operations_proposal_transition_allowed(OLD,NEW) THEN RETURN NEW;END IF;\n  IF public.ai_is_service_role()';
 EXECUTE replace(definition,marker,replacement);
END $patch$;

-- ===== operations-approvals-visibility.sql
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE OR REPLACE FUNCTION private.operations_approval_effective_action(p_config jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE kind text:=coalesce(p_config->>'action_type',p_config->>'item_id');key text;days text;number_days numeric;assignee text;
BEGIN
 FOREACH key IN ARRAY ARRAY['titolo','task_title','note','descrizione','task_notes','priorita','task_priority','task_category','assegnato_a','task_assigned_to','messaggio','whatsapp_text','whatsapp_body','numero','whatsapp_to'] LOOP
  IF p_config?key AND p_config->key<>'null'::jsonb AND jsonb_typeof(p_config->key)<>'string' THEN RAISE EXCEPTION 'Unsupported approval field type: %',key;END IF;
 END LOOP;
 IF kind IN('crea_task','create_task') THEN
  days:=coalesce(p_config->>'task_due_days',p_config->>'scadenza_giorni');
  IF days IS NOT NULL AND btrim(days)<>'' THEN
   IF btrim(days)!~'^[0-9]+([.]0+)?$' THEN RAISE EXCEPTION 'Invalid frozen deadline';END IF;
   number_days:=days::numeric;IF number_days>365 THEN RAISE EXCEPTION 'Invalid frozen deadline';END IF;
  END IF;
  assignee:=coalesce(nullif(p_config->>'task_assigned_to',''),nullif(p_config->>'assegnato_a',''));
  IF assignee IS NULL OR assignee!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'Explicit frozen assignee required';END IF;
  RETURN jsonb_build_object('type','create_task','title',coalesce(nullif(p_config->>'task_title',''),nullif(p_config->>'titolo',''),'Attività automatica'),
   'notes',coalesce(nullif(p_config->>'task_notes',''),nullif(p_config->>'note',''),nullif(p_config->>'descrizione','')),
   'priority',coalesce(nullif(p_config->>'task_priority',''),nullif(p_config->>'priorita',''),'normale'),'category',coalesce(nullif(p_config->>'task_category',''),'generale'),
   'assigned_to',assignee,'due_days',number_days);
 ELSIF kind IN('invia_whatsapp','send_whatsapp') THEN
  RETURN jsonb_build_object('type','send_whatsapp','text',btrim(coalesce(nullif(p_config->>'whatsapp_body',''),nullif(p_config->>'whatsapp_text',''),nullif(p_config->>'messaggio',''),'')));
 END IF;
 RAISE EXCEPTION 'Unsupported approval preview action';
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_effective_action(jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.operations_approval_current_preview(p_receipt private.operations_approval_receipts) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;tab text;source_row jsonb;scope_result jsonb;scope jsonb;event_scope jsonb;fresh jsonb;state text:=p_receipt.state;effective jsonb;name text;
BEGIN
 SELECT * INTO q FROM public.automation_queue WHERE id=p_receipt.queue_id AND company_id=p_receipt.company_id;
 IF NOT FOUND OR q.flow_id::text IS DISTINCT FROM p_receipt.snapshot->>'flow_id' OR q.entity_id IS DISTINCT FROM p_receipt.snapshot->'source'->>'id' THEN RETURN NULL;END IF;
 tab:=CASE q.entity_type WHEN 'contact' THEN 'marketing_contacts' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'task' THEN 'tasks' WHEN 'invoice' THEN 'invoices' END;
 IF tab IS NULL THEN RETURN NULL;END IF;
 scope_result:=private.commercial_record_scope(q.company_id,q.entity_type,private.commercial_uuid(q.entity_id));
 IF scope_result->>'valid' IS DISTINCT FROM 'true' THEN RETURN NULL;END IF;scope:=scope_result->'scope';
 EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE x.id=$1 AND x.company_id=$2',tab) INTO source_row USING private.commercial_uuid(q.entity_id),q.company_id;
 IF source_row IS NULL OR source_row->>'deleted_at' IS NOT NULL OR NOT private.commercial_actor_row_allowed(auth.uid(),q.company_id,source_row,'view')
 OR NOT private.commercial_actor_scope_allowed(auth.uid(),q.company_id,private.commercial_uuid(scope->>'pipeline_id'),private.commercial_uuid(scope->>'calendar_id'),private.commercial_uuid(scope->>'opportunity_id'),'manage_automations') THEN RETURN NULL;END IF;
 event_scope:=public.commercial_event_scope(q.company_id,q.entity_type,q.entity_id,coalesce(q.context_json->'payload','{}'),private.commercial_uuid(q.context_json->>'source_event_id'));
 IF event_scope->>'valid' IS DISTINCT FROM 'true' OR NOT private.commercial_actor_scope_allowed(auth.uid(),q.company_id,private.commercial_uuid(event_scope->'scope'->>'pipeline_id'),private.commercial_uuid(event_scope->'scope'->>'calendar_id'),private.commercial_uuid(event_scope->'scope'->>'opportunity_id'),'manage_automations') THEN RETURN NULL;END IF;
 -- Technical history remains honest but contains no archived source/name/body, even if the actor still sees today's source.
 IF state IN('pending','approved') AND p_receipt.expires_at<=clock_timestamp() THEN state:='expired';END IF;
 IF state IN('pending','approved') THEN
  BEGIN fresh:=private.operations_approval_snapshot(q.company_id,q.id);EXCEPTION WHEN OTHERS THEN fresh:=NULL;END;
  IF fresh IS NULL OR p_receipt.snapshot_hash<>encode(sha256(convert_to(fresh::text,'UTF8')),'hex') THEN state:='invalid';
  ELSE
   -- Canonical DTO uses the executor's precedence. No client chooses among raw aliases.
   BEGIN effective:=private.operations_approval_effective_action(p_receipt.snapshot->'node_config');EXCEPTION WHEN OTHERS THEN effective:=NULL;END;
   IF effective IS NOT NULL THEN
    IF effective->>'assigned_to' IS NOT NULL THEN SELECT concat_ws(' ',to_jsonb(p)->>'first_name',to_jsonb(p)->>'last_name') INTO name FROM public.profiles p WHERE p.id=(effective->>'assigned_to')::uuid;END IF;
    RETURN jsonb_build_object('proposal_id',p_receipt.proposal_id,'hash',p_receipt.snapshot_hash,'state',state,'expires_at',p_receipt.expires_at,
     'summary',CASE effective->>'type' WHEN 'create_task' THEN 'Crea attività' ELSE 'Messaggio WhatsApp Meta' END,'effective_action',effective,
     'assignee',CASE WHEN effective->>'assigned_to' IS NULL THEN NULL ELSE jsonb_build_object('id',effective->>'assigned_to','name',name) END,
     'source',jsonb_build_object('id',fresh->'source'->'id','first_name',fresh->'source'->'first_name','last_name',fresh->'source'->'last_name','phone',fresh->'source'->'phone'),
     'sender',fresh->'sender','preview_verified',true);
   END IF;state:='invalid';
  END IF;
 END IF;
 RETURN jsonb_build_object('proposal_id',p_receipt.proposal_id,'hash',p_receipt.snapshot_hash,'state',state,'expires_at',p_receipt.expires_at,
  'summary','Azione Operations OS','effective_action',NULL,'source','{}'::jsonb,'assignee',NULL,'preview_verified',false);
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_current_preview(private.operations_approval_receipts) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.operations_approvals_list(p_company uuid,p_flow uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb:='[]';receipt private.operations_approval_receipts;preview jsonb;
BEGIN
 IF private.operations_approval_session() IS NULL OR NOT private.commercial_member(auth.uid(),p_company) OR NOT public.commercial_flow_visible(p_company,p_flow,'manage_automations') THEN RAISE EXCEPTION 'Approval access denied' USING ERRCODE='42501';END IF;
 FOR receipt IN SELECT r.* FROM private.operations_approval_receipts r JOIN public.ai_action_proposals p ON p.id=r.proposal_id AND p.company_id=r.company_id
  WHERE r.company_id=p_company AND r.snapshot->>'flow_id'=p_flow::text AND private.operations_approver_allowed(auth.uid(),p_company,r.snapshot) ORDER BY p.created_at DESC LIMIT 50 LOOP
  preview:=private.operations_approval_current_preview(receipt);
  IF preview IS NOT NULL THEN result:=result||jsonb_build_array(preview);END IF;
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.operations_approvals_list(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approvals_list(uuid,uuid) TO authenticated;
-- Keep native generic proposal cards closed; only the current-source DTO may expose an OS preview.
DROP POLICY IF EXISTS operations_approval_frozen_visibility ON public.ai_action_proposals;
CREATE POLICY operations_approval_frozen_visibility ON public.ai_action_proposals AS RESTRICTIVE FOR SELECT TO authenticated USING(action_type<>'operations_automation_step');

CREATE OR REPLACE FUNCTION public.operations_approval_capabilities(p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF private.operations_approval_session() IS NULL OR NOT private.commercial_member(auth.uid(),p_company) THEN RAISE EXCEPTION 'Company denied' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('schema_version',2,'preview_schema_version',1,'modes',jsonb_build_array('manual','proposal','approval'),'actions',jsonb_build_array('crea_task','invia_whatsapp'));
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_capabilities(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approval_capabilities(uuid) TO authenticated;

-- Enforce canonical preview representability at prepare/decision/claim, not only in the UI.
DO $patch$
DECLARE definition text;marker text:=E' RETURN jsonb_build_object(''effective_day'',';
BEGIN
 definition:=pg_get_functiondef('private.operations_approval_snapshot(uuid,uuid)'::regprocedure);
 IF strpos(definition,'PERFORM private.operations_approval_effective_action(n.config_json);')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Approval snapshot source changed: review canonical preview validation placement' USING ERRCODE='55000';END IF;
 EXECUTE replace(definition,marker,E' PERFORM private.operations_approval_effective_action(n.config_json);\n'||marker);
END $patch$;

-- ===== operations-approvals-verification.sql
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE OR REPLACE FUNCTION public.operations_approval_verify(p_company uuid,p_queue uuid,p_token uuid,p_send jsonb DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r private.operations_approval_receipts;fresh jsonb;policy jsonb;phone text;message text;f public.automation_flows;
BEGIN
 SELECT fl.* INTO f FROM public.automation_flows fl JOIN public.automation_queue q ON q.flow_id=fl.id AND q.company_id=fl.company_id WHERE q.id=p_queue AND q.company_id=p_company;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=p_company AND queue_id=p_queue;
 IF NOT FOUND THEN
  IF p_token IS NOT NULL AND p_token<>'00000000-0000-0000-0000-000000000000'::uuid THEN RETURN false;END IF;
  IF NOT coalesce(f.config_json?'operations_policy',false) THEN RETURN true;END IF;
  policy:=f.config_json->'operations_policy';
  RETURN policy->>'schema_version'='1' AND policy->>'channel'='whatsapp_meta' AND policy->>'mode'='automatic';
 END IF;
 -- Existence of a native receipt fixes this queue's provenance, regardless of today's policy/removed JSON.
 IF r.state<>'claimed' OR r.claim_token IS DISTINCT FROM p_token OR r.expires_at<=clock_timestamp() OR NOT private.operations_approver_allowed(r.approver_id,p_company,r.snapshot)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions x WHERE x.id=r.approval_session_id AND x.user_id=r.approver_id AND(x.not_after IS NULL OR x.not_after>clock_timestamp())) THEN RETURN false;END IF;
 BEGIN fresh:=private.operations_approval_snapshot(p_company,p_queue);EXCEPTION WHEN OTHERS THEN RETURN false;END;
 IF r.snapshot_hash<>encode(sha256(convert_to(fresh::text,'UTF8')),'hex') THEN RETURN false;END IF;
 IF p_send IS NOT NULL THEN
  IF coalesce(r.snapshot->'node_config'->>'action_type',r.snapshot->'node_config'->>'item_id') NOT IN('invia_whatsapp','send_whatsapp') THEN RETURN false;END IF;
  phone:=private.operations_approval_phone(r.snapshot->'source'->>'phone');
  message:=btrim(coalesce(nullif(r.snapshot->'node_config'->>'whatsapp_body',''),nullif(r.snapshot->'node_config'->>'whatsapp_text',''),r.snapshot->'node_config'->>'messaggio',''));
  IF p_send->>'type' IS DISTINCT FROM 'text' OR p_send->>'to' IS DISTINCT FROM phone OR p_send->>'text' IS DISTINCT FROM message OR p_send->>'contact_id' IS DISTINCT FROM r.snapshot->'source'->>'id' OR p_send->>'wa_number_id' IS DISTINCT FROM r.snapshot->'sender'->>'id' OR p_send->>'sender_graph_id' IS DISTINCT FROM r.snapshot->'sender'->>'phone_number_id' THEN RETURN false;END IF;
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_verify(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_verify(uuid,uuid,uuid,jsonb) TO service_role;

-- ===== operations-approvals-source-rls.sql
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE OR REPLACE FUNCTION private.operations_approval_source_visible(p_company uuid,p_kind text,p_id uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;visible boolean:=false;
BEGIN
 IF auth.uid() IS NULL OR p_company IS NULL OR p_id IS NULL OR p_company IS DISTINCT FROM public.get_effective_company_id() THEN RETURN false;END IF;
 tab:=CASE p_kind WHEN 'contact' THEN 'marketing_contacts' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'task' THEN 'tasks' WHEN 'invoice' THEN 'invoices' END;
 IF tab IS NULL THEN RETURN false;END IF;
 EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1 AND company_id=$2)',tab) INTO visible USING p_id,p_company;
 RETURN coalesce(visible,false);
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
-- In produzione authenticated non ha CREATE su private (nel laboratorio sì): il permesso serve solo
-- per il cambio di proprietà e si toglie subito, nella stessa transazione.
GRANT CREATE ON SCHEMA private TO authenticated;
ALTER FUNCTION private.operations_approval_source_visible(uuid,text,uuid) OWNER TO authenticated;
REVOKE CREATE ON SCHEMA private FROM authenticated;
REVOKE ALL ON FUNCTION private.operations_approval_source_visible(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
DO $patch$
DECLARE definition text;marker text:=' scope_result:=private.commercial_record_scope';
BEGIN
 definition:=pg_get_functiondef('private.operations_approval_current_preview(private.operations_approval_receipts)'::regprocedure);
 IF strpos(definition,'private.operations_approval_source_visible(q.company_id,q.entity_type,private.commercial_uuid(q.entity_id))')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Current preview source changed: review RLS probe placement' USING ERRCODE='55000';END IF;
 EXECUTE replace(definition,marker,E' IF NOT private.operations_approval_source_visible(q.company_id,q.entity_type,private.commercial_uuid(q.entity_id)) THEN RETURN NULL;END IF;\n'||marker);
END $patch$;

-- ===== operations-approval-approvers.sql
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE OR REPLACE FUNCTION public.operations_approval_approvers(p_company uuid,p_flow uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate record;items jsonb:='[]';snapshot jsonb;count integer:=0;
BEGIN
 IF private.operations_approval_session() IS NULL OR NOT private.commercial_member(auth.uid(),p_company)
 OR NOT public.commercial_flow_visible(p_company,p_flow,'manage_automations')
 OR NOT EXISTS(SELECT 1 FROM public.automation_flows f WHERE f.id=p_flow AND f.company_id=p_company AND f.deleted_at IS NULL) THEN
  RAISE EXCEPTION 'Approver directory denied' USING ERRCODE='42501';
 END IF;
 -- Eligibility, not a consent: recipient/source scope is rechecked for each real proposal.
 -- Omit saved whitelist and separate-author restriction so users can configure both;
 -- those restrictions are enforced on the frozen approval snapshot at decision time.
 snapshot:=jsonb_build_object('flow_id',p_flow,'actor_id',private.commercial_flow_actor(p_company,p_flow),
  'policy',jsonb_build_object('mode','approval'),'fence',jsonb_build_object('scope','{}'::jsonb));
 FOR candidate IN SELECT p.id,btrim(concat_ws(' ',p.first_name,p.last_name)) AS name FROM public.profiles p
 WHERE NOT coalesce(p.is_blocked,false) AND (p.company_id=p_company
 OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p.id AND m.company_id=p_company AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
 OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role::text='super_admin'))
 AND private.operations_approver_allowed(p.id,p_company,snapshot)
 AND private.commercial_config_targets_allowed(p.id,p_company,jsonb_build_object('flow_id',p_flow))
 ORDER BY lower(btrim(concat_ws(' ',p.first_name,p.last_name))),p.id LIMIT 201 LOOP
  count:=count+1;IF count>200 THEN RAISE EXCEPTION 'Approver directory too large; no partial selection';END IF;
  items:=items||jsonb_build_array(jsonb_build_object('id',candidate.id,'name',coalesce(nullif(candidate.name,''),'Amministratore aziendale')));
 END LOOP;
 RETURN jsonb_build_object('schema_version',1,'approvers',items);
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_approvers(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approval_approvers(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.operations_approval_capabilities(p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF private.operations_approval_session() IS NULL OR NOT private.commercial_member(auth.uid(),p_company) THEN RAISE EXCEPTION 'Company denied' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('schema_version',2,'preview_schema_version',1,'approver_selection_schema_version',1,
  'modes',jsonb_build_array('manual','proposal','approval'),'actions',jsonb_build_array('crea_task','invia_whatsapp'));
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_capabilities(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approval_capabilities(uuid) TO authenticated;

-- Preserve source-RLS checks installed by the decision-source companion.
DO $patch$
DECLARE definition text;marker text:=' IF ids IS NOT NULL AND (jsonb_typeof(ids)<>''array'' OR jsonb_array_length(ids)>20 OR (jsonb_array_length(ids)>0 AND NOT ids? p_actor::text)) THEN RETURN false;END IF;';replacement text;
BEGIN
 definition:=pg_get_functiondef('private.operations_approver_allowed(uuid,uuid,jsonb)'::regprocedure);
 IF strpos(definition,'Canonical UUID approver whitelist')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Approver whitelist changed: review canonical UUID validation placement' USING ERRCODE='55000';END IF;
 replacement:=$body$ -- Canonical UUID approver whitelist. Preserve explicit restrictions; malformed lists fail closed.
 IF ids IS NOT NULL THEN
  IF jsonb_typeof(ids) IS DISTINCT FROM 'array' THEN RETURN false;END IF;
  IF jsonb_array_length(ids)>20 THEN RETURN false;END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(ids) x WHERE jsonb_typeof(x) IS DISTINCT FROM 'string' OR (x#>>'{}')!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') THEN RETURN false;END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(ids))<>(SELECT count(DISTINCT lower(x#>>'{}')) FROM jsonb_array_elements(ids) x) THEN RETURN false;END IF;
  IF jsonb_array_length(ids)>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(ids) x WHERE lower(x#>>'{}')=p_actor::text) THEN RETURN false;END IF;
 END IF;$body$;
 EXECUTE replace(definition,marker,replacement);
END $patch$;

-- ===== operations-approvals-decision-source.sql
-- only a boolean row probe runs as authenticated, with current RLS and no extra grants.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION private.operations_approval_actor_row_visible(p_actor uuid,p_company uuid,p_kind text,p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;visible boolean:=false;
 prior_claims text:=current_setting('request.jwt.claims',true);prior_sub text:=current_setting('request.jwt.claim.sub',true);
 -- PostgREST uses the JSON claims GUC; never leave an empty legacy role override
 -- that would shadow auth.role() in existing native guards on this connection.
 prior_role text:=coalesce(nullif(current_setting('request.jwt.claim.role',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role');prior_headers text:=current_setting('request.headers',true);
BEGIN
 IF p_actor IS NULL OR p_company IS NULL OR p_id IS NULL THEN RETURN false;END IF;
 tab:=CASE p_kind WHEN 'contact' THEN 'marketing_contacts' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'task' THEN 'tasks' WHEN 'invoice' THEN 'invoices' END;
 IF tab IS NULL THEN RETURN false;END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated')::text,true);
 PERFORM set_config('request.jwt.claim.sub',p_actor::text,true);PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.headers',jsonb_build_object('x-azienda-scheda',p_company)::text,true);
 EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1 AND company_id=$2)',tab) INTO visible USING p_id,p_company;
 PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
 PERFORM set_config('request.jwt.claim.role',coalesce(prior_role,''),true);PERFORM set_config('request.headers',coalesce(prior_headers,''),true);
 RETURN coalesce(visible,false);
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
 PERFORM set_config('request.jwt.claim.role',coalesce(prior_role,''),true);PERFORM set_config('request.headers',coalesce(prior_headers,''),true);
 RETURN false;
END $$;
-- In produzione authenticated non ha CREATE su private (nel laboratorio sì): il permesso serve solo
-- per il cambio di proprietà e si toglie subito, nella stessa transazione.
GRANT CREATE ON SCHEMA private TO authenticated;
ALTER FUNCTION private.operations_approval_actor_row_visible(uuid,uuid,text,uuid) OWNER TO authenticated;
REVOKE CREATE ON SCHEMA private FROM authenticated;
REVOKE ALL ON FUNCTION private.operations_approval_actor_row_visible(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.operations_approval_actor_source_visible(p_actor uuid,p_company uuid,p_snapshot jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE kind text;source_id uuid;
BEGIN
 IF p_actor IS NULL OR p_company IS NULL OR p_snapshot->>'company_id' IS DISTINCT FROM p_company::text THEN RETURN false;END IF;
 source_id:=private.commercial_uuid(p_snapshot->'source'->>'id');
 SELECT q.entity_type INTO kind FROM public.automation_queue q WHERE q.id=private.commercial_uuid(p_snapshot->>'queue_id') AND q.company_id=p_company AND q.entity_id=source_id::text AND q.flow_id=private.commercial_uuid(p_snapshot->>'flow_id');
 IF kind IS NULL OR source_id IS NULL THEN RETURN false;END IF;
 RETURN private.operations_approval_actor_row_visible(p_actor,p_company,kind,source_id);
END $$;
DO $owner$ DECLARE native_owner text;BEGIN
 SELECT pg_get_userbyid(proowner) INTO native_owner FROM pg_proc WHERE oid='private.operations_approver_allowed(uuid,uuid,jsonb)'::regprocedure;
 EXECUTE format('ALTER FUNCTION private.operations_approval_actor_source_visible(uuid,uuid,jsonb) OWNER TO %I',native_owner);
END $owner$;
REVOKE ALL ON FUNCTION private.operations_approval_actor_source_visible(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- Keep configuration-only directory eligibility separate from a real queue-bound decision.
-- Every persisted receipt carries queue_id; the shared predicate is called by decision,
-- prepare (approved receipt), claim and final verify, so revocation blocks each stage.
DO $patch$
DECLARE definition text;marker text:=' IF policy->>''mode'' IN(''manual'',''proposal'') THEN';
BEGIN
 definition:=pg_get_functiondef('private.operations_approver_allowed(uuid,uuid,jsonb)'::regprocedure);
 IF strpos(definition,'private.operations_approval_actor_source_visible')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Approver predicate changed: review source authorization placement' USING ERRCODE='55000';END IF;
 EXECUTE replace(definition,marker,E' IF p_snapshot?''queue_id'' AND NOT private.operations_approval_actor_source_visible(p_actor,p_company,p_snapshot) THEN RETURN false;END IF;\n'||marker);
END $patch$;

-- ===== operations-approvals-worker-finish.sql
-- transaction. Normalize only the empty legacy role override from the verified
-- platform JWT before invoking the unchanged native proposal update guard.
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='60s';
DO $patch$
DECLARE definition text;marker text:=E'BEGIN\n SELECT * INTO r FROM private.operations_approval_receipts';replacement text;
BEGIN
 definition:=pg_get_functiondef('public.operations_approval_finish(uuid,uuid,uuid,boolean,jsonb)'::regprocedure);
 IF strpos(definition,'Separate service finish JWT role')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Finish source changed: review platform role placement' USING ERRCODE='55000';END IF;
 replacement:=$body$BEGIN
 -- Separate service finish JWT role. RPC EXECUTE remains service_role only.
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Platform worker required' USING ERRCODE='42501';END IF;
 IF nullif(current_setting('request.jwt.claim.role',true),'') IS NULL THEN PERFORM set_config('request.jwt.claim.role','service_role',true);END IF;
 SELECT * INTO r FROM private.operations_approval_receipts$body$;
 EXECUTE replace(definition,marker,replacement);
END $patch$;
-- No additional execution privileges, no weaker native guard, no token recovery/retry.
REVOKE ALL ON FUNCTION public.operations_approval_finish(uuid,uuid,uuid,boolean,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_approval_finish(uuid,uuid,uuid,boolean,jsonb) TO service_role;

-- ===== operations-approvals-outcome-labels.sql
-- current action definition and current source ACL are still available.
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='60s';
DO $patch$
DECLARE definition text;marker text:=E' RETURN jsonb_build_object(''proposal_id'',p_receipt.proposal_id,''hash'',p_receipt.snapshot_hash,''state'',state,''expires_at'',p_receipt.expires_at,\n  ''summary'',''Azione Operations OS'',''effective_action'',NULL';replacement text;
BEGIN
 definition:=pg_get_functiondef('private.operations_approval_current_preview(private.operations_approval_receipts)'::regprocedure);
 IF strpos(definition,'Current definition outcome label')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Outcome preview changed: review minimized label placement' USING ERRCODE='55000';END IF;
 replacement:=$body$ -- Current definition outcome label; never return archived body, phone, or assignee.
 effective:=NULL;
 BEGIN
  SELECT private.operations_approval_effective_action(n.config_json) INTO effective FROM public.automation_nodes n
  WHERE n.id=private.commercial_uuid(p_receipt.snapshot->>'node_id') AND n.company_id=q.company_id AND n.flow_id=q.flow_id
  AND n.config_json=p_receipt.snapshot->'node_config';
 EXCEPTION WHEN OTHERS THEN effective:=NULL;END;
 RETURN jsonb_build_object('proposal_id',p_receipt.proposal_id,'hash',p_receipt.snapshot_hash,'state',state,'expires_at',p_receipt.expires_at,
  'summary',CASE effective->>'type' WHEN 'create_task' THEN 'Attività · '||(effective->>'title') WHEN 'send_whatsapp' THEN 'Messaggio WhatsApp Meta' ELSE 'Azione modificata o non più disponibile' END,'action_kind',effective->>'type','effective_action',NULL$body$;
 EXECUTE replace(definition,marker,replacement);
END $patch$;
