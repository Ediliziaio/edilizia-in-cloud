-- Generated via supabase migration new, then moved after existing 2029 migrations.
-- Commercial reporting only: no invoice/payment/accounting amounts are modified.
CREATE FUNCTION private.commercial_reporting_value(p_company uuid,p_opportunity uuid,p_raw numeric) RETURNS numeric
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE amount numeric;pipeline uuid;
BEGIN
 IF p_raw IS NOT NULL THEN RETURN p_raw;END IF;
 SELECT o.pipeline_id,s.value INTO pipeline,amount FROM public.marketing_opportunities o JOIN public.commercial_opportunity_values s ON s.opportunity_id=o.id AND s.company_id=o.company_id WHERE o.id=p_opportunity AND o.company_id=p_company;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF private.commercial_system_writer() OR private.commercial_admin(auth.uid(),p_company) THEN RETURN amount;END IF;
 IF private.commercial_opportunity_visible(auth.uid(),p_company,p_opportunity) AND coalesce((private.commercial_decision(auth.uid(),p_company,'pipeline',pipeline,'view_values')->>'allowed')::boolean,false) THEN RETURN amount;END IF;
 RETURN NULL;
END $$;
CREATE FUNCTION private.commercial_assert_legacy_report(p_company uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company) AND NOT private.commercial_system_writer() AND NOT private.commercial_admin(auth.uid(),p_company) THEN RAISE EXCEPTION 'Use the authorized commercial channel report for configured resources' USING ERRCODE='42501';END IF;
END $$;
-- Keep all existing report signatures, semantics and grants. Resolve the satellite
-- at the base relation, preserving derived CTE aliases and enabling company filters
-- to use their existing indexes. Refuse an unexpected function body, rather than
-- silently claiming protection. Optional functions are absent in minimal fixtures.
DO $$DECLARE signature text;fn regprocedure;body text;patched text;columns_sql text;source_sql text;guard_company text;BEGIN
 SELECT string_agg(CASE WHEN a.attname='value' THEN 'private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value' ELSE format('commercial_raw.%I',a.attname) END,',' ORDER BY a.attnum) INTO columns_sql FROM pg_attribute a WHERE a.attrelid='public.marketing_opportunities'::regclass AND a.attnum>0 AND NOT a.attisdropped;
 source_sql:='(SELECT '||columns_sql||' FROM public.marketing_opportunities commercial_raw)';
 FOREACH signature IN ARRAY ARRAY['get_metric(text,jsonb,text,text)','get_marketing_dashboard_stats(uuid,timestamptz,timestamptz,uuid[],text[],uuid)','marketing_da_fare(uuid,uuid[],uuid)','mkt_calcola_metriche(date)','admin_cliente_marketing_scheda(uuid,date,date)','admin_cliente_marketing_canali(uuid,date,date)','admin_cliente_marketing_inserzioni(uuid,date,date,text)','admin_cliente_marketing_origini(uuid,date,date)','mkt_rapporto_mattino(date)','silvio_tool_get_pipeline_forecast(uuid,integer)','admin_clienti_marketing_riepilogo(date,date,date)'] LOOP
  fn:=to_regprocedure('public.'||signature);IF fn IS NULL THEN CONTINUE;END IF;body:=pg_get_functiondef(fn);
  IF body NOT ILIKE '%marketing_opportunities%' OR body LIKE '%__COMMERCIAL_SOURCE__%' OR body LIKE '%commercial_reporting_value%' THEN RAISE EXCEPTION 'Unexpected or already patched reporting body: %',signature;END IF;
  -- Bare sources end at newline; aliased sources retain the original alias.
  patched:=regexp_replace(body,'\m(FROM|JOIN)([[:space:]]+)(public\.)?marketing_opportunities\M([[:blank:]]*)(\n|$)','\1\2__COMMERCIAL_SOURCE__ AS marketing_opportunities\5','gi');
  patched:=regexp_replace(patched,'\m(FROM|JOIN)([[:space:]]+)(public\.)?marketing_opportunities\M','\1\2__COMMERCIAL_SOURCE__','gi');
  IF patched=body THEN RAISE EXCEPTION 'Reporting source replacement failed: %',signature;END IF;
  patched:=replace(patched,'__COMMERCIAL_SOURCE__',source_sql);
  guard_company:=CASE WHEN signature LIKE 'get_metric(%' THEN 'public.get_my_company_id()' WHEN signature LIKE 'get_marketing_dashboard_stats(%' OR signature LIKE 'marketing_da_fare(%' THEN 'p_company_id' ELSE NULL END;
  IF guard_company IS NOT NULL THEN
   IF patched !~* '\mBEGIN\M' THEN RAISE EXCEPTION 'Expected plpgsql body: %',signature;END IF;
   patched:=regexp_replace(patched,'\mBEGIN\M','BEGIN PERFORM private.commercial_assert_legacy_report('||guard_company||');','i');
  END IF;
  EXECUTE patched;
 END LOOP;
