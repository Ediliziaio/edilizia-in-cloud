-- OAuth/SMTP outbox keeps the original commercial principal through delivery.
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['email_outbox','email_inbox','email_logs','email_delivery_log','email_threads'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS commercial_source_queue_id uuid,ADD COLUMN IF NOT EXISTS commercial_source_outbox_id uuid,ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid,ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid,ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid,ADD COLUMN IF NOT EXISTS commercial_unresolved boolean NOT NULL DEFAULT false',t);
 END LOOP;
 ALTER TABLE public.email_outbox ADD COLUMN commercial_manual_actor_id uuid,ADD COLUMN commercial_email_opportunity_id uuid,ADD COLUMN commercial_email_calendar_id uuid,ADD COLUMN commercial_render_fence jsonb,ADD COLUMN commercial_rendered_actor_id uuid,ADD COLUMN commercial_rendered_revision bigint;
END $$;
CREATE FUNCTION private.commercial_email_address(p_value text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$SELECT lower((regexp_match(coalesce(p_value,''),'([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]+)'))[1])$$;
CREATE FUNCTION private.commercial_email_private_recipient(p_company uuid,p_addresses jsonb) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.marketing_contacts c WHERE c.company_id=p_company AND c.deleted_at IS NULL AND nullif(lower(c.email),'') IS NOT NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(coalesce(p_addresses,'[]')) a WHERE private.commercial_email_address(a.value)=lower(c.email)) AND(c.commercial_pipeline_id IS NOT NULL OR c.commercial_calendar_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.marketing_opportunities o JOIN public.commercial_resource_policies p ON p.company_id=o.company_id AND p.resource_type='pipeline' AND p.resource_id=o.pipeline_id WHERE o.company_id=p_company AND o.contact_id=c.id AND o.deleted_at IS NULL)))
$$;
CREATE FUNCTION private.commercial_email_row_context(p_row jsonb,p_actor uuid DEFAULT NULL,p_draft boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE company uuid:=private.commercial_uuid(p_row->>'company_id');queue_id uuid:=private.commercial_uuid(p_row->>'commercial_source_queue_id');actor uuid;scope jsonb;g jsonb;conn jsonb;parent jsonb;opp uuid;cal uuid;current_scope jsonb;render_fence jsonb;revision bigint;
BEGIN
 IF p_row->>'commercial_unresolved'='true' THEN RETURN jsonb_build_object('allowed',false);END IF;
 IF p_actor IS NOT NULL AND p_actor::text IS DISTINCT FROM p_row->>'user_id' THEN RETURN jsonb_build_object('allowed',false);END IF;
 SELECT to_jsonb(c) INTO conn FROM public.email_oauth_connections c WHERE c.id=private.commercial_uuid(p_row->>'oauth_connection_id') AND c.company_id=company AND c.user_id=private.commercial_uuid(p_row->>'user_id');
 IF NOT(p_draft AND p_row->>'status'='draft' AND p_row->>'oauth_connection_id' IS NULL) AND (conn IS NULL OR coalesce(conn->>'status','active')<>'active') THEN RETURN jsonb_build_object('allowed',false);END IF;
 IF queue_id IS NOT NULL THEN
  g:=public.commercial_automation_queue_guard(company,queue_id);IF g->>'allowed'<>'true' THEN RETURN jsonb_build_object('allowed',false);END IF;scope:=g->'scope';
  SELECT private.commercial_flow_actor(company,q.flow_id) INTO actor FROM public.automation_queue q WHERE q.id=queue_id AND q.company_id=company;
  render_fence:=public.commercial_automation_render_fence(company,queue_id);IF p_row->'commercial_render_fence' IS DISTINCT FROM render_fence THEN RETURN jsonb_build_object('allowed',false,'reason','render_source_changed');END IF;
  IF private.commercial_message_row_scope(p_row) IS DISTINCT FROM scope THEN RETURN jsonb_build_object('allowed',false);END IF;
 ELSE
  actor:=coalesce(p_actor,private.commercial_uuid(p_row->>'commercial_manual_actor_id'));
  opp:=private.commercial_uuid(coalesce(p_row->>'commercial_email_opportunity_id',p_row->>'commercial_opportunity_id'));cal:=private.commercial_uuid(coalesce(p_row->>'commercial_email_calendar_id',p_row->>'commercial_calendar_id'));
  IF opp IS NOT NULL THEN current_scope:=private.commercial_record_scope(company,'opportunity',opp);SELECT to_jsonb(o) INTO parent FROM public.marketing_opportunities o WHERE o.id=opp AND o.company_id=company;IF current_scope->>'valid'<>'true' OR actor IS NULL OR NOT private.commercial_opportunity_visible(actor,company,opp) OR NOT coalesce((private.commercial_decision(actor,company,'pipeline',private.commercial_uuid(parent->>'pipeline_id'),'edit')->>'allowed')::boolean,false) THEN RETURN jsonb_build_object('allowed',false);END IF;scope:=current_scope->'scope';END IF;
  IF cal IS NOT NULL THEN
   SELECT to_jsonb(c) INTO parent FROM public.marketing_calendars c WHERE c.id=cal AND c.company_id=company;
   IF parent IS NULL OR(scope->>'pipeline_id' IS NOT NULL AND parent->>'booking_pipeline_id' IS NOT NULL AND scope->>'pipeline_id'<>parent->>'booking_pipeline_id') THEN RETURN jsonb_build_object('allowed',false);END IF;
   scope:=jsonb_build_object('pipeline_id',coalesce(scope->'pipeline_id',parent->'booking_pipeline_id'),'calendar_id',cal,'opportunity_id',opp);
  END IF;
  IF p_row->>'in_reply_to_id' IS NOT NULL THEN
   SELECT to_jsonb(m) INTO parent FROM public.email_inbox m WHERE m.id=private.commercial_uuid(p_row->>'in_reply_to_id') AND m.company_id=company;
   IF parent IS NULL OR parent->>'commercial_unresolved'='true' THEN RETURN jsonb_build_object('allowed',false);END IF;
   current_scope:=private.commercial_message_row_scope(parent);
   IF scope IS NOT NULL AND scope<>'null'::jsonb AND scope IS DISTINCT FROM current_scope THEN RETURN jsonb_build_object('allowed',false);END IF;scope:=current_scope;
   IF actor IS NULL OR NOT private.commercial_ancestor_allowed(actor,company,parent,'edit') THEN RETURN jsonb_build_object('allowed',false);END IF;
  END IF;
  IF opp IS NULL AND cal IS NULL AND p_row->>'in_reply_to_id' IS NULL AND private.commercial_email_private_recipient(company,coalesce(p_row->'to_emails','[]')) THEN RETURN jsonb_build_object('allowed',false,'reason','source_required');END IF;
  IF coalesce(p_row->>'commercial_pipeline_id',p_row->>'commercial_calendar_id') IS NOT NULL AND private.commercial_message_row_scope(p_row) IS DISTINCT FROM scope THEN RETURN jsonb_build_object('allowed',false);END IF;
  IF actor IS NULL THEN
   -- Legacy service-generated public emails retain their behavior. A scoped row never borrows mailbox-owner privilege.
   IF scope IS NOT NULL AND scope<>'null'::jsonb THEN RETURN jsonb_build_object('allowed',false);END IF;
   RETURN jsonb_build_object('allowed',true,'scope',NULL,'actor_id',NULL);
  END IF;
  IF actor::text IS DISTINCT FROM p_row->>'user_id' THEN RETURN jsonb_build_object('allowed',false);END IF;
 END IF;
 SELECT coalesce(r.revision,0) INTO revision FROM public.commercial_access_revisions r WHERE r.company_id=company;
 IF NOT p_draft AND p_row->>'commercial_rendered_actor_id' IS NOT NULL AND (p_row->>'commercial_rendered_actor_id' IS DISTINCT FROM actor::text OR coalesce((p_row->>'commercial_rendered_revision')::bigint,0)<>coalesce(revision,0)) THEN RETURN jsonb_build_object('allowed',false,'reason','render_source_changed');END IF;
 IF scope IS NOT NULL AND scope<>'null'::jsonb AND NOT private.commercial_actor_scope_allowed(private.commercial_uuid(p_row->>'user_id'),company,private.commercial_uuid(scope->>'pipeline_id'),private.commercial_uuid(scope->>'calendar_id'),private.commercial_uuid(scope->>'opportunity_id'),'view') THEN RETURN jsonb_build_object('allowed',false,'reason','mailbox_owner_excluded');END IF;
 IF p_actor IS NOT NULL AND(NOT private.commercial_ancestor_allowed(p_actor,company,p_row,'edit') OR NOT private.commercial_actor_scope_allowed(p_actor,company,private.commercial_uuid(scope->>'pipeline_id'),private.commercial_uuid(scope->>'calendar_id'),private.commercial_uuid(scope->>'opportunity_id'),'edit')) THEN RETURN jsonb_build_object('allowed',false);END IF;
 IF NOT private.commercial_member(actor,company) OR NOT private.commercial_ancestor_allowed(actor,company,p_row,'edit') OR NOT private.commercial_actor_scope_allowed(actor,company,private.commercial_uuid(scope->>'pipeline_id'),private.commercial_uuid(scope->>'calendar_id'),private.commercial_uuid(scope->>'opportunity_id'),'edit') OR(NOT private.commercial_admin(actor,company) AND EXISTS(SELECT 1 FROM public.staff_permissions sp WHERE sp.company_id=company AND sp.user_id=actor AND sp.sola_lettura)) THEN RETURN jsonb_build_object('allowed',false);END IF;
 RETURN jsonb_build_object('allowed',true,'scope',scope,'actor_id',actor);
END $$;
CREATE FUNCTION public.commercial_email_send_context(p_company_id uuid,p_outbox_id uuid,p_actor_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 SELECT to_jsonb(o) INTO r FROM public.email_outbox o WHERE o.id=p_outbox_id AND o.company_id=p_company_id;
 IF r IS NULL THEN RETURN jsonb_build_object('allowed',false);END IF;
 RETURN private.commercial_email_row_context(r,p_actor_id);
END $$;
CREATE FUNCTION public.commercial_email_claim(p_company_id uuid,p_outbox_id uuid,p_actor_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;ctx jsonb;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 SELECT to_jsonb(o) INTO r FROM public.email_outbox o WHERE o.id=p_outbox_id AND o.company_id=p_company_id FOR UPDATE;
 IF r IS NULL THEN RAISE EXCEPTION 'Email unavailable' USING ERRCODE='42501';END IF;ctx:=private.commercial_email_row_context(r,p_actor_id);
 IF ctx->>'allowed'<>'true' THEN RAISE EXCEPTION 'Email source revoked' USING ERRCODE='42501';END IF;
 IF r->>'status'='sent' THEN RETURN jsonb_build_object('already_sent',true,'outbox',r);END IF;
 IF r->>'status' NOT IN('draft','queued','failed') OR coalesce((r->>'attempts')::int,0)>=coalesce((r->>'max_attempts')::int,3) THEN RAISE EXCEPTION 'Email already sending or exhausted' USING ERRCODE='55000';END IF;
 UPDATE public.email_outbox SET status='sending',attempts=coalesce(attempts,0)+1 WHERE id=p_outbox_id AND company_id=p_company_id RETURNING to_jsonb(email_outbox) INTO r;
 RETURN jsonb_build_object('outbox',r,'scope',ctx->'scope');
END $$;
REVOKE ALL ON FUNCTION private.commercial_email_row_context(jsonb,uuid,boolean),public.commercial_email_send_context(uuid,uuid,uuid),public.commercial_email_claim(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_email_send_context(uuid,uuid,uuid),public.commercial_email_claim(uuid,uuid,uuid) TO service_role;
CREATE FUNCTION private.commercial_email_outbox_source() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);ctx jsonb;actual uuid:=auth.uid();allowed_receipt boolean;changed boolean;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.commercial_source_queue_id IS NOT NULL AND NEW.commercial_source_queue_id IS DISTINCT FROM OLD.commercial_source_queue_id THEN RAISE EXCEPTION 'Immutable email queue source';END IF;
  IF OLD.commercial_manual_actor_id IS NOT NULL AND NEW.commercial_manual_actor_id IS DISTINCT FROM OLD.commercial_manual_actor_id THEN RAISE EXCEPTION 'Immutable email manual actor';END IF;
  allowed_receipt:=(to_jsonb(OLD)-ARRAY['status','attempts','sent_at','last_error','updated_at','provider_message_id','provider_response','rfc_message_id'])=(d-ARRAY['status','attempts','sent_at','last_error','updated_at','provider_message_id','provider_response','rfc_message_id']);
  IF private.commercial_system_writer() AND allowed_receipt THEN RETURN NEW;END IF;
  IF OLD.status='sending' AND NOT allowed_receipt THEN RAISE EXCEPTION 'Cannot edit an email while sending';END IF;
 END IF;
 IF NOT private.commercial_system_writer() THEN
  IF actual IS NULL OR NEW.user_id<>actual OR NEW.commercial_source_queue_id IS NOT NULL THEN RAISE EXCEPTION 'Actual email owner required' USING ERRCODE='42501';END IF;
  NEW.commercial_manual_actor_id:=actual;d:=to_jsonb(NEW);
 ELSIF TG_OP='INSERT' AND NEW.commercial_manual_actor_id IS NOT NULL THEN RAISE EXCEPTION 'Service cannot invent manual actor';END IF;
 ctx:=private.commercial_email_row_context(d,CASE WHEN private.commercial_system_writer() THEN NULL ELSE actual END,NEW.status='draft');
 IF ctx->>'allowed'<>'true' THEN RAISE EXCEPTION 'Email source denied' USING ERRCODE='42501';END IF;
 NEW.commercial_rendered_actor_id:=private.commercial_uuid(ctx->>'actor_id');SELECT coalesce(r.revision,0) INTO NEW.commercial_rendered_revision FROM public.commercial_access_revisions r WHERE r.company_id=NEW.company_id;NEW.commercial_rendered_revision:=coalesce(NEW.commercial_rendered_revision,0);
 NEW.commercial_email_opportunity_id:=private.commercial_uuid(coalesce(d->>'commercial_email_opportunity_id',d->>'commercial_opportunity_id'));NEW.commercial_email_calendar_id:=private.commercial_uuid(coalesce(d->>'commercial_email_calendar_id',d->>'commercial_calendar_id'));
 NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_pipeline_id',ctx->'scope'->'pipeline_id','commercial_calendar_id',ctx->'scope'->'calendar_id','commercial_opportunity_id',ctx->'scope'->'opportunity_id'));RETURN NEW;
END $$;
CREATE TRIGGER a00_commercial_email_outbox_source BEFORE INSERT OR UPDATE ON public.email_outbox FOR EACH ROW EXECUTE FUNCTION private.commercial_email_outbox_source();
CREATE FUNCTION private.commercial_email_record_source() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);source jsonb;scope jsonb;company uuid;ref uuid;queue_id uuid;ids uuid[];quoted text;sender text;
BEGIN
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
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['email_inbox','email_logs','email_delivery_log'] LOOP
  IF to_regclass('public.'||t) IS NOT NULL THEN EXECUTE format('CREATE TRIGGER a00_commercial_email_record_source BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_email_record_source()',t);END IF;
 END LOOP;
END $$;
-- Threads carry the same channel as their messages; their previews cannot be a public copy of a private body.
ALTER TABLE public.email_threads ENABLE ROW LEVEL SECURITY;
CREATE POLICY commercial_email_thread_source ON public.email_threads AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(email_threads),'view')) WITH CHECK(public.commercial_ancestor_access(company_id,to_jsonb(email_threads),'edit'));
CREATE FUNCTION private.commercial_email_thread_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE thread jsonb;message_scope jsonb;
BEGIN
 IF TG_TABLE_NAME='email_inbox' AND NEW.thread_id IS NOT NULL THEN
  SELECT to_jsonb(t) INTO thread FROM public.email_threads t WHERE t.id=NEW.thread_id AND t.company_id=NEW.company_id;
  IF thread IS NULL OR private.commercial_message_row_scope(thread) IS DISTINCT FROM private.commercial_message_row_scope(to_jsonb(NEW)) OR coalesce((thread->>'commercial_unresolved')::boolean,false) IS DISTINCT FROM NEW.commercial_unresolved THEN RAISE EXCEPTION 'Email thread belongs to another commercial channel' USING ERRCODE='42501';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER zz_commercial_email_thread_source BEFORE INSERT OR UPDATE ON public.email_inbox FOR EACH ROW EXECUTE FUNCTION private.commercial_email_thread_guard();
