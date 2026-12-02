-- A commercial SMS operation stores only its source proof, recipient and payload
-- digest. The provider remains Telnyx; no second messaging engine is introduced.
CREATE TABLE private.commercial_sms_operations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,queue_id uuid NOT NULL,actor_id uuid NOT NULL,
 render_fence jsonb NOT NULL,scope jsonb,recipient text NOT NULL,body_hash text NOT NULL CHECK(body_hash~'^[0-9a-f]{64}$'),
 status text NOT NULL CHECK(status IN('processing','sent','failed','unknown')),claim_token uuid,attempts int NOT NULL DEFAULT 1,
 log_id uuid,provider_id text,adopted_legacy boolean NOT NULL DEFAULT false,last_error text,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),sent_at timestamptz,
 UNIQUE(company_id,queue_id)
);
CREATE TABLE private.commercial_sms_reconciliation_audit(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,operation_id uuid NOT NULL,actor_id uuid NOT NULL,
 outcome text NOT NULL,note text NOT NULL,previous_status text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.commercial_sms_operations,private.commercial_sms_reconciliation_audit FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.commercial_sms_receipt(p_row private.commercial_sms_operations,p_token boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$ SELECT jsonb_build_object('restricted',true,'operation_id',p_row.id,'status',p_row.status,'provider_id',p_row.provider_id,'attempts',p_row.attempts,'claim_token',CASE WHEN p_token THEN p_row.claim_token ELSE NULL END,'commercial_delivery_unknown',p_row.status IN('processing','unknown')) $$;
CREATE FUNCTION public.commercial_sms_claim(p_company_id uuid,p_queue_id uuid,p_render_fence jsonb,p_to text,p_body_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;proof jsonb;ctx jsonb;op private.commercial_sms_operations;recipient text:=private.commercial_message_digits(p_to);configured boolean;actor uuid;legacy jsonb;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SMS source unavailable' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id FOR SHARE;
 configured:=EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=p_company_id AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb);
 IF NOT configured THEN RETURN jsonb_build_object('restricted',false);END IF;
 IF q.enrollment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.automation_enrollments e WHERE e.id=q.enrollment_id AND e.company_id=p_company_id AND e.flow_id=q.flow_id AND e.status IN('active','waiting')) THEN RAISE EXCEPTION 'SMS source enrollment is paused or unavailable' USING ERRCODE='42501';END IF;
 proof:=public.commercial_automation_render_fence(p_company_id,p_queue_id);
 IF p_render_fence IS DISTINCT FROM proof OR p_body_hash IS NULL OR p_body_hash!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'SMS rendering source changed' USING ERRCODE='42501';END IF;
 ctx:=public.commercial_message_send_context(p_company_id,'sms',p_queue_id,NULL,NULL,p_to,NULL);
 IF ctx->>'allowed'<>'true' THEN RAISE EXCEPTION 'SMS recipient or source denied' USING ERRCODE='42501';END IF;
 actor:=private.commercial_flow_actor(p_company_id,q.flow_id);
 SELECT * INTO op FROM private.commercial_sms_operations WHERE company_id=p_company_id AND queue_id=p_queue_id FOR UPDATE;
 IF FOUND THEN
  IF op.status IN('sent','processing','unknown') THEN RETURN private.commercial_sms_receipt(op);END IF;
  IF op.recipient IS DISTINCT FROM recipient OR op.body_hash IS DISTINCT FROM p_body_hash OR op.render_fence IS DISTINCT FROM proof OR op.actor_id IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Existing SMS operation has another rendered payload' USING ERRCODE='42501';END IF;
  UPDATE private.commercial_sms_operations SET status='processing',claim_token=gen_random_uuid(),attempts=attempts+1,last_error=NULL,updated_at=now() WHERE id=op.id RETURNING * INTO op;
 ELSE
  -- A queue may have completed just before the tenant enabled advanced access.
  -- Reuse its actual provider receipt; never reinterpret an accepted source as
  -- a fresh operation merely because the older path had no private ledger.
  SELECT to_jsonb(l) INTO legacy FROM public.sms_logs l WHERE l.company_id=p_company_id AND l.commercial_source_queue_id=p_queue_id AND l.direction='outbound' AND nullif(coalesce(to_jsonb(l)->>'telnyx_message_id',to_jsonb(l)->>'telnyx_id'),'') IS NOT NULL ORDER BY l.id LIMIT 1;
  IF FOUND THEN
   INSERT INTO private.commercial_sms_operations(company_id,queue_id,actor_id,render_fence,scope,recipient,body_hash,status,provider_id,adopted_legacy,last_error,sent_at)
   VALUES(p_company_id,p_queue_id,actor,proof,ctx->'scope',coalesce(nullif(private.commercial_message_digits(legacy->>'to_number'),''),recipient),p_body_hash,'sent',coalesce(legacy->>'telnyx_message_id',legacy->>'telnyx_id'),true,'ADOPTED_LEGACY_RECEIPT',now()) RETURNING * INTO op;
   RETURN private.commercial_sms_receipt(op);
  END IF;
  INSERT INTO private.commercial_sms_operations(company_id,queue_id,actor_id,render_fence,scope,recipient,body_hash,status,claim_token)
  VALUES(p_company_id,p_queue_id,actor,proof,ctx->'scope',recipient,p_body_hash,'processing',gen_random_uuid()) RETURNING * INTO op;
 END IF;
 RETURN private.commercial_sms_receipt(op,true);
END $$;
CREATE FUNCTION public.commercial_sms_preflight(p_company_id uuid,p_operation_id uuid,p_token uuid,p_render_fence jsonb,p_to text,p_body_hash text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE op private.commercial_sms_operations;ctx jsonb;proof jsonb;
BEGIN
 SELECT * INTO op FROM private.commercial_sms_operations WHERE company_id=p_company_id AND id=p_operation_id;
 IF NOT FOUND OR op.status<>'processing' OR op.claim_token IS DISTINCT FROM p_token OR p_token IS NULL OR op.body_hash IS DISTINCT FROM p_body_hash OR op.recipient IS DISTINCT FROM private.commercial_message_digits(p_to) OR op.render_fence IS DISTINCT FROM p_render_fence THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM public.automation_queue q WHERE q.id=op.queue_id AND q.company_id=p_company_id AND q.enrollment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.automation_enrollments e WHERE e.id=q.enrollment_id AND e.company_id=q.company_id AND e.flow_id=q.flow_id AND e.status IN('active','waiting'))) THEN RETURN false;END IF;
 BEGIN proof:=public.commercial_automation_render_fence(p_company_id,op.queue_id);EXCEPTION WHEN OTHERS THEN RETURN false;END;
 IF proof IS DISTINCT FROM op.render_fence OR proof->>'actor_id' IS DISTINCT FROM op.actor_id::text THEN RETURN false;END IF;
 ctx:=public.commercial_message_send_context(p_company_id,'sms',op.queue_id,NULL,NULL,p_to,NULL);
 RETURN ctx->>'allowed'='true' AND ctx->'scope' IS NOT DISTINCT FROM op.scope AND EXISTS(SELECT 1 FROM public.sms_logs l WHERE l.id=op.log_id AND l.company_id=op.company_id AND l.commercial_source_queue_id=op.queue_id);
