-- Reuse existing Meta/Google conversion queues. A private booking must never
-- inherit attribution or consent from an older public contact/campaign.
CREATE FUNCTION public.commercial_conversion_context(p_company_id uuid,p_entity_type text,p_entity_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE s jsonb;r private.commercial_booking_requests;a public.appointments;c public.marketing_calendars;actor uuid;
BEGIN
 s:=private.commercial_record_scope(p_company_id,p_entity_type,p_entity_id);
 IF s->>'valid'<>'true' THEN RETURN jsonb_build_object('allowed',false,'scoped',true);END IF;
 IF s->'scope'='null'::jsonb THEN RETURN jsonb_build_object('allowed',true,'scoped',false);END IF;
 SELECT b.* INTO r FROM private.commercial_booking_requests b JOIN public.appointments x ON x.id=b.appointment_id AND x.company_id=b.company_id
 WHERE b.company_id=p_company_id AND CASE p_entity_type WHEN 'appointment' THEN x.id=p_entity_id WHEN 'opportunity' THEN x.opportunity_id=p_entity_id WHEN 'contact' THEN x.contact_id=p_entity_id ELSE false END
 ORDER BY b.created_at ASC,b.id ASC LIMIT 1;
 IF NOT FOUND OR r.attribution->>'consent' IS DISTINCT FROM 'true' OR NOT private.commercial_feature_enabled(p_company_id,'crm_advanced_attribution') THEN RETURN jsonb_build_object('allowed',false,'scoped',true);END IF;
 SELECT * INTO a FROM public.appointments WHERE id=r.appointment_id AND company_id=p_company_id;
 SELECT * INTO c FROM public.marketing_calendars WHERE id=a.calendar_id AND company_id=p_company_id;
 actor:=c.created_by;
 IF c.booking_settings->>'attribution_enabled' IS DISTINCT FROM 'true' OR NOT private.commercial_actor_scope_allowed(actor,p_company_id,c.booking_pipeline_id,c.id,a.opportunity_id,'configure') THEN RETURN jsonb_build_object('allowed',false,'scoped',true);END IF;
 RETURN jsonb_build_object('allowed',true,'scoped',true,'scope',s->'scope','attribution',r.attribution,'appointment_id',a.id,'event_id','commercial-booking:'||r.appointment_id::text||CASE p_entity_type WHEN 'opportunity' THEN ':Purchase' WHEN 'contact' THEN ':Lead' ELSE ':Schedule' END,
  'value',CASE WHEN private.commercial_actor_scope_allowed(actor,p_company_id,c.booking_pipeline_id,c.id,a.opportunity_id,'view_values') THEN (SELECT private.commercial_reporting_value(o.company_id,o.id,o.value) FROM public.marketing_opportunities o WHERE o.id=a.opportunity_id AND o.company_id=p_company_id) END,
  'money_allowed',private.commercial_actor_scope_allowed(actor,p_company_id,c.booking_pipeline_id,c.id,a.opportunity_id,'view_values'));
END $$;
REVOKE ALL ON FUNCTION public.commercial_conversion_context(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_conversion_context(uuid,text,uuid) TO service_role;
CREATE FUNCTION private.commercial_conversion_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);s jsonb;
BEGIN
 s:=private.commercial_record_scope(NEW.company_id,NEW.entity_type,NEW.entity_id);
 IF s->>'valid'<>'true' THEN RAISE EXCEPTION 'Conversion source unavailable';END IF;
 -- Native appointment/contact triggers can run before a booking request exists.
 -- Persist no private conversion until its own request and consent are committed;
 -- the request trigger below then enqueues the same stable native operation.
 IF TG_OP='INSERT' AND s->'scope' IS NOT NULL AND s->'scope'<>'null'::jsonb AND public.commercial_conversion_context(NEW.company_id,NEW.entity_type,NEW.entity_id)->>'allowed' IS DISTINCT FROM 'true' THEN RETURN NULL;END IF;
 d:=d||jsonb_build_object('commercial_pipeline_id',s->'scope'->'pipeline_id','commercial_calendar_id',s->'scope'->'calendar_id','commercial_opportunity_id',s->'scope'->'opportunity_id');NEW:=jsonb_populate_record(NEW,d);RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_conversion_source() FROM PUBLIC,anon,authenticated;
DO $$ DECLARE tab text;BEGIN
 FOREACH tab IN ARRAY ARRAY['meta_crm_conversion_events','google_ads_offline_conversion_events'] LOOP
  IF to_regclass('public.'||tab) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid,ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid,ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid',tab);
  EXECUTE format('CREATE TRIGGER a0_commercial_conversion_source BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_conversion_source()',tab);
  EXECUTE format('CREATE POLICY commercial_conversion_visibility ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_row_access(company_id,to_jsonb(%I),''view_values''))',tab,tab);
 END LOOP;
END $$;
CREATE FUNCTION private.commercial_booking_conversion_enqueue() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ctx jsonb;e uuid;
BEGIN
 ctx:=public.commercial_conversion_context(NEW.company_id,'appointment',NEW.appointment_id);
 IF ctx->>'allowed'<>'true' THEN RETURN NEW;END IF;
 IF to_regprocedure('public.enqueue_meta_crm_conversion_event(uuid,text,uuid,text)') IS NOT NULL AND(NEW.attribution ?| ARRAY['fbc','fbp','meta_campaign_id','meta_ad_id'] OR lower(coalesce(NEW.attribution->>'utm_source','')) IN('facebook','instagram','meta')) THEN
  e:=public.enqueue_meta_crm_conversion_event(NEW.company_id,'appointment',NEW.appointment_id,'appointment_scheduled');
  UPDATE public.meta_crm_conversion_events SET event_id=ctx->>'event_id' WHERE id=e AND status<>'sent';
 END IF;
 IF to_regprocedure('public.enqueue_google_ads_offline_conversion_event(uuid,text,uuid,text)') IS NOT NULL AND NEW.attribution ?| ARRAY['gclid','wbraid','gbraid'] THEN
  e:=public.enqueue_google_ads_offline_conversion_event(NEW.company_id,'appointment',NEW.appointment_id,'appointment_scheduled');
  UPDATE public.google_ads_offline_conversion_events SET event_id=ctx->>'event_id' WHERE id=e AND status<>'sent';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_booking_conversion_enqueue() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER commercial_booking_conversion_enqueue AFTER INSERT ON private.commercial_booking_requests FOR EACH ROW EXECUTE FUNCTION private.commercial_booking_conversion_enqueue();
CREATE FUNCTION public.commercial_conversion_recover() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF to_regclass('public.meta_crm_conversion_events') IS NULL THEN RETURN 0;END IF;
 UPDATE public.meta_crm_conversion_events SET status='failed',last_error='Processing lease expired; retry uses the same event ID',updated_at=now() WHERE status='processing' AND updated_at<now()-interval '10 minutes' AND coalesce(attempt_count,0)<5;
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.commercial_conversion_recover() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_conversion_recover() TO service_role;