END $$;

CREATE TABLE private.commercial_booking_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,calendar_id uuid NOT NULL REFERENCES public.marketing_calendars(id) ON DELETE CASCADE,event text NOT NULL CHECK(event IN('calendar_opened','booking_started')),created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX commercial_booking_events_period ON private.commercial_booking_events(company_id,created_at,calendar_id,event);
ALTER TABLE private.commercial_booking_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_booking_events FROM PUBLIC,anon,authenticated;
GRANT ALL ON private.commercial_booking_events TO service_role;
CREATE POLICY service_only ON private.commercial_booking_events TO service_role USING(true) WITH CHECK(true);
CREATE FUNCTION public.commercial_record_booking_event(p_calendar uuid,p_event text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.marketing_calendars;
BEGIN
 IF p_event IS NULL OR p_event NOT IN('calendar_opened','booking_started') THEN RAISE EXCEPTION 'Invalid booking event';END IF;
 SELECT * INTO c FROM public.marketing_calendars WHERE id=p_calendar AND is_active AND booking_settings->>'published'='true';
 IF NOT FOUND OR NOT private.commercial_feature_enabled(c.company_id,'crm_channel_analytics') OR NOT private.commercial_feature_enabled(c.company_id,'crm_public_calendars') THEN RETURN;END IF;
 INSERT INTO private.commercial_booking_events(company_id,calendar_id,event) VALUES(c.company_id,c.id,p_event);
END $$;
ALTER TABLE private.commercial_booking_collisions ADD COLUMN canonical_opportunity_id uuid REFERENCES public.marketing_opportunities(id) ON DELETE SET NULL;
CREATE FUNCTION public.commercial_booking_collision_list(p_company_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.created_at DESC),'[]') INTO result FROM private.commercial_booking_collisions c WHERE company_id=p_company_id;RETURN result;
END $$;
CREATE FUNCTION public.commercial_booking_collision_resolve(p_company_id uuid,p_collision_id uuid,p_resolution text,p_canonical_opportunity_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c private.commercial_booking_collisions;candidate uuid;members uuid[];
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';END IF;
 IF p_resolution IS NULL OR p_resolution NOT IN('separate','consolidated') THEN RAISE EXCEPTION 'Invalid collision resolution';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('commercial-consolidation:'||p_company_id::text,0));
 SELECT * INTO c FROM private.commercial_booking_collisions WHERE id=p_collision_id AND company_id=p_company_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Collision unavailable' USING ERRCODE='42501';END IF;
 members:=array_append(c.other_opportunity_ids,c.opportunity_id);
 IF p_resolution='consolidated' THEN
  IF p_canonical_opportunity_id IS NULL OR NOT(p_canonical_opportunity_id=ANY(members)) THEN RAISE EXCEPTION 'Canonical opportunity must belong to this collision';END IF;
  FOREACH candidate IN ARRAY members LOOP
   IF NOT EXISTS(SELECT 1 FROM public.marketing_opportunities o WHERE o.id=candidate AND o.company_id=p_company_id AND o.contact_id=c.contact_id AND o.deleted_at IS NULL) THEN RAISE EXCEPTION 'Collision has an unavailable opportunity';END IF;
  END LOOP;
  -- A resource cannot participate in two conflicting reporting groups.
  IF EXISTS(SELECT 1 FROM private.commercial_booking_collisions x WHERE x.company_id=p_company_id AND x.id<>c.id AND x.status='consolidated' AND array_append(x.other_opportunity_ids,x.opportunity_id)&&members AND x.canonical_opportunity_id IS DISTINCT FROM p_canonical_opportunity_id) THEN RAISE EXCEPTION 'Conflicting consolidation group';END IF;
 END IF;
 UPDATE private.commercial_booking_collisions SET status=p_resolution,canonical_opportunity_id=CASE WHEN p_resolution='consolidated' THEN p_canonical_opportunity_id ELSE NULL END,resolved_at=now() WHERE id=c.id RETURNING * INTO c;
 INSERT INTO public.commercial_resource_audit(company_id,resource_type,resource_id,actor_id,before_config,after_config) VALUES(p_company_id,'pipeline',(SELECT pipeline_id FROM public.marketing_opportunities WHERE id=c.opportunity_id),auth.uid(),jsonb_build_object('collision_id',c.id),jsonb_build_object('status',c.status,'canonical_opportunity_id',c.canonical_opportunity_id));
 RETURN to_jsonb(c);
