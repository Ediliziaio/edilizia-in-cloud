-- Editing an administrator-created flow is not a delegation of that admin's
-- financial privileges. The latest verified semantic editor is the principal.
ALTER TABLE public.automation_flows ADD COLUMN commercial_actor_id uuid;
DO $patch$ DECLARE b text;BEGIN
 b:=pg_get_functiondef('private.commercial_flow_targets(uuid,uuid)'::regprocedure);
 b:=replace(b,'ARRAY[''pipeline_id'',''stage_id'',''calendar_id'',''calendario_id'',''calendari_filtro'',''calendar_ids'',''pipeline_ids'']','ARRAY[''pipeline_id'',''pipeline_ids'',''pipeline'',''target_pipeline_id'',''stop_on_won_pipeline_id'',''id_pipeline'',''stage_id'',''target_stage_id'',''stage'',''id_fase'',''calendar_id'',''calendar_ids'',''target_calendar_id'',''calendar'',''calendario_id'',''calendari_filtro'']');
 b:=replace(b,'IF k=''stage_id'' THEN','IF k IN(''stage_id'',''target_stage_id'',''stage'',''id_fase'') THEN');
 b:=replace(b,'k IN(''pipeline_id'',''pipeline_ids'',''stage_id'')','k IN(''pipeline_id'',''pipeline_ids'',''pipeline'',''target_pipeline_id'',''stop_on_won_pipeline_id'',''id_pipeline'',''stage_id'',''target_stage_id'',''stage'',''id_fase'')');
 b:=replace(b,'k IN(''calendar_id'',''calendario_id'',''calendari_filtro'',''calendar_ids'')','k IN(''calendar_id'',''calendar_ids'',''target_calendar_id'',''calendar'',''calendario_id'',''calendari_filtro'')');
 b:=replace(b,'SELECT jsonb_build_object(''pipeline_ids'',f.config_json->''commercial_scope''->''pipeline_ids'',''calendar_ids'',f.config_json->''commercial_scope''->''calendar_ids'') FROM public.automation_flows f','SELECT to_jsonb(f) FROM public.automation_flows f');
 EXECUTE b;
END $patch$;
CREATE FUNCTION private.commercial_flow_actor(p_company uuid,p_flow uuid) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.automation_flows;targets jsonb;binding jsonb;
BEGIN
 SELECT * INTO f FROM public.automation_flows WHERE company_id=p_company AND id=p_flow;IF NOT FOUND THEN RETURN NULL;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company) AND NOT EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=p_company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb) THEN RETURN coalesce(f.created_by,f.updated_by);END IF;
 IF f.commercial_actor_id IS NOT NULL THEN RETURN f.commercial_actor_id;END IF;
 -- A preexisting generic public flow remains bounded to public data. A private target/binding needs an explicit verified review.
 binding:=coalesce(f.config_json->'commercial_scope','{}');targets:=private.commercial_flow_targets(p_company,p_flow);
 IF targets->>'overflow'='true' OR coalesce(jsonb_array_length(targets->'pipeline_ids'),0)>0 OR coalesce(jsonb_array_length(targets->'calendar_ids'),0)>0 OR coalesce(jsonb_array_length(binding->'pipeline_ids'),0)>0 OR coalesce(jsonb_array_length(binding->'calendar_ids'),0)>0 THEN RETURN NULL;END IF;
 RETURN coalesce(f.created_by,f.updated_by);
END $$;
CREATE FUNCTION private.commercial_verified_config_actor() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE headers jsonb;
BEGIN
 IF NOT private.commercial_system_writer() THEN RETURN auth.uid();END IF;
 -- Only a service-role request may carry a delegated actor. requireAuth builds
 -- this header from the verified JWT subject, ignoring any incoming actor header.
 IF current_setting('role',true)<>'service_role' THEN RETURN NULL;END IF;
 BEGIN headers:=nullif(current_setting('request.headers',true),'')::jsonb;EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;END;
 RETURN private.commercial_optional_uuid(headers->>'x-commercial-actor');
