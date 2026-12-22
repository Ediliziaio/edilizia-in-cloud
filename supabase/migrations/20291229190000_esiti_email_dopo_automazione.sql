set local lock_timeout = '3s';

create or replace function private.email_cambia_solo_esito(p_prima jsonb, p_dopo jsonb)
returns boolean language sql immutable set search_path = '' as $$
 select (p_prima - e.colonne) = (p_dopo - e.colonne)
 from (select array['status','updated_at','event_timestamp','delivered_at','opened_at','clicked_at',
  'bounced_at','bounce_type','complaint_at','unsubscribed_at','error_message'] as colonne) e
$$;
revoke all on function private.email_cambia_solo_esito(jsonb, jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.commercial_email_record_source() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);source jsonb;scope jsonb;company uuid;ref uuid;queue_id uuid;ids uuid[];quoted text;sender text;
BEGIN
 -- L'esito di un'email arriva quando l'automazione che l'ha spedita ha già finito: non è un
 -- nuovo invio, quindi non si ricontrolla la coda. Solo il sistema, e solo queste colonne.
 IF TG_OP='UPDATE' AND TG_TABLE_NAME IN('email_delivery_log','email_logs') AND private.commercial_system_writer()
  AND private.email_cambia_solo_esito(to_jsonb(OLD),d) THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND private.commercial_system_writer() AND (to_jsonb(OLD)-ARRAY['status','updated_at','is_read','is_starred','is_archived','is_trashed','thread_id','processing_status','ai_category','ai_priority'])=(d-ARRAY['status','updated_at','is_read','is_starred','is_archived','is_trashed','thread_id','processing_status','ai_category','ai_priority']) THEN RETURN NEW;END IF;
 company:=private.commercial_uuid(d->>'company_id');ref:=private.commercial_uuid(d->>'commercial_source_outbox_id');queue_id:=private.commercial_uuid(d->>'commercial_source_queue_id');
 IF ref IS NULL AND TG_TABLE_NAME='email_inbox' THEN
  quoted:=nullif(btrim(d->>'in_reply_to'),'');sender:=private.commercial_email_address(d->>'from_email');
  IF quoted IS NOT NULL THEN
   SELECT array_agg(o.id) INTO ids FROM public.email_outbox o WHERE o.company_id=company AND (to_jsonb(o)->>'rfc_message_id'=quoted OR(to_jsonb(o)->>'provider_message_id'=quoted AND quoted LIKE '<%>')) AND EXISTS(SELECT 1 FROM unnest(o.to_emails) a WHERE private.commercial_email_address(a)=sender);
   IF cardinality(ids)=1 THEN ref:=ids[1];ELSIF cardinality(ids)>1 THEN NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_unresolved',true));RETURN NEW;END IF;
  END IF;
 END IF;
 IF ref IS NOT NULL THEN
  SELECT to_jsonb(o) INTO source FROM public.email_outbox o WHERE o.id=ref AND o.company_id=company;
  IF source IS NULL THEN RAISE EXCEPTION 'Source email unavailable' USING ERRCODE='42501';END IF;scope:=private.commercial_message_row_scope(source);queue_id:=private.commercial_uuid(source->>'commercial_source_queue_id');
  d:=d||jsonb_build_object('commercial_source_outbox_id',ref,'commercial_source_queue_id',queue_id,'commercial_pipeline_id',scope->'pipeline_id','commercial_calendar_id',scope->'calendar_id','commercial_opportunity_id',scope->'opportunity_id','commercial_unresolved',coalesce((source->>'commercial_unresolved')::boolean,false));
 ELSIF queue_id IS NOT NULL THEN
  scope:=public.commercial_automation_queue_guard(company,queue_id);IF scope->>'allowed'<>'true' THEN RAISE EXCEPTION 'Source email execution revoked';END IF;scope:=scope->'scope';
  d:=d||jsonb_build_object('commercial_pipeline_id',scope->'pipeline_id','commercial_calendar_id',scope->'calendar_id','commercial_opportunity_id',scope->'opportunity_id');
 ELSIF TG_TABLE_NAME='email_inbox' AND coalesce(d->>'mailbox_folder','inbox')<>'sent' AND private.commercial_message_row_scope(d) IS NULL AND private.commercial_email_private_recipient(company,jsonb_build_array(d->>'from_email')) THEN
  d:=d||jsonb_build_object('commercial_unresolved',true);
 END IF;
 IF TG_TABLE_NAME='email_inbox' AND d->>'thread_id' IS NOT NULL AND ref IS NOT NULL AND EXISTS(SELECT 1 FROM public.email_threads t WHERE t.id=private.commercial_uuid(d->>'thread_id') AND t.company_id=company AND private.commercial_message_row_scope(to_jsonb(t)) IS DISTINCT FROM private.commercial_message_row_scope(d)) THEN d:=d||jsonb_build_object('thread_id',NULL);END IF;
 NEW:=jsonb_populate_record(NEW,d);RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION private.commercial_scope_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE d jsonb:=to_jsonb(NEW);old_doc jsonb;scope jsonb;company uuid;opp uuid;cal uuid;pipe uuid;derived_pipe uuid;source_company uuid;app uuid;parent jsonb;is_system boolean:=private.commercial_system_writer();