END $$;
CREATE FUNCTION private.commercial_reporting_canonical(p_company uuid,p_opportunity uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT canonical_opportunity_id FROM private.commercial_booking_collisions WHERE company_id=p_company AND status='consolidated' AND p_opportunity=ANY(array_append(other_opportunity_ids,opportunity_id)) ORDER BY resolved_at DESC LIMIT 1),p_opportunity)
$$;
CREATE FUNCTION private.commercial_reporting_quote_root(p_company uuid,p_quote uuid) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE cursor_id uuid:=p_quote;parent_id uuid;seen uuid[]:='{}';depth integer;
BEGIN
 FOR depth IN 1..100 LOOP
  IF cursor_id=ANY(seen) THEN RETURN NULL;END IF;seen:=array_append(seen,cursor_id);
  SELECT parent_quote_id INTO parent_id FROM public.quotes WHERE id=cursor_id AND company_id=p_company;
  IF NOT FOUND THEN RETURN NULL;END IF;
  IF parent_id IS NULL THEN RETURN cursor_id;END IF;cursor_id:=parent_id;
 END LOOP;RETURN NULL;
END $$;
CREATE FUNCTION public.commercial_channel_report(p_company_id uuid,p_from timestamptz,p_to timestamptz,p_filters jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;k text;pipeline_ids uuid[];calendar_ids uuid[];sede_ids uuid[];operator_ids uuid[];campaign_ids text[];source_filter text;
BEGIN
 IF NOT public.commercial_can_access(p_company_id,'report',p_company_id,'view_stats') OR NOT private.commercial_feature_enabled(p_company_id,'crm_channel_analytics') THEN RAISE EXCEPTION 'Commercial reporting unavailable' USING ERRCODE='42501';END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from>=p_to OR p_to-p_from>interval '5 years' OR p_filters IS NULL OR jsonb_typeof(p_filters)<>'object' THEN RAISE EXCEPTION 'Invalid reporting period or filters';END IF;
 FOR k IN SELECT jsonb_object_keys(p_filters) LOOP
  IF k NOT IN('pipeline_ids','calendar_ids','sede_ids','operator_ids','campaign_ids','source') THEN RAISE EXCEPTION 'Unknown reporting filter';END IF;
  IF k<>'source' AND(jsonb_typeof(p_filters->k)<>'array' OR jsonb_array_length(p_filters->k)>500) THEN RAISE EXCEPTION 'Invalid reporting filter';END IF;
 END LOOP;
 SELECT array_agg(value::uuid) INTO pipeline_ids FROM jsonb_array_elements_text(p_filters->'pipeline_ids');
 SELECT array_agg(value::uuid) INTO calendar_ids FROM jsonb_array_elements_text(p_filters->'calendar_ids');
 SELECT array_agg(value::uuid) INTO sede_ids FROM jsonb_array_elements_text(p_filters->'sede_ids');
 SELECT array_agg(value::uuid) INTO operator_ids FROM jsonb_array_elements_text(p_filters->'operator_ids');
 SELECT array_agg(value) INTO campaign_ids FROM jsonb_array_elements_text(p_filters->'campaign_ids');
 source_filter:=nullif(btrim(p_filters->>'source'),'');
 IF EXISTS(SELECT 1 FROM unnest(calendar_ids) x WHERE NOT public.commercial_can_access(p_company_id,'calendar',x,'view_stats')) OR EXISTS(SELECT 1 FROM unnest(pipeline_ids) x WHERE NOT public.commercial_can_access(p_company_id,'pipeline',x,'view_stats')) THEN RAISE EXCEPTION 'Reporting filter unavailable' USING ERRCODE='42501';END IF;
 WITH eligible AS MATERIALIZED(
  SELECT o.id,o.company_id,o.pipeline_id,o.status,o.created_at,
   CASE WHEN o.source='prenotazione_autonoma' OR EXISTS(SELECT 1 FROM private.commercial_booking_requests r JOIN public.appointments a ON a.id=r.appointment_id WHERE a.opportunity_id=o.id AND a.company_id=o.company_id AND public.commercial_row_access(p_company_id,to_jsonb(a)) AND public.commercial_can_access(p_company_id,'calendar',a.calendar_id,'view_stats')) THEN 'self_booking' ELSE 'traditional' END AS channel,
   o.pipeline_id IS NULL OR public.commercial_can_access(p_company_id,'pipeline',o.pipeline_id,'view_values') AS money_allowed,
   private.commercial_reporting_value(o.company_id,o.id,o.value) AS amount
  FROM public.marketing_opportunities o
  WHERE o.company_id=p_company_id AND o.deleted_at IS NULL AND o.created_at>=p_from AND o.created_at<p_to
   AND private.commercial_opportunity_visible(auth.uid(),p_company_id,o.id)
   AND(o.pipeline_id IS NULL OR public.commercial_can_access(p_company_id,'pipeline',o.pipeline_id,'view_stats'))
   AND private.commercial_reporting_canonical(p_company_id,o.id)=o.id
   AND(pipeline_ids IS NULL OR o.pipeline_id=ANY(pipeline_ids))
   AND(operator_ids IS NULL OR o.assigned_to=ANY(operator_ids) OR o.call_center_id=ANY(operator_ids))
   AND(source_filter IS NULL OR o.source=source_filter)
   AND(campaign_ids IS NULL OR o.meta_campaign_id::text=ANY(campaign_ids) OR o.google_campaign_id::text=ANY(campaign_ids))
   AND(calendar_ids IS NULL OR EXISTS(SELECT 1 FROM public.appointments a WHERE a.company_id=p_company_id AND a.opportunity_id=o.id AND a.calendar_id=ANY(calendar_ids) AND public.commercial_row_access(p_company_id,to_jsonb(a)) AND public.commercial_can_access(p_company_id,'calendar',a.calendar_id,'view_stats')))
   AND(sede_ids IS NULL OR EXISTS(SELECT 1 FROM public.appointments a JOIN public.marketing_calendars c ON c.id=a.calendar_id AND c.company_id=a.company_id WHERE a.company_id=p_company_id AND a.opportunity_id=o.id AND c.booking_sede_id=ANY(sede_ids) AND public.commercial_row_access(p_company_id,to_jsonb(a)) AND public.commercial_can_access(p_company_id,'calendar',c.id,'view_stats')))
 ),app_counts AS(
  SELECT e.channel,
   count(DISTINCT a.id) FILTER(WHERE coalesce(a.status,'confermato') NOT IN('annullato','annullata','cancelled','canceled','cancellato')) AS confirmed,
   count(DISTINCT a.id) FILTER(WHERE a.status IN('annullato','annullata','cancelled','canceled','cancellato')) AS cancelled,
   count(DISTINCT a.id) FILTER(WHERE a.is_completed OR a.status IN('completato','completed','show','presentato','presentato_pos','presentato_neg')) AS attended,
   count(DISTINCT a.id) FILTER(WHERE a.status IN('no_show','no-show','non_presentato','non_presentato_pos','non_presentato_neg')) AS no_show
  FROM eligible e JOIN public.appointments a ON a.company_id=p_company_id AND private.commercial_reporting_canonical(p_company_id,a.opportunity_id)=e.id
  WHERE NOT coalesce(a.is_blocked_slot,false) AND public.commercial_row_access(p_company_id,to_jsonb(a))
   AND(a.calendar_id IS NULL OR public.commercial_can_access(p_company_id,'calendar',a.calendar_id,'view_stats'))
   AND(calendar_ids IS NULL OR a.calendar_id=ANY(calendar_ids))
  GROUP BY e.channel
 ),quote_counts AS(
  SELECT e.channel,count(DISTINCT private.commercial_reporting_quote_root(p_company_id,q.id)) AS quotes
  FROM eligible e JOIN public.quotes q ON q.company_id=p_company_id AND private.commercial_reporting_canonical(p_company_id,q.opportunity_id)=e.id
  WHERE q.deleted_at IS NULL AND q.created_at<p_to AND public.commercial_row_access(p_company_id,to_jsonb(q)) AND e.money_allowed
  GROUP BY e.channel
 ),metrics AS(
  SELECT channel,count(*) AS opportunities,count(*) FILTER(WHERE status='won') AS sales,bool_and(money_allowed) AS money_allowed,
   sum(coalesce(amount,0)) AS pipeline_value,sum(coalesce(amount,0)) FILTER(WHERE status='won') AS revenue FROM eligible GROUP BY channel
 ),events AS(
  SELECT count(*) FILTER(WHERE b.event='calendar_opened') AS opened,count(*) FILTER(WHERE b.event='booking_started') AS started
  FROM private.commercial_booking_events b JOIN public.marketing_calendars c ON c.id=b.calendar_id AND c.company_id=b.company_id
  WHERE b.company_id=p_company_id AND b.created_at>=p_from AND b.created_at<p_to
   AND public.commercial_can_access(p_company_id,'calendar',c.id,'view_stats')
   AND(c.booking_pipeline_id IS NULL OR(public.commercial_can_access(p_company_id,'pipeline',c.booking_pipeline_id,'view_opportunities') AND public.commercial_can_access(p_company_id,'pipeline',c.booking_pipeline_id,'view_stats')))
   AND(calendar_ids IS NULL OR c.id=ANY(calendar_ids)) AND(sede_ids IS NULL OR c.booking_sede_id=ANY(sede_ids)) AND(pipeline_ids IS NULL OR c.booking_pipeline_id=ANY(pipeline_ids))
   -- Unattributed anonymous counters cannot safely answer finer attribution filters.
   AND source_filter IS NULL AND operator_ids IS NULL AND campaign_ids IS NULL
 ),rows AS(
  SELECT ch.channel,coalesce(m.opportunities,0) opportunities,coalesce(m.sales,0) sales,
   coalesce(a.confirmed,0) appointments_confirmed,coalesce(a.cancelled,0) appointments_cancelled,coalesce(a.attended,0) attended,coalesce(a.no_show,0) no_show,
   CASE WHEN coalesce(m.money_allowed,true) THEN coalesce(q.quotes,0) END quotes,
   CASE WHEN coalesce(m.money_allowed,true) THEN coalesce(m.pipeline_value,0) END pipeline_value,
   CASE WHEN coalesce(m.money_allowed,true) THEN coalesce(m.revenue,0) END revenue,
   CASE WHEN coalesce(m.money_allowed,true) AND m.sales>0 THEN round(coalesce(m.revenue,0)/m.sales,2) END average_ticket,
   CASE WHEN m.opportunities>0 THEN round(m.sales::numeric/m.opportunities,4) END conversion_rate,
   CASE WHEN a.attended+a.no_show>0 THEN round(a.attended::numeric/(a.attended+a.no_show),4) END show_rate,
   CASE WHEN ch.channel='self_booking' AND source_filter IS NULL AND operator_ids IS NULL AND campaign_ids IS NULL THEN ev.opened END calendars_opened,
   CASE WHEN ch.channel='self_booking' AND source_filter IS NULL AND operator_ids IS NULL AND campaign_ids IS NULL THEN ev.started END bookings_started,
   CASE WHEN ch.channel='self_booking' THEN coalesce(m.opportunities,0) END bookings_completed,
   CASE WHEN ch.channel='self_booking' AND ev.started>0 AND source_filter IS NULL AND operator_ids IS NULL AND campaign_ids IS NULL THEN round(m.opportunities::numeric/ev.started,4) END completion_rate,
   NULL::numeric landing_visitors,NULL::numeric ad_spend,NULL::numeric cost_per_appointment,NULL::numeric customer_acquisition_cost,NULL::numeric roas,NULL::numeric call_center_cost,NULL::numeric commercial_cost,NULL::numeric commercial_margin
  FROM(VALUES('traditional'),('self_booking')) ch(channel) LEFT JOIN metrics m USING(channel) LEFT JOIN app_counts a USING(channel) LEFT JOIN quote_counts q USING(channel) CROSS JOIN events ev
 ) SELECT jsonb_build_object('period_basis','opportunity_created_at','revenue_basis','won_opportunities','channels',(SELECT jsonb_agg(to_jsonb(r)) FROM rows r),
 'totals',jsonb_build_object('opportunities',sum(opportunities),'sales',sum(sales),'quotes',CASE WHEN bool_and(quotes IS NOT NULL) THEN sum(quotes) END,'appointments_confirmed',sum(appointments_confirmed),'appointments_cancelled',sum(appointments_cancelled),'attended',sum(attended),'no_show',sum(no_show),'pipeline_value',CASE WHEN bool_and(pipeline_value IS NOT NULL) THEN sum(pipeline_value) END,'revenue',CASE WHEN bool_and(revenue IS NOT NULL) THEN sum(revenue) END),
 'unavailable',jsonb_build_array('landing_visitors','ad_spend','cost_per_appointment','customer_acquisition_cost','roas','call_center_cost','commercial_cost','commercial_margin')) INTO result FROM rows;
 RETURN result;
END $$;
DO $$DECLARE f record;BEGIN
 FOR f IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname LIKE 'commercial_reporting_%' OR(n.nspname='private' AND p.proname='commercial_assert_legacy_report') LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig);EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.sig);END LOOP;
 FOR f IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN('commercial_channel_report','commercial_booking_collision_list','commercial_booking_collision_resolve','commercial_record_booking_event') LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig);IF f.sig::text LIKE '%commercial_record_booking_event(%' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.sig);ELSE EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated,service_role',f.sig);END IF;END LOOP;
END $$;
