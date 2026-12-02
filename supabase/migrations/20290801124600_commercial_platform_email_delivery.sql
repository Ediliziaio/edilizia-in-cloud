-- Platform and personal email share one durable actual-source outbox.
ALTER TABLE public.email_outbox ADD COLUMN commercial_delivery_channel text NOT NULL DEFAULT 'personal' CHECK(commercial_delivery_channel IN('personal','platform')),ADD COLUMN commercial_platform_message jsonb,ADD COLUMN commercial_email_attempt_id uuid;
ALTER TABLE public.email_delivery_log ADD COLUMN commercial_email_attempt_id uuid;
CREATE UNIQUE INDEX commercial_email_delivery_attempt_once ON public.email_delivery_log(commercial_source_outbox_id,commercial_email_attempt_id) WHERE commercial_source_outbox_id IS NOT NULL AND commercial_email_attempt_id IS NOT NULL;
CREATE FUNCTION private.commercial_platform_email_source() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.commercial_delivery_channel IS DISTINCT FROM OLD.commercial_delivery_channel THEN RAISE EXCEPTION 'Immutable email delivery channel';END IF;
 IF TG_OP='UPDATE' AND NEW.commercial_platform_message IS DISTINCT FROM OLD.commercial_platform_message THEN RAISE EXCEPTION 'Immutable platform message snapshot';END IF;
 IF NEW.commercial_delivery_channel='platform' AND((NOT private.commercial_system_writer() AND NOT private.commercial_email_reconciliation_valid(NEW.id)) OR NEW.commercial_source_queue_id IS NULL) THEN RAISE EXCEPTION 'Platform email requires internal actual queue';END IF;
 IF TG_OP='UPDATE' AND NEW.commercial_email_attempt_id IS DISTINCT FROM OLD.commercial_email_attempt_id AND NOT private.commercial_system_writer() THEN RAISE EXCEPTION 'Internal email attempt lease required';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER a000_commercial_platform_email BEFORE INSERT OR UPDATE ON public.email_outbox FOR EACH ROW EXECUTE FUNCTION private.commercial_platform_email_source();