BEGIN
 -- Esito di un'email già spedita: vedi commercial_email_record_source.
 IF TG_OP='UPDATE' AND TG_TABLE_NAME IN('email_delivery_log','email_logs') AND private.commercial_system_writer()
  AND private.email_cambia_solo_esito(to_jsonb(OLD),d) THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN old_doc:=to_jsonb(OLD);END IF;
 scope:=coalesce(d->'metadata'->'_commercial_scope',d->'payload'->'_commercial_scope',d->'context_json'->'_commercial_scope',d->'context_json'->'payload'->'_commercial_scope',d->'input_json'->'payload'->'_commercial_scope',d->'trigger_data'->'payload'->'_commercial_scope',d->'config_json'->'_commercial_scope','{}');
 company:=private.commercial_uuid(d->>'company_id');
 opp:=coalesce(private.commercial_uuid(d->>'opportunity_id'),private.commercial_uuid(d->>'commercial_opportunity_id'),private.commercial_uuid(scope->>'opportunity_id'),private.commercial_uuid(d->'metadata'->>'opportunity_id'));
 cal:=coalesce(private.commercial_uuid(d->>'calendar_id'),private.commercial_uuid(scope->>'calendar_id'),private.commercial_uuid(d->>'commercial_calendar_id'));
 pipe:=coalesce(private.commercial_uuid(d->>'pipeline_id'),private.commercial_uuid(scope->>'pipeline_id'),private.commercial_uuid(d->>'commercial_pipeline_id'));
 app:=coalesce(private.commercial_uuid(d->>'appointment_id'),private.commercial_uuid(d->'metadata'->>'appointment_id'),CASE WHEN d->>'entity_type'='appointment' THEN private.commercial_uuid(d->>'entity_id') ELSE NULL END);
 IF opp IS NULL AND d->>'entity_type' IN('opportunity','marketing_opportunity') THEN opp:=private.commercial_uuid(d->>'entity_id');END IF;
 IF app IS NOT NULL THEN
  SELECT to_jsonb(a) INTO parent FROM public.appointments a WHERE a.id=app;
  IF parent IS NULL THEN RAISE EXCEPTION 'Commercial appointment unavailable' USING ERRCODE='42501';END IF;
  source_company:=(parent->>'company_id')::uuid;IF company IS NOT NULL AND source_company<>company THEN RAISE EXCEPTION 'Cross-company appointment' USING ERRCODE='42501';END IF;company:=source_company;
  opp:=coalesce(opp,private.commercial_uuid(parent->>'opportunity_id'),private.commercial_uuid(parent->>'commercial_opportunity_id'));
  cal:=coalesce(cal,private.commercial_uuid(parent->>'calendar_id'),private.commercial_uuid(parent->>'commercial_calendar_id'));
  pipe:=coalesce(pipe,private.commercial_uuid(parent->>'commercial_pipeline_id'));
 END IF;
 IF opp IS NOT NULL THEN
  SELECT o.company_id,o.pipeline_id INTO source_company,derived_pipe FROM public.marketing_opportunities o WHERE o.id=opp;
  IF NOT FOUND OR(company IS NOT NULL AND company<>source_company) THEN RAISE EXCEPTION 'Commercial opportunity unavailable' USING ERRCODE='42501';END IF;company:=source_company;
  IF pipe IS NOT NULL AND pipe IS DISTINCT FROM derived_pipe AND(TG_OP='INSERT' OR d->>'commercial_pipeline_id' IS DISTINCT FROM old_doc->>'commercial_pipeline_id') THEN RAISE EXCEPTION 'Scope does not match opportunity' USING ERRCODE='42501';END IF;
  pipe:=derived_pipe;
 END IF;
 IF cal IS NOT NULL THEN
  SELECT to_jsonb(c) INTO parent FROM public.marketing_calendars c WHERE c.id=cal;
  IF parent IS NULL OR(company IS NOT NULL AND company<>(parent->>'company_id')::uuid) THEN RAISE EXCEPTION 'Commercial calendar unavailable' USING ERRCODE='42501';END IF;company:=(parent->>'company_id')::uuid;
  derived_pipe:=private.commercial_uuid(parent->>'booking_pipeline_id');
  IF derived_pipe IS NOT NULL THEN
   IF pipe IS NOT NULL AND pipe<>derived_pipe THEN RAISE EXCEPTION 'Scope does not match calendar' USING ERRCODE='42501';END IF;pipe:=derived_pipe;
  END IF;
 END IF;
 IF pipe IS NOT NULL AND NOT private.commercial_resource_exists(company,'pipeline',pipe) THEN RAISE EXCEPTION 'Commercial pipeline unavailable' USING ERRCODE='42501';END IF;
 IF TG_OP='UPDATE' AND NOT is_system THEN
  IF(old_doc->>'commercial_pipeline_id' IS NOT NULL AND d->>'commercial_pipeline_id' IS NULL) OR(old_doc->>'commercial_calendar_id' IS NOT NULL AND d->>'commercial_calendar_id' IS NULL) OR(old_doc->>'commercial_opportunity_id' IS NOT NULL AND d->>'commercial_opportunity_id' IS NULL) THEN RAISE EXCEPTION 'Commercial scope cannot be erased' USING ERRCODE='42501';END IF;
  IF NOT private.commercial_actor_scope_allowed(auth.uid(),private.commercial_uuid(old_doc->>'company_id'),private.commercial_uuid(old_doc->>'commercial_pipeline_id'),private.commercial_uuid(old_doc->>'commercial_calendar_id'),private.commercial_uuid(old_doc->>'commercial_opportunity_id'),'edit') THEN RAISE EXCEPTION 'Commercial source scope denied' USING ERRCODE='42501';END IF;
 END IF;
 IF NOT is_system AND NOT private.commercial_actor_scope_allowed(auth.uid(),company,pipe,cal,opp,'edit') THEN RAISE EXCEPTION 'Commercial scope denied' USING ERRCODE='42501';END IF;
 NEW:=jsonb_populate_record(NEW,jsonb_build_object('company_id',company,'commercial_pipeline_id',pipe,'commercial_calendar_id',cal,'commercial_opportunity_id',opp));RETURN NEW;
END $function$;