END $$;
CREATE FUNCTION private.commercial_config_targets_allowed(p_actor uuid,p_company uuid,p_config jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;item jsonb;rid uuid;pip uuid;kind text;targets jsonb;target_id uuid;target_kind text;
BEGIN
 FOREACH k IN ARRAY ARRAY['pipeline_id','pipeline_ids','pipeline','target_pipeline_id','stop_on_won_pipeline_id','id_pipeline','stage_id','target_stage_id','stage','id_fase','calendar_id','calendar_ids','target_calendar_id','calendar','calendario_id','calendari_filtro','flow_id','target_flow_id'] LOOP
  FOR item IN SELECT jsonb_path_query(coalesce(p_config,'{}'),('$.**.'||k)::jsonpath) LOOP
   IF jsonb_typeof(item)<>'array' THEN item:=jsonb_build_array(item);END IF;
   FOR rid IN SELECT private.commercial_optional_uuid(value#>>'{}') FROM jsonb_array_elements(item) WHERE private.commercial_optional_uuid(value#>>'{}') IS NOT NULL LOOP
    IF k IN('flow_id','target_flow_id') THEN
     IF NOT coalesce((private.commercial_decision(p_actor,p_company,'automation',rid,'manage_automations')->>'allowed')::boolean,false) THEN RETURN false;END IF;
     targets:=private.commercial_flow_targets(p_company,rid);IF targets->>'overflow'='true' THEN RETURN false;END IF;
     FOREACH target_kind IN ARRAY ARRAY['pipeline','calendar'] LOOP FOR target_id IN SELECT private.commercial_optional_uuid(value#>>'{}') FROM jsonb_array_elements(targets->(target_kind||'_ids')) LOOP IF NOT coalesce((private.commercial_decision(p_actor,p_company,target_kind,target_id,'manage_automations')->>'allowed')::boolean,false) THEN RETURN false;END IF;END LOOP;END LOOP;
     CONTINUE;
    END IF;
    kind:=CASE WHEN k IN('pipeline_id','pipeline_ids','pipeline','target_pipeline_id','stop_on_won_pipeline_id','id_pipeline','stage_id','target_stage_id','stage','id_fase') THEN 'pipeline' ELSE 'calendar' END;
    IF k IN('stage_id','target_stage_id','stage','id_fase') THEN SELECT s.pipeline_id INTO pip FROM public.marketing_pipeline_stages s WHERE s.id=rid AND s.company_id=p_company;ELSE pip:=rid;END IF;
    IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type=kind AND resource_id=pip) OR(kind='calendar' AND EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=pip AND c.company_id=p_company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb)) THEN
     IF NOT coalesce((private.commercial_decision(p_actor,p_company,kind,pip,'manage_automations')->>'allowed')::boolean,false) THEN RETURN false;END IF;
    END IF;
   END LOOP;
  END LOOP;
 END LOOP;RETURN true;
END $$;
CREATE FUNCTION private.commercial_flow_editor_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;old_doc jsonb;company uuid;actor uuid;fid uuid;targets jsonb;rid uuid;kind text;semantic boolean;
BEGIN
 company:=private.commercial_uuid(d->>'company_id');fid:=CASE WHEN TG_TABLE_NAME='automation_flows' THEN private.commercial_uuid(d->>'id') ELSE private.commercial_uuid(d->>'flow_id') END;
 IF TG_OP='UPDATE' THEN old_doc:=to_jsonb(OLD);END IF;
 IF TG_OP='UPDATE' AND(d->'id' IS DISTINCT FROM old_doc->'id' OR d->'company_id' IS DISTINCT FROM old_doc->'company_id' OR(TG_TABLE_NAME IN('automation_nodes','automation_connections') AND d->'flow_id' IS DISTINCT FROM old_doc->'flow_id')) THEN RAISE EXCEPTION 'Immutable workflow identity and parent' USING ERRCODE='42501';END IF;
 IF TG_OP='DELETE' AND TG_TABLE_NAME IN('automation_nodes','automation_connections') AND pg_trigger_depth()>1 AND NOT EXISTS(SELECT 1 FROM public.automation_flows f WHERE f.id=fid AND f.company_id=company) THEN RETURN OLD;END IF;
 IF TG_TABLE_NAME='automation_connections' AND TG_OP<>'DELETE' AND (NOT EXISTS(SELECT 1 FROM public.automation_nodes n WHERE n.id=private.commercial_uuid(d->>'from_node_id') AND n.flow_id=fid AND n.company_id=company) OR NOT EXISTS(SELECT 1 FROM public.automation_nodes n WHERE n.id=private.commercial_uuid(d->>'to_node_id') AND n.flow_id=fid AND n.company_id=company)) THEN RAISE EXCEPTION 'Connection nodes must belong to their actual flow';END IF;
 semantic:=TG_OP IN('INSERT','DELETE') OR CASE WHEN TG_TABLE_NAME='automation_flows' THEN (d-ARRAY['updated_at','updated_by','created_at','created_by','name','description','note','note_color','folder_id']) IS DISTINCT FROM (old_doc-ARRAY['updated_at','updated_by','created_at','created_by','name','description','note','note_color','folder_id']) ELSE d->'config_json' IS DISTINCT FROM old_doc->'config_json' OR d->'from_node_id' IS DISTINCT FROM old_doc->'from_node_id' OR d->'to_node_id' IS DISTINCT FROM old_doc->'to_node_id' OR d->'node_type' IS DISTINCT FROM old_doc->'node_type' OR d->'label' IS DISTINCT FROM old_doc->'label' END;
 IF TG_OP='UPDATE' AND TG_TABLE_NAME='automation_flows' AND d->'created_by' IS DISTINCT FROM old_doc->'created_by' AND NOT private.commercial_system_writer() THEN RAISE EXCEPTION 'Immutable flow creator';END IF;
 IF NOT semantic THEN RETURN NEW;END IF;
 actor:=private.commercial_verified_config_actor();
 IF actor IS NULL THEN
  IF current_setting('role',true)='service_role' AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb)) THEN RAISE EXCEPTION 'Verified automation editor required' USING ERRCODE='42501';END IF;
  IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb) THEN
   IF TG_TABLE_NAME='automation_flows' AND TG_OP<>'DELETE' THEN NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_actor_id',NULL));
   ELSIF TG_TABLE_NAME<>'automation_flows' THEN UPDATE public.automation_flows SET commercial_actor_id=NULL WHERE id=fid AND company_id=company;END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD;ELSE RETURN NEW;END IF;
 END IF;
 IF NOT private.commercial_member(actor,company) THEN RAISE EXCEPTION 'Automation editor unavailable' USING ERRCODE='42501';END IF;
 -- Unconfigured companies retain their existing operational rules. Configured
 -- companies additionally need the explicit resource automation action.
 IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb) THEN
  IF TG_TABLE_NAME='automation_flows' AND TG_OP='INSERT' THEN
   IF NOT private.commercial_admin(actor,company) AND NOT private.commercial_module_allowed(actor,company,'automation','manage_automations') THEN RAISE EXCEPTION 'Automation editor denied' USING ERRCODE='42501';END IF;
  ELSIF NOT coalesce((private.commercial_decision(actor,company,'automation',fid,'manage_automations')->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Automation editor denied' USING ERRCODE='42501';END IF;
  targets:=private.commercial_flow_targets(company,fid);
  IF targets->>'overflow'='true' THEN RAISE EXCEPTION 'Automation graph requires administrative review';END IF;
  FOREACH kind IN ARRAY ARRAY['pipeline','calendar'] LOOP
   FOR rid IN SELECT private.commercial_optional_uuid(value#>>'{}') FROM jsonb_array_elements(targets->(kind||'_ids')) LOOP
    IF NOT coalesce((private.commercial_decision(actor,company,kind,rid,'manage_automations')->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Automation target denied' USING ERRCODE='42501';END IF;
   END LOOP;
  END LOOP;
  IF NOT private.commercial_config_targets_allowed(actor,company,d) OR(TG_OP IN('UPDATE','DELETE') AND NOT private.commercial_config_targets_allowed(actor,company,coalesce(old_doc,to_jsonb(OLD)))) THEN RAISE EXCEPTION 'Automation target denied' USING ERRCODE='42501';END IF;
 END IF;
 IF TG_TABLE_NAME='automation_flows' THEN
  IF TG_OP='DELETE' THEN RETURN OLD;END IF;
  NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_actor_id',actor,'updated_by',actor));RETURN NEW;
 END IF;
 -- The parent update is itself guarded; all changes remain one transaction.
 UPDATE public.automation_flows SET commercial_actor_id=actor,updated_by=actor WHERE id=fid AND company_id=company;
 IF TG_OP='DELETE' THEN RETURN OLD;ELSE RETURN NEW;END IF;
END $$;
CREATE TRIGGER a00_commercial_flow_editor BEFORE INSERT OR UPDATE OR DELETE ON public.automation_flows FOR EACH ROW EXECUTE FUNCTION private.commercial_flow_editor_guard();
CREATE TRIGGER a00_commercial_flow_editor BEFORE INSERT OR UPDATE OR DELETE ON public.automation_nodes FOR EACH ROW EXECUTE FUNCTION private.commercial_flow_editor_guard();
CREATE TRIGGER a00_commercial_flow_editor BEFORE INSERT OR UPDATE OR DELETE ON public.automation_connections FOR EACH ROW EXECUTE FUNCTION private.commercial_flow_editor_guard();
-- These interfaces all resolve the same principal, including chained flows,
-- custom fields, queries, sends, queue authorization and transitions.
DO $$DECLARE f record;body text;patched text;BEGIN
 FOR f IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN('public','private') AND p.proname IN('commercial_flow_scope_allowed','commercial_automation_action_allowed','commercial_automation_payload','commercial_automation_record','commercial_automation_database_mode','commercial_database_project','commercial_automation_database','commercial_automation_write_custom_field','commercial_transition_context','commercial_transition_source','commercial_message_send_context') LOOP
  body:=pg_get_functiondef(f.sig);patched:=regexp_replace(body,'coalesce\(f\.created_by,[[:space:]]*f\.updated_by\)','private.commercial_flow_actor(f.company_id,f.id)','g');
  patched:=regexp_replace(patched,'coalesce\(created_by,[[:space:]]*updated_by\)','private.commercial_flow_actor(company_id,id)','g');
  IF f.sig::text LIKE '%commercial_database_project(%' THEN patched:=replace(patched,'RETURN public.commercial_automation_payload(p_company,q.flow_id,s,p_row);','IF p_table=''automation_flows'' THEN p_row:=p_row||jsonb_build_object(''commercial_execution_actor_id'',private.commercial_flow_actor(p_company,q.flow_id),''created_by'',private.commercial_flow_actor(p_company,q.flow_id),''updated_by'',private.commercial_flow_actor(p_company,q.flow_id));END IF;RETURN public.commercial_automation_payload(p_company,q.flow_id,s,p_row);');END IF;
  IF patched<>body THEN EXECUTE patched;END IF;
 END LOOP;
END $$;
CREATE FUNCTION private.commercial_redact_field_payload(p_value jsonb,p_names text[],p_inside boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE result jsonb;k text;item jsonb;qualified text;
BEGIN
 IF jsonb_typeof(p_value)='object' THEN
  result:='{}';FOR k,item IN SELECT key,value FROM jsonb_each(p_value) LOOP
   qualified:=regexp_replace(lower(k),'^(custom_field|custom_fields|entity_custom_fields)[.]','');
   IF (p_inside AND lower(k)=ANY(p_names)) OR(qualified<>lower(k) AND qualified=ANY(p_names)) THEN result:=result||jsonb_build_object(k,NULL);ELSE result:=result||jsonb_build_object(k,private.commercial_redact_field_payload(item,p_names,p_inside OR lower(k) IN('custom_field','custom_fields','entity_custom_fields')));END IF;
  END LOOP;RETURN result;
 ELSIF jsonb_typeof(p_value)='array' THEN SELECT coalesce(jsonb_agg(private.commercial_redact_field_payload(value,p_names,p_inside)),'[]') INTO result FROM jsonb_array_elements(p_value);RETURN result;
 ELSE RETURN p_value;END IF;
END $$;
CREATE FUNCTION private.commercial_redact_flow_fields(p_company uuid,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE f record;aliases jsonb;names text[]:='{}';item text;
BEGIN
 IF to_regclass('public.marketing_custom_fields') IS NOT NULL THEN
  FOR f IN EXECUTE 'SELECT to_jsonb(d) AS doc FROM public.marketing_custom_fields d WHERE company_id=$1' USING p_company LOOP
   IF private.commercial_database_text_field(p_company,jsonb_build_object('field_id',f.doc->>'id')) THEN CONTINUE;END IF;
   aliases:=jsonb_build_array(f.doc->>'id',f.doc->>'name',regexp_replace(lower(coalesce(f.doc->>'name','')),'[^a-z0-9]+','_','g'))||CASE WHEN jsonb_typeof(f.doc->'key_aliases')='array' THEN f.doc->'key_aliases' ELSE '[]'::jsonb END;
   FOR item IN SELECT value FROM jsonb_array_elements_text(aliases) LOOP IF nullif(item,'') IS NOT NULL THEN names:=array_append(names,lower(item));END IF;END LOOP;
  END LOOP;
 END IF;
 RETURN private.commercial_redact_field_payload(private.commercial_redact_money(p_payload),names);
END $$;
DO $$DECLARE fn regprocedure;body text;BEGIN
 fn:=to_regprocedure('public.commercial_automation_payload(uuid,uuid,jsonb,jsonb)');body:=pg_get_functiondef(fn);IF body NOT LIKE '%RETURN private.commercial_redact_money(p_payload);%' THEN RAISE EXCEPTION 'Automation payload contract changed';END IF;
 EXECUTE replace(body,'RETURN private.commercial_redact_money(p_payload);','RETURN private.commercial_redact_flow_fields(p_company_id,p_payload);');
END $$;
REVOKE ALL ON FUNCTION private.commercial_flow_actor(uuid,uuid),private.commercial_verified_config_actor(),private.commercial_config_targets_allowed(uuid,uuid,jsonb),private.commercial_flow_editor_guard(),private.commercial_redact_flow_fields(uuid,jsonb),private.commercial_redact_field_payload(jsonb,text[],boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_flow_actor(uuid,uuid) TO service_role;
CREATE FUNCTION public.commercial_automation_render_fence(p_company_id uuid,p_queue_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;f public.automation_flows;g jsonb;actor uuid;revision bigint;node jsonb;permissions jsonb:='{}';action text;s jsonb;
BEGIN
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Render source revoked' USING ERRCODE='42501';END IF;s:=g->'scope';
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id;SELECT * INTO f FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id;actor:=private.commercial_flow_actor(p_company_id,f.id);
 IF actor IS NULL OR NOT private.commercial_member(actor,p_company_id) THEN RAISE EXCEPTION 'Verified render actor required' USING ERRCODE='42501';END IF;
 SELECT coalesce(r.revision,0) INTO revision FROM public.commercial_access_revisions r WHERE r.company_id=p_company_id;
 SELECT to_jsonb(n) INTO node FROM public.automation_nodes n WHERE n.id=private.commercial_uuid(to_jsonb(q)->>'current_node_id') AND n.flow_id=f.id AND n.company_id=p_company_id;
 FOREACH action IN ARRAY ARRAY['view','view_values','edit','manage_automations','create','move','assign','export'] LOOP permissions:=permissions||jsonb_build_object(action,private.commercial_actor_scope_allowed(actor,p_company_id,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),action));END LOOP;
 RETURN jsonb_build_object('queue_id',q.id,'actor_id',actor,'revision',coalesce(revision,0),'scope',s,'definition_hash',md5(jsonb_build_object('flow',to_jsonb(f)-ARRAY['updated_at','updated_by','created_at','created_by','name','description','note','note_color','folder_id'],'version',f.version,'node',node->'config_json','type',node->'node_type')::text),'permissions_hash',md5(permissions::text));
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_render_fence(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_render_fence(uuid,uuid) TO service_role;
ALTER TABLE public.company_openwa_jobs ADD COLUMN commercial_rendered_actor_id uuid,ADD COLUMN commercial_rendered_revision bigint,ADD COLUMN commercial_render_fence jsonb;
CREATE FUNCTION private.commercial_openwa_render_source() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);source jsonb;actor uuid;scope jsonb;revision bigint;captured jsonb;configured boolean;
BEGIN
 IF TG_OP='UPDATE' AND (to_jsonb(OLD)-ARRAY['commercial_rendered_actor_id','commercial_rendered_revision','commercial_render_fence','status','updated_at','attempt_count','attempts','run_after','next_attempt_at','locked_until','locked_by','last_error','last_error_code','provider_message_id','sent_at','delivered_at','read_at','cancelled_at','cancelled_by','claimed_at','lease_until','lease_token','available_at','claim_token','claimed_until','error','finished_at'])=(d-ARRAY['commercial_rendered_actor_id','commercial_rendered_revision','commercial_render_fence','status','updated_at','attempt_count','attempts','run_after','next_attempt_at','locked_until','locked_by','last_error','last_error_code','provider_message_id','sent_at','delivered_at','read_at','cancelled_at','cancelled_by','claimed_at','lease_until','lease_token','available_at','claim_token','claimed_until','error','finished_at']) THEN NEW.commercial_rendered_actor_id:=OLD.commercial_rendered_actor_id;NEW.commercial_rendered_revision:=OLD.commercial_rendered_revision;NEW.commercial_render_fence:=OLD.commercial_render_fence;RETURN NEW;END IF;
 IF d->>'source_queue_id' IS NOT NULL THEN
  source:=public.commercial_automation_queue_guard(NEW.company_id,private.commercial_uuid(d->>'source_queue_id'));IF source->>'allowed'<>'true' THEN RAISE EXCEPTION 'Rendered source queue revoked';END IF;
  SELECT private.commercial_flow_actor(q.company_id,q.flow_id) INTO actor FROM public.automation_queue q WHERE q.id=private.commercial_uuid(d->>'source_queue_id') AND q.company_id=NEW.company_id;
  configured:=EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=NEW.company_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=NEW.company_id AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb);
  IF configured THEN captured:=coalesce(nullif(d->'commercial_render_fence','null'::jsonb),nullif(current_setting('app.commercial_expected_render_fence',true),'')::jsonb);IF captured IS DISTINCT FROM public.commercial_automation_render_fence(NEW.company_id,private.commercial_uuid(d->>'source_queue_id')) THEN RAISE EXCEPTION 'Rendered definition, principal or permissions changed';END IF;NEW.commercial_render_fence:=captured;END IF;
 ELSIF d->>'flow_id' IS NOT NULL THEN actor:=private.commercial_flow_actor(NEW.company_id,private.commercial_uuid(d->>'flow_id'));
 ELSE actor:=private.commercial_uuid(d->>'actor_id');END IF;
 IF actor IS NULL OR actor IS DISTINCT FROM private.commercial_uuid(d->>'actor_id') THEN RAISE EXCEPTION 'Rendered actor does not match verified source';END IF;
 SELECT coalesce(r.revision,0) INTO revision FROM public.commercial_access_revisions r WHERE r.company_id=NEW.company_id;
 NEW.commercial_rendered_actor_id:=actor;NEW.commercial_rendered_revision:=coalesce(revision,0);RETURN NEW;
END $$;
CREATE TRIGGER a00_commercial_render_source BEFORE INSERT OR UPDATE ON public.company_openwa_jobs FOR EACH ROW EXECUTE FUNCTION private.commercial_openwa_render_source();
ALTER FUNCTION public.commercial_openwa_context_allowed(uuid,uuid,text) RENAME TO commercial_openwa_context_allowed_base;
REVOKE ALL ON FUNCTION public.commercial_openwa_context_allowed_base(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.commercial_openwa_context_allowed(p_company_id uuid,p_id uuid,p_kind text DEFAULT 'job') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb;actor uuid;revision bigint;guard jsonb;configured boolean;
BEGIN
 IF NOT public.commercial_openwa_context_allowed_base(p_company_id,p_id,p_kind) THEN RETURN false;END IF;
 IF p_kind='job' THEN SELECT to_jsonb(j) INTO job FROM public.company_openwa_jobs j WHERE j.id=p_id AND j.company_id=p_company_id;
 ELSIF p_kind='message' THEN SELECT to_jsonb(j) INTO job FROM public.company_openwa_jobs j JOIN public.company_openwa_messages m ON m.request_id=j.id AND m.company_id=j.company_id WHERE m.id=p_id AND m.company_id=p_company_id;IF job IS NULL THEN RETURN true;END IF;
 ELSE RETURN false;END IF;
 IF job IS NULL THEN RETURN false;END IF;
 IF job->>'source_queue_id' IS NOT NULL THEN
  guard:=public.commercial_automation_queue_guard(p_company_id,private.commercial_uuid(job->>'source_queue_id'));IF guard->>'allowed'<>'true' THEN RETURN false;END IF;
  SELECT private.commercial_flow_actor(q.company_id,q.flow_id) INTO actor FROM public.automation_queue q WHERE q.id=private.commercial_uuid(job->>'source_queue_id') AND q.company_id=p_company_id;
  IF nullif(job->'commercial_render_fence','null'::jsonb) IS NOT NULL AND job->'commercial_render_fence' IS DISTINCT FROM public.commercial_automation_render_fence(p_company_id,private.commercial_uuid(job->>'source_queue_id')) THEN RETURN false;END IF;
 ELSIF job->>'flow_id' IS NOT NULL THEN actor:=private.commercial_flow_actor(p_company_id,private.commercial_uuid(job->>'flow_id'));
 ELSE actor:=private.commercial_uuid(job->>'actor_id');END IF;
 IF actor IS NULL OR actor IS DISTINCT FROM private.commercial_uuid(job->>'actor_id') THEN RETURN false;END IF;
 configured:=EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=p_company_id AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb);
 IF configured THEN
  IF job->>'source_queue_id' IS NOT NULL AND nullif(job->'commercial_render_fence','null'::jsonb) IS NULL THEN RETURN false;END IF;
  SELECT coalesce(r.revision,0) INTO revision FROM public.commercial_access_revisions r WHERE r.company_id=p_company_id;
  IF private.commercial_uuid(job->>'commercial_rendered_actor_id') IS DISTINCT FROM actor OR coalesce((job->>'commercial_rendered_revision')::bigint,-1)<>coalesce(revision,0) THEN RETURN false;END IF;
 END IF;
 RETURN private.commercial_member(actor,p_company_id);
END $$;
REVOKE ALL ON FUNCTION private.commercial_openwa_render_source(),public.commercial_openwa_context_allowed(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_openwa_context_allowed(uuid,uuid,text) TO service_role;
-- Restricted callers use this queue-bound bridge, never an unrestricted legacy RPC allowlist.
CREATE FUNCTION public.commercial_automation_openwa_enqueue(p_company_id uuid,p_queue_id uuid,p_input jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;g jsonb;actor uuid;contact_id uuid;contact jsonb;proof jsonb;prior text;result jsonb;fingerprint text;session_id uuid;media_id uuid;source_key text;purpose text;message text;start_at time;end_at time;zone text;module_ok boolean;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id FOR SHARE;
 IF NOT FOUND OR p_company_id='00000000-0000-0000-0000-000000000001'::uuid OR jsonb_typeof(p_input)<>'object' THEN RAISE EXCEPTION 'Company channel source unavailable';END IF;
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Company channel source revoked';END IF;
 proof:=public.commercial_automation_render_fence(p_company_id,p_queue_id);IF p_input->'commercial_render_fence' IS DISTINCT FROM proof THEN RAISE EXCEPTION 'Captured render proof changed';END IF;
 actor:=private.commercial_flow_actor(p_company_id,q.flow_id);
 IF actor IS NULL OR NOT private.commercial_member(actor,p_company_id) OR(NOT private.commercial_admin(actor,p_company_id) AND EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.company_id=p_company_id AND s.user_id=actor AND(s.sola_lettura OR coalesce((to_jsonb(s)->>'only_my_warehouse')::boolean,false)))) THEN RAISE EXCEPTION 'Company channel actor denied';END IF;
 IF NOT private.commercial_admin(actor,p_company_id) THEN
  IF NOT(public.has_permission_for_company(actor,'can_edit_marketing_automations',p_company_id) OR public.has_permission_for_company(actor,'can_edit_automazioni',p_company_id) OR public.has_permission_for_company(actor,'can_edit_marketing',p_company_id)) OR NOT(public.has_permission_for_company(actor,'can_edit_marketing',p_company_id) OR public.has_permission_for_company(actor,'can_edit_marketing_contacts',p_company_id) OR public.has_permission_for_company(actor,'can_edit_settings_integrations',p_company_id)) THEN RAISE EXCEPTION 'Company channel module denied';END IF;
 END IF;
 IF q.entity_type='contact' THEN contact_id:=private.commercial_uuid(q.entity_id);
 ELSIF q.entity_type='opportunity' THEN SELECT o.contact_id INTO contact_id FROM public.marketing_opportunities o WHERE o.id=private.commercial_uuid(q.entity_id) AND o.company_id=p_company_id;
 ELSIF q.entity_type='appointment' THEN SELECT a.contact_id INTO contact_id FROM public.appointments a WHERE a.id=private.commercial_uuid(q.entity_id) AND a.company_id=p_company_id;
 ELSIF g->'scope'->>'opportunity_id' IS NOT NULL THEN SELECT o.contact_id INTO contact_id FROM public.marketing_opportunities o WHERE o.id=private.commercial_uuid(g->'scope'->>'opportunity_id') AND o.company_id=p_company_id;END IF;
 IF contact_id IS NULL OR(p_input->>'contact_id' IS NOT NULL AND contact_id<>private.commercial_uuid(p_input->>'contact_id')) THEN RAISE EXCEPTION 'Company channel contact mismatch';END IF;
 SELECT to_jsonb(c) INTO contact FROM public.marketing_contacts c WHERE c.id=contact_id AND c.company_id=p_company_id;
 IF contact IS NULL OR private.commercial_database_project(p_company_id,p_queue_id,'marketing_contacts',contact,'view') IS NULL THEN RAISE EXCEPTION 'Company channel contact denied';END IF;
 session_id:=private.commercial_uuid(p_input->>'session_id');media_id:=private.commercial_uuid(p_input->>'media_id');source_key:=p_input->>'source_key';purpose:=p_input->>'purpose';message:=btrim(coalesce(p_input->>'text',''));start_at:=coalesce(nullif(p_input->>'window_start',''),'08:00')::time;end_at:=coalesce(nullif(p_input->>'window_end',''),'20:00')::time;zone:=coalesce(p_input->>'timezone','Europe/Rome');
 IF session_id IS NULL OR length(coalesce(source_key,'')) NOT BETWEEN 1 AND 255 OR purpose NOT IN('marketing','transactional') OR(message='' AND media_id IS NULL) OR length(message)>(CASE WHEN media_id IS NULL THEN 4096 ELSE 1024 END) OR zone NOT IN('Europe/Rome','UTC') OR start_at=end_at THEN RAISE EXCEPTION 'Invalid company channel message';END IF;
 fingerprint:=md5(jsonb_build_object('company',p_company_id,'queue',p_queue_id,'actor',actor,'contact',contact_id,'session',session_id,'media',media_id,'text',message,'purpose',purpose,'start',start_at,'end',end_at,'timezone',zone)::text);
 prior:=current_setting('app.commercial_expected_render_fence',true);PERFORM set_config('app.commercial_expected_render_fence',proof::text,true);
 -- Existing engine remains authoritative for access feature, live session,
 -- suppression, marketing consent, immutable media and idempotent source keys.
 SELECT public.company_openwa_enqueue_job(p_company_id,session_id,contact_id,actor,source_key,fingerprint,purpose,message,start_at,end_at,zone,q.flow_id,private.commercial_uuid(to_jsonb(q)->>'enrollment_id'),q.id,media_id) INTO result;
 PERFORM set_config('app.commercial_expected_render_fence',coalesce(prior,''),true);RETURN result;
EXCEPTION WHEN OTHERS THEN PERFORM set_config('app.commercial_expected_render_fence',coalesce(prior,''),true);RAISE;
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_openwa_enqueue(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_openwa_enqueue(uuid,uuid,jsonb) TO service_role;