CREATE TRIGGER commercial_email_thread_scope BEFORE INSERT OR UPDATE ON public.email_threads FOR EACH ROW EXECUTE FUNCTION private.commercial_scope_guard();
REVOKE ALL ON FUNCTION private.commercial_email_address(text),private.commercial_email_private_recipient(uuid,jsonb),private.commercial_email_outbox_source(),private.commercial_email_record_source(),private.commercial_email_thread_guard() FROM PUBLIC,anon,authenticated;
DO $$ DECLARE t public.email_threads;scopes jsonb;scope jsonb;ambiguous boolean;BEGIN
 FOR t IN SELECT * FROM public.email_threads LOOP
  SELECT coalesce(jsonb_agg(DISTINCT private.commercial_message_row_scope(to_jsonb(m))),'[]'),coalesce(bool_or(m.commercial_unresolved),false) INTO scopes,ambiguous FROM public.email_inbox m WHERE m.thread_id=t.id AND m.company_id=t.company_id;
  IF jsonb_array_length(scopes)>1 OR ambiguous THEN UPDATE public.email_threads SET commercial_unresolved=true WHERE id=t.id;
  ELSIF jsonb_array_length(scopes)=1 AND scopes->0<>'null'::jsonb THEN scope:=scopes->0;UPDATE public.email_threads SET commercial_pipeline_id=private.commercial_uuid(scope->>'pipeline_id'),commercial_calendar_id=private.commercial_uuid(scope->>'calendar_id'),commercial_opportunity_id=private.commercial_uuid(scope->>'opportunity_id') WHERE id=t.id;
  ELSIF private.commercial_email_private_recipient(t.company_id,to_jsonb(t)->'participants') THEN UPDATE public.email_threads SET commercial_unresolved=true WHERE id=t.id;END IF;
 END LOOP;
END $$;
