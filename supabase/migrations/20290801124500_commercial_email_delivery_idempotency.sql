CREATE TABLE private.commercial_email_reconciliation_audit(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,outbox_id uuid NOT NULL,actor_id uuid NOT NULL,outcome text NOT NULL,note text NOT NULL,transaction_id bigint NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION private.commercial_email_reconciliation_valid(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT EXISTS(SELECT 1 FROM private.commercial_email_reconciliation_audit a WHERE a.outbox_id=p_id AND a.transaction_id=txid_current() AND a.actor_id=auth.uid() AND private.commercial_admin(auth.uid(),a.company_id)) $$;
REVOKE ALL ON FUNCTION private.commercial_email_reconciliation_valid(uuid) FROM PUBLIC,anon,authenticated;
-- One stable outbox per advanced source queue; legacy public writers retain their semantics.
ALTER TABLE public.email_outbox ADD COLUMN commercial_queue_dedup boolean NOT NULL DEFAULT false,ADD COLUMN commercial_delivery_unknown boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX commercial_email_queue_once ON public.email_outbox(company_id,commercial_source_queue_id) WHERE commercial_queue_dedup AND commercial_source_queue_id IS NOT NULL;
CREATE FUNCTION private.commercial_email_delivery_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.commercial_delivery_unknown AND NOT NEW.commercial_delivery_unknown AND NOT private.commercial_email_reconciliation_valid(OLD.id) THEN RAISE EXCEPTION 'Delivery outcome requires explicit operator reconciliation';END IF;
 IF TG_OP='UPDATE' AND NEW.commercial_queue_dedup IS DISTINCT FROM OLD.commercial_queue_dedup THEN RAISE EXCEPTION 'Immutable queue deduplication';END IF;
 IF NOT private.commercial_system_writer() AND NOT private.commercial_email_reconciliation_valid(NEW.id) AND NEW.commercial_delivery_unknown IS DISTINCT FROM (CASE WHEN TG_OP='INSERT' THEN false ELSE OLD.commercial_delivery_unknown END) THEN RAISE EXCEPTION 'Provider outcome is server maintained';END IF;
 IF NEW.commercial_delivery_unknown THEN NEW.status:='sending';END IF;
 IF TG_OP='INSERT' THEN NEW.commercial_queue_dedup:=NEW.commercial_source_queue_id IS NOT NULL AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=NEW.company_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=NEW.company_id AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb));END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER a000_commercial_email_delivery BEFORE INSERT OR UPDATE ON public.email_outbox FOR EACH ROW EXECUTE FUNCTION private.commercial_email_delivery_guard();
DO $$ DECLARE b text;BEGIN
 b:=pg_get_functiondef('private.commercial_email_outbox_source()'::regprocedure);b:=replace(b,'BEGIN'||chr(10)||' IF TG_OP=''UPDATE'' THEN','BEGIN'||chr(10)||' IF TG_OP=''UPDATE'' AND private.commercial_email_reconciliation_valid(NEW.id) THEN RETURN NEW;END IF;'||chr(10)||' IF TG_OP=''UPDATE'' THEN');b:=replace(b,'''rfc_message_id'']','''rfc_message_id'',''commercial_delivery_unknown'',''commercial_queue_dedup'']');EXECUTE b;
 b:=pg_get_functiondef('private.commercial_email_row_context(jsonb,uuid,boolean)'::regprocedure);b:=replace(b,'scope:=g->''scope'';','scope:=g->''scope'';IF scope->>''pipeline_id'' IS NULL AND scope->>''calendar_id'' IS NULL AND scope->>''opportunity_id'' IS NULL THEN scope:=NULL;END IF;');b:=replace(b,' SELECT coalesce(r.revision,0) INTO revision FROM public.commercial_access_revisions r WHERE r.company_id=company;',
 ' IF (scope IS NOT NULL AND scope<>''null''::jsonb) AND private.commercial_actor_scope_allowed(actor,company,private.commercial_uuid(scope->>''pipeline_id''),private.commercial_uuid(scope->>''calendar_id''),private.commercial_uuid(scope->>''opportunity_id''),''view_values'') AND NOT private.commercial_actor_scope_allowed(private.commercial_uuid(p_row->>''user_id''),company,private.commercial_uuid(scope->>''pipeline_id''),private.commercial_uuid(scope->>''calendar_id''),private.commercial_uuid(scope->>''opportunity_id''),''view_values'') THEN RETURN jsonb_build_object(''allowed'',false,''reason'',''mailbox_financial_access_mismatch'');END IF;'||chr(10)||
 ' IF ((scope IS NOT NULL AND scope<>''null''::jsonb) OR p_row->>''commercial_queue_dedup''=''true'') AND jsonb_array_length(coalesce(nullif(p_row->''attachments'',''null''::jsonb),''[]''))>0 THEN RETURN jsonb_build_object(''allowed'',false,''reason'',''scoped_attachment_provenance_required'');END IF;'||chr(10)||
 ' SELECT coalesce(r.revision,0) INTO revision FROM public.commercial_access_revisions r WHERE r.company_id=company;');EXECUTE b;
 b:=pg_get_functiondef('public.commercial_email_send_context(uuid,uuid,uuid)'::regprocedure);b:=replace(b,'RETURN private.commercial_email_row_context(r,p_actor_id);','RETURN private.commercial_email_row_context(r,p_actor_id)||jsonb_build_object(''advanced'',EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=p_company_id AND c.booking_settings IS NOT NULL AND c.booking_settings<>''null''::jsonb));');EXECUTE b;
 b:=pg_get_functiondef('public.commercial_email_claim(uuid,uuid,uuid)'::regprocedure);b:=replace(b,'ctx:=private.commercial_email_row_context(r,p_actor_id);','IF r->>''commercial_delivery_unknown''=''true'' THEN RAISE EXCEPTION ''Email delivery outcome unknown; reconciliation required'' USING ERRCODE=''55000'';END IF;ctx:=private.commercial_email_row_context(r,p_actor_id);');EXECUTE b;