END $$;
CREATE FUNCTION public.commercial_sms_finish(p_company_id uuid,p_operation_id uuid,p_token uuid,p_outcome text,p_provider_id text DEFAULT NULL,p_error text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE op private.commercial_sms_operations;q public.automation_queue;
BEGIN
 SELECT * INTO op FROM private.commercial_sms_operations WHERE company_id=p_company_id AND id=p_operation_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SMS operation unavailable' USING ERRCODE='42501';END IF;
 IF op.status='sent' THEN IF p_token IS NULL OR op.claim_token IS DISTINCT FROM p_token THEN RAISE EXCEPTION 'SMS claim unavailable' USING ERRCODE='42501';END IF;RETURN private.commercial_sms_receipt(op);END IF;
 IF p_token IS NULL OR op.claim_token IS DISTINCT FROM p_token OR op.status NOT IN('processing','unknown') OR p_outcome NOT IN('sent','failed','unknown') THEN RAISE EXCEPTION 'SMS claim unavailable' USING ERRCODE='42501';END IF;
 IF p_outcome='sent' AND nullif(btrim(p_provider_id),'') IS NULL THEN RAISE EXCEPTION 'Provider receipt required';END IF;
 IF p_outcome='sent' AND NOT EXISTS(SELECT 1 FROM public.sms_logs l WHERE l.id=op.log_id AND l.company_id=p_company_id AND l.commercial_source_queue_id=op.queue_id) THEN RAISE EXCEPTION 'Persisted SMS conversation required';END IF;
 -- A provider receipt may arrive after access was revoked. It can only finish
 -- this immutable source-bound claim; it cannot change recipient/body/proof.
 UPDATE private.commercial_sms_operations SET status=p_outcome,provider_id=CASE WHEN p_outcome='sent' THEN left(p_provider_id,255) ELSE provider_id END,
  last_error=CASE WHEN p_outcome='sent' THEN NULL ELSE left(coalesce(p_error,p_outcome),500) END,
  sent_at=CASE WHEN p_outcome='sent' THEN now() ELSE sent_at END,updated_at=now(),claim_token=CASE WHEN p_outcome IN('unknown','sent') THEN claim_token ELSE NULL END
 WHERE id=op.id RETURNING * INTO op;
 PERFORM private.commercial_sms_update_log(op);
 IF p_outcome='unknown' THEN
  SELECT * INTO q FROM public.automation_queue WHERE id=op.queue_id AND company_id=p_company_id;
  IF FOUND AND q.enrollment_id IS NOT NULL THEN UPDATE public.automation_enrollments SET status='paused',updated_at=now() WHERE id=q.enrollment_id AND company_id=p_company_id AND status IN('active','waiting');END IF;
 END IF;
 RETURN private.commercial_sms_receipt(op);
END $$;
CREATE FUNCTION public.commercial_sms_uncertain(p_company_id uuid,p_limit int DEFAULT 50) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Actual company administrator required' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(d),'[]') INTO result FROM(SELECT jsonb_build_object('id',s.id,'recipient',s.recipient,'status',s.status,'created_at',s.created_at,'last_error',s.last_error,'attempts',s.attempts,'source_queue_id',s.queue_id) d FROM private.commercial_sms_operations s WHERE s.company_id=p_company_id AND(s.status='unknown' OR(s.status='processing' AND s.updated_at<now()-interval '15 minutes')) ORDER BY s.updated_at DESC LIMIT greatest(1,least(p_limit,50))) x;
 RETURN result;
END $$;
CREATE FUNCTION public.commercial_reconcile_sms(p_company_id uuid,p_operation_id uuid,p_outcome text,p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE op private.commercial_sms_operations;
BEGIN
 IF auth.uid() IS NULL OR NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Actual company administrator required' USING ERRCODE='42501';END IF;
 IF p_outcome NOT IN('sent','not_sent') OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'Explicit verified outcome and reconciliation note required';END IF;
 SELECT * INTO op FROM private.commercial_sms_operations WHERE id=p_operation_id AND company_id=p_company_id FOR UPDATE;
 IF NOT FOUND OR NOT(op.status='unknown' OR(op.status='processing' AND op.updated_at<now()-interval '15 minutes')) THEN RAISE EXCEPTION 'Uncertain SMS unavailable';END IF;
 INSERT INTO private.commercial_sms_reconciliation_audit(company_id,operation_id,actor_id,outcome,note,previous_status)VALUES(p_company_id,op.id,auth.uid(),p_outcome,btrim(p_note),op.status);
 UPDATE private.commercial_sms_operations SET status=CASE WHEN p_outcome='sent' THEN 'sent' ELSE 'failed' END,claim_token=NULL,last_error='OPERATOR_RECONCILED: '||p_outcome,updated_at=now(),sent_at=CASE WHEN p_outcome='sent' THEN coalesce(sent_at,now()) ELSE sent_at END WHERE id=op.id RETURNING * INTO op;
 PERFORM private.commercial_sms_update_log(op);
 -- Reconciliation records a fact; it never resumes an enrollment or bypasses a
 -- current source/actor/render fence check on any subsequent retry.
 RETURN private.commercial_sms_receipt(op);
END $$;
REVOKE ALL ON FUNCTION private.commercial_sms_receipt(private.commercial_sms_operations,boolean),public.commercial_sms_claim(uuid,uuid,jsonb,text,text),public.commercial_sms_preflight(uuid,uuid,uuid,jsonb,text,text),public.commercial_sms_finish(uuid,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_sms_claim(uuid,uuid,jsonb,text,text),public.commercial_sms_preflight(uuid,uuid,uuid,jsonb,text,text),public.commercial_sms_finish(uuid,uuid,uuid,text,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.commercial_sms_uncertain(uuid,int),public.commercial_reconcile_sms(uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_sms_uncertain(uuid,int),public.commercial_reconcile_sms(uuid,uuid,text,text) TO authenticated;

-- Persist the original conversation before any HTTP request. The digest is of
-- the exact provider JSON bytes, not PostgreSQL's differently formatted jsonb.
CREATE FUNCTION public.commercial_sms_prepare_log(p_company_id uuid,p_operation_id uuid,p_token uuid,p_provider_body text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE op private.commercial_sms_operations;payload jsonb;proof jsonb;ctx jsonb;saved_log_id uuid;
BEGIN
 SELECT * INTO op FROM private.commercial_sms_operations WHERE company_id=p_company_id AND id=p_operation_id FOR UPDATE;
 IF NOT FOUND OR op.status<>'processing' OR p_token IS NULL OR op.claim_token IS DISTINCT FROM p_token OR p_provider_body IS NULL OR encode(sha256(convert_to(p_provider_body,'UTF8')),'hex') IS DISTINCT FROM op.body_hash THEN RAISE EXCEPTION 'Actual SMS payload and claim required' USING ERRCODE='42501';END IF;
 payload:=p_provider_body::jsonb;
 IF jsonb_typeof(payload->'text') IS DISTINCT FROM 'string' OR jsonb_typeof(payload->'from') IS DISTINCT FROM 'string' OR payload->>'type' IS DISTINCT FROM 'SMS' OR nullif(payload->>'text','') IS NULL OR nullif(payload->>'from','') IS NULL OR private.commercial_message_digits(payload->>'to') IS DISTINCT FROM op.recipient THEN RAISE EXCEPTION 'Actual SMS message required' USING ERRCODE='42501';END IF;
 proof:=public.commercial_automation_render_fence(p_company_id,op.queue_id);IF proof IS DISTINCT FROM op.render_fence OR proof->>'actor_id' IS DISTINCT FROM op.actor_id::text THEN RAISE EXCEPTION 'SMS source changed before persistence' USING ERRCODE='42501';END IF;
 ctx:=public.commercial_message_send_context(p_company_id,'sms',op.queue_id,NULL,NULL,payload->>'to',NULL);
 IF ctx->>'allowed'<>'true' OR ctx->'scope' IS DISTINCT FROM op.scope THEN RAISE EXCEPTION 'SMS source unavailable' USING ERRCODE='42501';END IF;
 IF op.log_id IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM public.sms_logs l WHERE l.id=op.log_id AND l.company_id=p_company_id AND l.commercial_source_queue_id=op.queue_id AND l.body=payload->>'text' AND l.from_number=payload->>'from' AND private.commercial_message_digits(l.to_number)=op.recipient) THEN RAISE EXCEPTION 'Original SMS conversation unavailable' USING ERRCODE='42501';END IF;
  PERFORM private.commercial_sms_update_log(op);
  RETURN true;
 END IF;
 INSERT INTO public.sms_logs(company_id,contact_id,direction,from_number,to_number,body,status,commercial_source_queue_id,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
 VALUES(p_company_id,private.commercial_uuid(ctx->>'contact_id'),'outbound',payload->>'from',payload->>'to',payload->>'text','queued',op.queue_id,private.commercial_uuid(op.scope->>'pipeline_id'),private.commercial_uuid(op.scope->>'calendar_id'),private.commercial_uuid(op.scope->>'opportunity_id')) RETURNING id INTO saved_log_id;
 UPDATE private.commercial_sms_operations SET log_id=saved_log_id WHERE id=op.id;
 RETURN true;
END $$;
CREATE FUNCTION private.commercial_sms_update_log(p_op private.commercial_sms_operations) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_op.log_id IS NULL THEN RETURN;END IF;
 UPDATE public.sms_logs SET status=CASE p_op.status WHEN 'processing' THEN 'queued' ELSE p_op.status END,telnyx_message_id=CASE WHEN p_op.status='sent' THEN p_op.provider_id ELSE telnyx_message_id END,updated_at=now() WHERE id=p_op.log_id AND company_id=p_op.company_id AND commercial_source_queue_id=p_op.queue_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Original SMS conversation unavailable' USING ERRCODE='42501';END IF;
END $$;
-- Receipt-only completion remains possible after actor revocation. This branch
-- cannot modify message bytes, contact, source, tenant, or the operation binding.
DO $$ DECLARE b text;patched text;BEGIN
 b:=pg_get_functiondef('private.commercial_message_causal_guard()'::regprocedure);
 patched:=replace(b,' IF TG_OP=''UPDATE'' AND (d-ARRAY[',
 ' IF TG_OP=''UPDATE'' AND TG_TABLE_NAME=''sms_logs'' AND private.commercial_system_writer() AND (d-ARRAY[''status'',''telnyx_message_id'',''updated_at'']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY[''status'',''telnyx_message_id'',''updated_at'']) AND EXISTS(SELECT 1 FROM private.commercial_sms_operations op WHERE op.log_id=private.commercial_uuid(d->>''id'') AND op.company_id=private.commercial_uuid(d->>''company_id'') AND op.queue_id=private.commercial_uuid(d->>''commercial_source_queue_id'') AND d->>''status''=CASE op.status WHEN ''processing'' THEN ''queued'' ELSE op.status END AND d->>''telnyx_message_id'' IS NOT DISTINCT FROM op.provider_id) THEN RETURN NEW;END IF;'||chr(10)||' IF TG_OP=''UPDATE'' AND (d-ARRAY[');
 IF patched=b THEN RAISE EXCEPTION 'SMS message receipt contract changed';END IF;EXECUTE patched;
END $$;
REVOKE ALL ON FUNCTION public.commercial_sms_prepare_log(uuid,uuid,uuid,text),private.commercial_sms_update_log(private.commercial_sms_operations) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.commercial_sms_prepare_log(uuid,uuid,uuid,text) TO service_role;
