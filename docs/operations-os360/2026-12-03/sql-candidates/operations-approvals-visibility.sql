-- LOCAL CANDIDATE. Current source authorization precedes every preview; no archived payload authority.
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