END $$;
CREATE FUNCTION public.commercial_automation_email_outbox(p_company_id uuid,p_queue_id uuid,p_input jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;g jsonb;proof jsonb;conn public.email_oauth_connections;contact_id uuid;recipient text;existing public.email_outbox;result jsonb;tos text[];cc text[];
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id FOR UPDATE;
 IF NOT FOUND OR jsonb_typeof(p_input)<>'object' THEN RAISE EXCEPTION 'Email execution unavailable';END IF;
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Email source revoked' USING ERRCODE='42501';END IF;
 proof:=public.commercial_automation_render_fence(p_company_id,p_queue_id);IF p_input->'commercial_render_fence' IS DISTINCT FROM proof THEN RAISE EXCEPTION 'Email render proof changed' USING ERRCODE='42501';END IF;
 SELECT * INTO existing FROM public.email_outbox o WHERE o.company_id=p_company_id AND o.commercial_source_queue_id=p_queue_id ORDER BY CASE WHEN o.status='sent' THEN 0 WHEN o.commercial_delivery_unknown THEN 1 WHEN o.status='sending' THEN 2 ELSE 3 END,coalesce(to_jsonb(o)->>'created_at',to_jsonb(o)->>'updated_at'),o.id LIMIT 1;
 IF FOUND THEN
 IF NOT existing.commercial_queue_dedup AND existing.status='failed' AND coalesce(existing.attempts,0)>0 THEN UPDATE public.email_outbox SET commercial_delivery_unknown=true,status='sending',last_error='LEGACY_DELIVERY_UNCERTAIN: explicit reconciliation required',updated_at=now() WHERE id=existing.id AND company_id=p_company_id RETURNING * INTO existing;END IF;
 RETURN jsonb_build_object('id',existing.id,'status',existing.status,'commercial_delivery_unknown',existing.commercial_delivery_unknown,'attempts',existing.attempts,'provider_message_id',existing.provider_message_id);END IF;
 SELECT * INTO conn FROM public.email_oauth_connections WHERE id=private.commercial_uuid(p_input->>'oauth_connection_id') AND company_id=p_company_id AND status='active';IF NOT FOUND THEN RAISE EXCEPTION 'Email mailbox unavailable';END IF;
 IF q.entity_type='contact' THEN contact_id:=private.commercial_uuid(q.entity_id);
 ELSIF q.entity_type='opportunity' THEN SELECT o.contact_id INTO contact_id FROM public.marketing_opportunities o WHERE o.id=private.commercial_uuid(q.entity_id) AND o.company_id=p_company_id;
 ELSIF q.entity_type='appointment' THEN SELECT a.contact_id INTO contact_id FROM public.appointments a WHERE a.id=private.commercial_uuid(q.entity_id) AND a.company_id=p_company_id;
 ELSIF g->'scope'->>'opportunity_id' IS NOT NULL THEN SELECT o.contact_id INTO contact_id FROM public.marketing_opportunities o WHERE o.id=private.commercial_uuid(g->'scope'->>'opportunity_id') AND o.company_id=p_company_id;END IF;
 SELECT lower(c.email) INTO recipient FROM public.marketing_contacts c WHERE c.id=contact_id AND c.company_id=p_company_id AND c.deleted_at IS NULL;
 SELECT coalesce(array_agg(value),'{}') INTO tos FROM jsonb_array_elements_text(coalesce(p_input->'to_emails','[]'));
 SELECT coalesce(array_agg(value),'{}') INTO cc FROM jsonb_array_elements_text(coalesce(p_input->'cc_emails','[]'));
 IF jsonb_array_length(coalesce(nullif(p_input->'attachments','null'::jsonb),'[]'))>0 THEN RAISE EXCEPTION 'Advanced email attachments require source-bound provenance';END IF;
 IF recipient IS NULL OR cardinality(tos)<>1 OR private.commercial_email_address(tos[1])<>recipient OR cardinality(cc)>0 OR jsonb_array_length(coalesce(p_input->'bcc_emails','[]'))>0 THEN RAISE EXCEPTION 'Email recipient must match execution contact';END IF;
 INSERT INTO public.email_outbox(company_id,user_id,oauth_connection_id,to_emails,cc_emails,subject,body_html,body_text,from_name,attachments,status,commercial_source_queue_id,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id,commercial_render_fence,commercial_queue_dedup)
 VALUES(p_company_id,conn.user_id,conn.id,tos,'{}',coalesce(p_input->>'subject',''),p_input->>'body_html',p_input->>'body_text',p_input->>'from_name',coalesce(p_input->'attachments','[]'),'queued',p_queue_id,private.commercial_uuid(g->'scope'->>'pipeline_id'),private.commercial_uuid(g->'scope'->>'calendar_id'),private.commercial_uuid(g->'scope'->>'opportunity_id'),proof,true) RETURNING to_jsonb(email_outbox) INTO result;
 RETURN jsonb_build_object('id',result->'id','status',result->'status','commercial_delivery_unknown',result->'commercial_delivery_unknown','attempts',result->'attempts','provider_message_id',result->'provider_message_id');
END $$;
REVOKE ALL ON FUNCTION private.commercial_email_delivery_guard(),public.commercial_automation_email_outbox(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_email_outbox(uuid,uuid,jsonb) TO service_role;

CREATE FUNCTION public.commercial_email_uncertain(p_company_id uuid,p_limit int DEFAULT 50) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Actual company administrator required' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(d),'[]') INTO result FROM(SELECT jsonb_build_object('id',o.id,'to_emails',o.to_emails,'subject',o.subject,'status',o.status,'created_at',to_jsonb(o)->'created_at','last_error',o.last_error,'commercial_delivery_unknown',true) d FROM public.email_outbox o WHERE o.company_id=p_company_id AND(o.commercial_delivery_unknown OR(o.status='sending' AND o.updated_at<now()-interval '15 minutes')) ORDER BY o.updated_at DESC LIMIT greatest(1,least(p_limit,50))) x;
 RETURN result;
END $$;
CREATE FUNCTION public.commercial_reconcile_email(p_company_id uuid,p_outbox_id uuid,p_outcome text,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.email_outbox;
BEGIN
 IF auth.uid() IS NULL OR NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Actual company administrator required' USING ERRCODE='42501';END IF;
 IF p_outcome NOT IN('sent','not_sent') OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'Explicit verified outcome and reconciliation note required';END IF;
 SELECT * INTO r FROM public.email_outbox WHERE id=p_outbox_id AND company_id=p_company_id FOR UPDATE;
 IF NOT FOUND OR NOT(r.commercial_delivery_unknown OR(r.status='sending' AND r.updated_at<now()-interval '15 minutes')) THEN RAISE EXCEPTION 'Uncertain delivery unavailable';END IF;
 INSERT INTO private.commercial_email_reconciliation_audit(company_id,outbox_id,actor_id,outcome,note,transaction_id)VALUES(p_company_id,r.id,auth.uid(),p_outcome,btrim(p_note),txid_current());
 UPDATE public.email_outbox SET commercial_delivery_unknown=false,status=CASE WHEN p_outcome='sent' THEN 'sent' ELSE 'failed' END,sent_at=CASE WHEN p_outcome='sent' THEN coalesce(sent_at,now()) ELSE sent_at END,last_error='OPERATOR_RECONCILED: '||p_outcome||' - '||btrim(p_note),updated_at=now() WHERE id=r.id AND company_id=p_company_id RETURNING * INTO r;
 RETURN jsonb_build_object('id',r.id,'status',r.status,'commercial_delivery_unknown',r.commercial_delivery_unknown);
END $$;
REVOKE ALL ON FUNCTION public.commercial_email_uncertain(uuid,int),public.commercial_reconcile_email(uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_email_uncertain(uuid,int),public.commercial_reconcile_email(uuid,uuid,text,text) TO authenticated;

CREATE FUNCTION public.commercial_mark_email_unknown(p_company_id uuid,p_outbox_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.email_outbox;q public.automation_queue;
BEGIN
 SELECT * INTO r FROM public.email_outbox WHERE company_id=p_company_id AND id=p_outbox_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Email unavailable';END IF;
 IF r.status='sent' THEN RETURN jsonb_build_object('id',r.id,'status','sent','commercial_delivery_unknown',false);END IF;
 UPDATE public.email_outbox SET commercial_delivery_unknown=true,status='sending',last_error='DELIVERY_UNKNOWN: explicit operator reconciliation required',updated_at=now() WHERE id=r.id AND company_id=p_company_id;
 SELECT * INTO q FROM public.automation_queue WHERE id=r.commercial_source_queue_id AND company_id=p_company_id;
 IF FOUND AND q.enrollment_id IS NOT NULL THEN UPDATE public.automation_enrollments SET status='paused',updated_at=now() WHERE id=q.enrollment_id AND company_id=p_company_id AND status IN('active','waiting');END IF;
 RETURN jsonb_build_object('id',r.id,'status','sending','commercial_delivery_unknown',true);
END $$;
REVOKE ALL ON FUNCTION public.commercial_mark_email_unknown(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_mark_email_unknown(uuid,uuid) TO service_role;
