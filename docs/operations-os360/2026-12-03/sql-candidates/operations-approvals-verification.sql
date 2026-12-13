-- LOCAL CANDIDATE. A persisted OS claim never becomes an automatic/legacy permission when config changes.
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