DO $$ DECLARE b text;BEGIN
 b:=pg_get_functiondef('private.commercial_email_row_context(jsonb,uuid,boolean)'::regprocedure);
 b:=replace(b,' IF NOT(p_draft AND',' IF coalesce(p_row->>''commercial_delivery_channel'',''personal'')<>''platform'' AND NOT(p_draft AND');
 b:=replace(b,' IF p_row->>''commercial_unresolved''=''true'' THEN',' IF p_row->>''commercial_delivery_channel''=''platform'' AND queue_id IS NULL THEN RETURN jsonb_build_object(''allowed'',false);END IF;'||chr(10)||' IF p_row->>''commercial_unresolved''=''true'' THEN');EXECUTE b;
 b:=pg_get_functiondef('private.commercial_email_outbox_source()'::regprocedure);b:=replace(b,'''commercial_queue_dedup'']','''commercial_queue_dedup'',''commercial_email_attempt_id'']');EXECUTE b;
 b:=pg_get_functiondef('public.commercial_automation_email_outbox(uuid,uuid,jsonb)'::regprocedure);
 b:=replace(b,' SELECT * INTO conn FROM public.email_oauth_connections',
 ' IF p_input->>''delivery_channel''=''platform'' THEN conn.user_id:=private.commercial_flow_actor(p_company_id,q.flow_id);conn.id:=NULL;IF jsonb_typeof(p_input->''platform_message'')<>''object'' OR jsonb_array_length(coalesce(nullif(p_input->''platform_message''->''attachments'',''null''::jsonb),''[]''))>0 THEN RAISE EXCEPTION ''Invalid platform email snapshot'';END IF;ELSE SELECT * INTO conn FROM public.email_oauth_connections');
 b:=replace(b,'IF NOT FOUND THEN RAISE EXCEPTION ''Email mailbox unavailable'';END IF;','IF NOT FOUND THEN RAISE EXCEPTION ''Email mailbox unavailable'';END IF;END IF;');
 b:=replace(b,'commercial_render_fence,commercial_queue_dedup)','commercial_render_fence,commercial_queue_dedup,commercial_delivery_channel,commercial_platform_message)');
 b:=replace(b,',proof,true) RETURNING',',proof,true,CASE WHEN p_input->>''delivery_channel''=''platform'' THEN ''platform'' ELSE ''personal'' END,CASE WHEN p_input->>''delivery_channel''=''platform'' THEN (p_input->''platform_message'')||jsonb_build_object(''to'',to_jsonb(tos),''cc'',''[]''::jsonb,''subject'',coalesce(p_input->>''subject'',''''),''html'',p_input->>''body_html'',''attachments'',''[]''::jsonb) ELSE NULL END) RETURNING');EXECUTE b;
END $$;
CREATE FUNCTION public.commercial_automation_email_claim(p_company_id uuid,p_queue_id uuid,p_render_fence jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;r public.email_outbox;claimed jsonb;proof jsonb;attempt uuid;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Email execution unavailable';END IF;
 proof:=public.commercial_automation_render_fence(p_company_id,p_queue_id);IF p_render_fence IS DISTINCT FROM proof THEN RAISE EXCEPTION 'Email render proof changed';END IF;
 SELECT * INTO r FROM public.email_outbox o WHERE o.company_id=p_company_id AND o.commercial_source_queue_id=p_queue_id ORDER BY CASE WHEN o.status='sent' THEN 0 WHEN o.commercial_delivery_unknown THEN 1 WHEN o.status='sending' THEN 2 ELSE 3 END,coalesce(to_jsonb(o)->>'created_at',to_jsonb(o)->>'updated_at'),o.id LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR r.commercial_delivery_channel<>'platform' THEN RAISE EXCEPTION 'Platform outbox unavailable';END IF;
 IF r.status='sent' THEN RETURN jsonb_build_object('id',r.id,'status','sent','already_sent',true,'claimed',false,'commercial_delivery_unknown',false);END IF;
 IF q.enrollment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.automation_enrollments e WHERE e.id=q.enrollment_id AND e.company_id=p_company_id AND e.status IN('active','waiting')) THEN RAISE EXCEPTION 'Email enrollment is paused or inactive';END IF;
 IF r.commercial_render_fence IS DISTINCT FROM proof THEN RAISE EXCEPTION 'Persisted email render proof changed';END IF;
 attempt:=gen_random_uuid();UPDATE public.email_outbox SET commercial_email_attempt_id=attempt WHERE id=r.id AND company_id=p_company_id;
 claimed:=public.commercial_email_claim(p_company_id,r.id,NULL);
 -- Only this post-claim verified snapshot may leave SQL; general receipts never expose old bodies.
 RETURN jsonb_build_object('id',r.id,'status','sending','claimed',true,'already_sent',false,'commercial_delivery_unknown',false,'attempt_id',attempt,'platform_message',r.commercial_platform_message);
END $$;
CREATE FUNCTION public.commercial_automation_email_finish(p_company_id uuid,p_queue_id uuid,p_outbox_id uuid,p_outcome text,p_provider_id text,p_error text,p_attempt_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.email_outbox;
BEGIN
 SELECT * INTO r FROM public.email_outbox WHERE company_id=p_company_id AND id=p_outbox_id AND commercial_source_queue_id=p_queue_id FOR UPDATE;
 IF NOT FOUND OR r.commercial_delivery_channel<>'platform' OR r.commercial_email_attempt_id IS DISTINCT FROM p_attempt_id OR p_attempt_id IS NULL THEN RAISE EXCEPTION 'Actual email attempt required';END IF;
 IF r.status='sent' THEN RETURN jsonb_build_object('id',r.id,'status','sent','commercial_delivery_unknown',false);END IF;
 IF r.status<>'sending' OR p_outcome NOT IN('sent','failed','unknown') THEN RAISE EXCEPTION 'Invalid email completion';END IF;
 INSERT INTO public.email_delivery_log(company_id,recipient,subject,status,provider,provider_id,error_message,commercial_source_outbox_id,commercial_source_queue_id,commercial_email_attempt_id,metadata)VALUES(p_company_id,coalesce(r.to_emails[1],''),'Email automazione',p_outcome,'platform',p_provider_id,CASE WHEN p_outcome<>'sent' THEN left(coalesce(p_error,p_outcome),1000) ELSE NULL END,r.id,p_queue_id,p_attempt_id,jsonb_build_object('commercial_outcome',p_outcome)) ON CONFLICT(commercial_source_outbox_id,commercial_email_attempt_id) WHERE commercial_source_outbox_id IS NOT NULL AND commercial_email_attempt_id IS NOT NULL DO NOTHING;
 IF p_outcome='unknown' THEN RETURN public.commercial_mark_email_unknown(p_company_id,p_outbox_id);END IF;
 IF r.commercial_delivery_unknown THEN RETURN jsonb_build_object('id',r.id,'status','sending','commercial_delivery_unknown',true);END IF;
 UPDATE public.email_outbox SET status=CASE WHEN p_outcome='sent' THEN 'sent' ELSE 'failed' END,sent_at=CASE WHEN p_outcome='sent' THEN now() ELSE sent_at END,provider_message_id=CASE WHEN p_outcome='sent' THEN p_provider_id ELSE provider_message_id END,last_error=CASE WHEN p_outcome='failed' THEN left(coalesce(p_error,'Definite pre-send or provider rejection'),1000) ELSE NULL END,updated_at=now() WHERE id=r.id AND company_id=p_company_id RETURNING * INTO r;
 RETURN jsonb_build_object('id',r.id,'status',r.status,'commercial_delivery_unknown',r.commercial_delivery_unknown);
END $$;
REVOKE ALL ON FUNCTION private.commercial_platform_email_source(),public.commercial_automation_email_claim(uuid,uuid,jsonb),public.commercial_automation_email_finish(uuid,uuid,uuid,text,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_email_claim(uuid,uuid,jsonb),public.commercial_automation_email_finish(uuid,uuid,uuid,text,text,text,uuid) TO service_role;

CREATE FUNCTION public.commercial_automation_email_preflight(p_company_id uuid,p_queue_id uuid,p_outbox_id uuid,p_attempt_id uuid,p_render_fence jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;r public.email_outbox;proof jsonb;
BEGIN
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id;
 IF NOT FOUND OR(q.enrollment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.automation_enrollments e WHERE e.id=q.enrollment_id AND e.company_id=p_company_id AND e.status IN('active','waiting'))) THEN RETURN false;END IF;
 SELECT * INTO r FROM public.email_outbox WHERE id=p_outbox_id AND company_id=p_company_id AND commercial_source_queue_id=p_queue_id;
 IF NOT FOUND OR r.commercial_delivery_channel<>'platform' OR r.status<>'sending' OR r.commercial_delivery_unknown OR p_attempt_id IS NULL OR r.commercial_email_attempt_id IS DISTINCT FROM p_attempt_id THEN RETURN false;END IF;
 proof:=public.commercial_automation_render_fence(p_company_id,p_queue_id);
 IF p_render_fence IS DISTINCT FROM proof OR r.commercial_render_fence IS DISTINCT FROM proof THEN RETURN false;END IF;
 RETURN coalesce((private.commercial_email_row_context(to_jsonb(r),NULL)->>'allowed')::boolean,false);
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_email_preflight(uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_email_preflight(uuid,uuid,uuid,uuid,jsonb) TO service_role;
