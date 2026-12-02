-- Causal channels for SMS/Meta: contact identity alone is never a private-thread grant.
CREATE FUNCTION private.commercial_message_digits(p_value text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$SELECT regexp_replace(coalesce(p_value,''),'[^0-9]','','g')$$;
CREATE FUNCTION private.commercial_message_row_scope(p_row jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN coalesce(p_row->>'commercial_pipeline_id',p_row->>'commercial_calendar_id',p_row->>'commercial_opportunity_id') IS NULL THEN NULL ELSE jsonb_build_object('pipeline_id',p_row->'commercial_pipeline_id','calendar_id',p_row->'commercial_calendar_id','opportunity_id',p_row->'commercial_opportunity_id') END
$$;
CREATE FUNCTION private.commercial_message_phone_private(p_company uuid,p_phone text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE digits text:=private.commercial_message_digits(p_phone);r jsonb;t text;found_private boolean;
BEGIN
 IF length(digits)<8 THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM public.marketing_contacts c WHERE c.company_id=p_company AND c.deleted_at IS NULL AND right(private.commercial_message_digits(c.phone),9)=right(digits,9) AND (c.commercial_pipeline_id IS NOT NULL OR c.commercial_calendar_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.marketing_opportunities o JOIN public.commercial_resource_policies p ON p.company_id=o.company_id AND p.resource_type='pipeline' AND p.resource_id=o.pipeline_id WHERE o.company_id=p_company AND o.contact_id=c.id AND o.deleted_at IS NULL))) THEN RETURN true;END IF;
 FOREACH t IN ARRAY ARRAY['whatsapp_messages','sms_logs','sms_messages'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I r WHERE r.company_id=$1 AND (right(private.commercial_message_digits(coalesce(to_jsonb(r)->>''to_phone'',to_jsonb(r)->>''to_number'')),9)=right($2,9) OR right(private.commercial_message_digits(coalesce(to_jsonb(r)->>''from_phone'',to_jsonb(r)->>''from_number'')),9)=right($2,9)) AND (private.commercial_message_row_scope(to_jsonb(r)) IS NOT NULL OR to_jsonb(r)->>''commercial_unresolved''=''true''))',t) INTO found_private USING p_company,digits;
  IF found_private THEN RETURN true;END IF;
 END LOOP;RETURN false;
END $$;
CREATE FUNCTION public.commercial_message_send_context(p_company_id uuid,p_channel text,p_queue_id uuid DEFAULT NULL,p_reply_to_id uuid DEFAULT NULL,p_contact_id uuid DEFAULT NULL,p_to text DEFAULT NULL,p_actor_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;q public.automation_queue;s jsonb;cid uuid;contact jsonb;tab text;target text:=private.commercial_message_digits(p_to);source_kind text;
BEGIN
 IF p_channel NOT IN('sms','whatsapp') OR length(target) NOT BETWEEN 8 AND 15 THEN RETURN jsonb_build_object('allowed',false);END IF;
 IF p_queue_id IS NOT NULL THEN
  IF p_actor_id IS NOT NULL THEN RETURN jsonb_build_object('allowed',false);END IF;
  s:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF s->>'allowed'<>'true' THEN RETURN jsonb_build_object('allowed',false);END IF;
  SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id;
  IF q.entity_type IN('contact','marketing_contact') THEN cid:=private.commercial_uuid(q.entity_id);
  ELSE
   tab:=CASE q.entity_type WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'invoice' THEN 'invoices' END;
   IF tab IS NOT NULL THEN EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND company_id=$2',tab) INTO r USING private.commercial_uuid(q.entity_id),p_company_id;cid:=private.commercial_uuid(r->>'contact_id');END IF;
  END IF;
  IF cid IS NULL OR(p_contact_id IS NOT NULL AND p_contact_id<>cid) THEN RETURN jsonb_build_object('allowed',false);END IF;
  SELECT to_jsonb(c) INTO contact FROM public.marketing_contacts c WHERE id=cid AND company_id=p_company_id AND deleted_at IS NULL;
  IF contact IS NULL OR target NOT IN(private.commercial_message_digits(contact->>'phone'),private.commercial_message_digits(contact->>'telefono_normalized')) THEN RETURN jsonb_build_object('allowed',false);END IF;
  RETURN jsonb_build_object('allowed',true,'scope',s->'scope','contact_id',cid);
 ELSIF p_reply_to_id IS NOT NULL THEN
  FOREACH tab IN ARRAY CASE p_channel WHEN 'whatsapp' THEN ARRAY['whatsapp_messages'] ELSE ARRAY['sms_logs','sms_messages'] END LOOP
   EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND company_id=$2',tab) INTO r USING p_reply_to_id,p_company_id;
   IF r IS NOT NULL THEN EXIT;END IF;
  END LOOP;
  IF r IS NULL OR r->>'commercial_unresolved'='true' THEN RETURN jsonb_build_object('allowed',false);END IF;
  target:=private.commercial_message_digits(p_to);
  IF target<>private.commercial_message_digits(CASE WHEN r->>'direction'='inbound' THEN coalesce(r->>'from_phone',r->>'from_number') ELSE coalesce(r->>'to_phone',r->>'to_number') END) THEN RETURN jsonb_build_object('allowed',false);END IF;
  IF p_actor_id IS NOT NULL AND NOT private.commercial_actor_row_allowed(p_actor_id,p_company_id,r,'edit') THEN RETURN jsonb_build_object('allowed',false);END IF;
  cid:=private.commercial_uuid(r->>'contact_id');IF p_contact_id IS NOT NULL AND p_contact_id IS DISTINCT FROM cid THEN RETURN jsonb_build_object('allowed',false);END IF;
  RETURN jsonb_build_object('allowed',true,'scope',private.commercial_message_row_scope(r),'contact_id',cid);
 END IF;
 IF p_contact_id IS NOT NULL THEN
  SELECT to_jsonb(c) INTO contact FROM public.marketing_contacts c WHERE id=p_contact_id AND company_id=p_company_id AND deleted_at IS NULL;
  IF contact IS NULL OR target NOT IN(private.commercial_message_digits(contact->>'phone'),private.commercial_message_digits(contact->>'telefono_normalized')) THEN RETURN jsonb_build_object('allowed',false);END IF;
  IF p_actor_id IS NOT NULL AND NOT private.commercial_actor_row_allowed(p_actor_id,p_company_id,contact,'edit') THEN RETURN jsonb_build_object('allowed',false);END IF;
 END IF;
 IF private.commercial_message_phone_private(p_company_id,target) THEN RETURN jsonb_build_object('allowed',false,'reason','thread_required');END IF;
 RETURN jsonb_build_object('allowed',true,'scope',NULL,'contact_id',p_contact_id);
END $$;
CREATE FUNCTION public.commercial_inbound_message_context(p_company_id uuid,p_channel text,p_from text,p_to text,p_reply_provider_id text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;tab text;digits text:=private.commercial_message_digits(p_from);cid uuid;scope jsonb;
BEGIN
 IF p_channel NOT IN('sms','whatsapp') OR length(digits) NOT BETWEEN 8 AND 15 THEN RAISE EXCEPTION 'Invalid channel';END IF;
 IF nullif(p_reply_provider_id,'') IS NOT NULL THEN
  FOREACH tab IN ARRAY CASE p_channel WHEN 'whatsapp' THEN ARRAY['whatsapp_messages'] ELSE ARRAY['sms_logs','sms_messages'] END LOOP
   EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE company_id=$1 AND coalesce(to_jsonb(x)->>''wa_message_id'',to_jsonb(x)->>''telnyx_message_id'',to_jsonb(x)->>''telnyx_id'')=$2 AND direction=''outbound'' LIMIT 1',tab) INTO r USING p_company_id,p_reply_provider_id;
   IF r IS NOT NULL THEN EXIT;END IF;
  END LOOP;
  IF r IS NOT NULL AND r->>'commercial_unresolved' IS DISTINCT FROM 'true' AND digits=private.commercial_message_digits(coalesce(r->>'to_phone',r->>'to_number')) AND (nullif(coalesce(r->>'from_phone',r->>'from_number'),'') IS NULL OR private.commercial_message_digits(p_to)=private.commercial_message_digits(coalesce(r->>'from_phone',r->>'from_number'))) THEN
   scope:=private.commercial_message_row_scope(r);RETURN jsonb_build_object('quarantined',false,'scope',scope,'contact_id',r->'contact_id','reply_to_id',r->'id');
  END IF;
  -- Unknown or mismatched quoted references are never downgraded to a public channel.
  RETURN jsonb_build_object('quarantined',true,'scope',NULL,'contact_id',NULL);
 END IF;
 IF private.commercial_message_phone_private(p_company_id,digits) THEN RETURN jsonb_build_object('quarantined',true,'scope',NULL,'contact_id',NULL);END IF;
 RETURN jsonb_build_object('quarantined',false,'scope',NULL,'contact_id',NULL);
END $$;
REVOKE ALL ON FUNCTION public.commercial_message_send_context(uuid,text,uuid,uuid,uuid,text,uuid),public.commercial_inbound_message_context(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_message_send_context(uuid,text,uuid,uuid,uuid,text,uuid),public.commercial_inbound_message_context(uuid,text,text,text,text) TO service_role;

CREATE FUNCTION private.commercial_message_self_allowed(p_company uuid,p_row jsonb,p_action text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT private.commercial_actor_row_allowed(auth.uid(),p_company,p_row,p_action)$$;
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['sms_logs','sms_messages','whatsapp_messages'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid,ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid,ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid,ADD COLUMN IF NOT EXISTS commercial_unresolved boolean NOT NULL DEFAULT false,ADD COLUMN commercial_source_queue_id uuid,ADD COLUMN commercial_reply_to_id uuid',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY commercial_message_causal_read ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING(private.commercial_message_self_allowed(company_id,to_jsonb(%I),''view'')) WITH CHECK(private.commercial_message_self_allowed(company_id,to_jsonb(%I),''edit''))',t,t,t);
 END LOOP;
END $$;
CREATE FUNCTION private.commercial_message_causal_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);ctx jsonb;company uuid;channel text;destination text;source_queue uuid;reply_id uuid;
BEGIN

 IF TG_OP='UPDATE' AND (d-ARRAY['status','delivery_status','updated_at','delivered_at','read_at','error','sent_at','last_error']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','delivery_status','updated_at','delivered_at','read_at','error','sent_at','last_error']) THEN RETURN NEW;END IF;
 company:=private.commercial_uuid(d->>'company_id');channel:=CASE TG_TABLE_NAME WHEN 'whatsapp_messages' THEN 'whatsapp' ELSE 'sms' END;source_queue:=private.commercial_uuid(d->>'commercial_source_queue_id');reply_id:=private.commercial_uuid(d->>'commercial_reply_to_id');
 IF d->>'direction'='outbound' AND (source_queue IS NOT NULL OR reply_id IS NOT NULL) THEN
  IF source_queue IS NOT NULL AND NOT private.commercial_system_writer() THEN RAISE EXCEPTION 'Queue source requires internal caller' USING ERRCODE='42501';END IF;
  destination:=coalesce(d->>'to_phone',d->>'to_number');ctx:=public.commercial_message_send_context(company,channel,source_queue,reply_id,private.commercial_uuid(d->>'contact_id'),destination,CASE WHEN private.commercial_system_writer() THEN NULL ELSE auth.uid() END);
  IF ctx->>'allowed'<>'true' THEN RAISE EXCEPTION 'Message source revoked' USING ERRCODE='42501';END IF;
  d:=d||jsonb_build_object('commercial_pipeline_id',ctx->'scope'->'pipeline_id','commercial_calendar_id',ctx->'scope'->'calendar_id','commercial_opportunity_id',ctx->'scope'->'opportunity_id');
 ELSIF d->>'direction'='inbound' AND reply_id IS NOT NULL THEN
  -- A provider-thread resolver supplied a persisted row reference. Derive again.
  destination:=coalesce(d->>'from_phone',d->>'from_number');ctx:=public.commercial_message_send_context(company,channel,NULL,reply_id,private.commercial_uuid(d->>'contact_id'),destination,NULL);
  IF ctx->>'allowed'<>'true' THEN d:=d||jsonb_build_object('commercial_unresolved',true);ELSE d:=d||jsonb_build_object('commercial_pipeline_id',ctx->'scope'->'pipeline_id','commercial_calendar_id',ctx->'scope'->'calendar_id','commercial_opportunity_id',ctx->'scope'->'opportunity_id','commercial_unresolved',false);END IF;
 ELSIF d->>'direction'='inbound' AND private.commercial_message_phone_private(company,coalesce(d->>'from_phone',d->>'from_number')) AND coalesce(d->>'commercial_pipeline_id',d->>'commercial_calendar_id') IS NULL THEN d:=d||jsonb_build_object('commercial_unresolved',true);
 END IF;
 NEW:=jsonb_populate_record(NEW,d);RETURN NEW;
END $$;
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['sms_logs','sms_messages','whatsapp_messages'] LOOP IF to_regclass('public.'||t) IS NOT NULL THEN EXECUTE format('CREATE TRIGGER a00_commercial_message_source BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_message_causal_guard()',t);END IF;END LOOP;
END $$;
DO $$ DECLARE f record;BEGIN FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname LIKE 'commercial_message_%' LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.signature);END LOOP;END $$;
-- RLS predicate is actor-bound, never accepts a caller-selected actor.
CREATE FUNCTION public.commercial_message_optout(p_company_id uuid,p_phone text,p_channel text DEFAULT 'whatsapp') RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 UPDATE public.marketing_contacts SET opt_out=true,optout_whatsapp=CASE WHEN p_channel='whatsapp' THEN true ELSE optout_whatsapp END,optout_sms=CASE WHEN p_channel='sms' THEN true ELSE optout_sms END,opt_out_at=now()
 WHERE company_id=p_company_id AND deleted_at IS NULL AND right(private.commercial_message_digits(phone),9)=right(private.commercial_message_digits(p_phone),9) AND length(private.commercial_message_digits(p_phone))>=8
$$;
REVOKE ALL ON FUNCTION public.commercial_message_optout(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_message_optout(uuid,text,text) TO service_role;

GRANT EXECUTE ON FUNCTION private.commercial_message_self_allowed(uuid,jsonb,text) TO authenticated;
