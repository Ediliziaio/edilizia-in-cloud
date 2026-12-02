-- Queue-bound database operations. No actor, grant, or scope is accepted from a node.
CREATE FUNCTION private.commercial_database_table(p_table text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_table=ANY(ARRAY['marketing_contacts','marketing_opportunities','marketing_pipelines','marketing_pipeline_stages','marketing_calendars','appointments','quotes','orders','invoices','surveys','marketing_documents','tasks','marketing_contact_notes','marketing_opportunity_notes','marketing_contact_activities','marketing_opportunity_stage_history','marketing_contact_field_values','marketing_opportunity_field_values','entity_custom_field_values','contact_messages','email_inbox','email_outbox','email_logs','email_delivery_log','sms_logs','sms_messages','whatsapp_messages','company_openwa_jobs','company_openwa_messages','notifications','lifecycle_notifications','automation_flows','automation_nodes','automation_connections','automation_queue','automation_enrollments','automation_execution_log','flow_execution_runs']) OR EXISTS(SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=p_table AND c.column_name=ANY(ARRAY['quote_id','order_id','invoice_id','task_id','survey_id','document_id','quote_section_id','survey_section_id']))
$$;
CREATE FUNCTION public.commercial_automation_database_mode(p_company_id uuid,p_queue_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE g jsonb;restricted boolean;tables jsonb;actor uuid;
BEGIN
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Commercial execution denied' USING ERRCODE='42501';END IF;
 SELECT coalesce(f.created_by,f.updated_by) INTO actor FROM public.automation_flows f JOIN public.automation_queue q ON q.flow_id=f.id AND q.company_id=f.company_id WHERE q.id=p_queue_id AND q.company_id=p_company_id;IF NOT private.commercial_member(actor,p_company_id) THEN RAISE EXCEPTION 'Automation author unavailable' USING ERRCODE='42501';END IF;
 SELECT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars WHERE company_id=p_company_id AND booking_settings IS NOT NULL AND booking_settings<>'null'::jsonb) INTO restricted;
 SELECT coalesce(jsonb_agg(t.table_name),'[]') INTO tables FROM information_schema.tables t WHERE t.table_schema='public' AND t.table_type='BASE TABLE' AND private.commercial_database_table(t.table_name);
 RETURN jsonb_build_object('restricted',restricted,'tables',tables,'flow_id',(SELECT flow_id FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id),'scope',g->'scope');
END $$;
CREATE FUNCTION private.commercial_database_scope(p_company uuid,p_table text,p_row jsonb,p_depth integer DEFAULT 0,p_seen text[] DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s jsonb;part jsonb;d jsonb;f text;tab text;rid uuid;token text;k text;seen text[]:=p_seen;kind text;own_exists boolean;
BEGIN
 IF p_table='entity_custom_field_values' THEN
  f:=CASE p_row->>'entity_type' WHEN 'contact' THEN 'contact_id' WHEN 'opportunity' THEN 'opportunity_id' WHEN 'appointment' THEN 'appointment_id' WHEN 'quote' THEN 'quote_id' WHEN 'order' THEN 'order_id' WHEN 'invoice' THEN 'invoice_id' WHEN 'task' THEN 'task_id' WHEN 'survey' THEN 'survey_id' END;
  IF f IS NULL THEN RETURN jsonb_build_object('valid',false);END IF;p_row:=p_row||jsonb_build_object(f,p_row->'entity_id');
 END IF;
 IF p_depth>12 OR p_row IS NULL OR coalesce((p_row->>'commercial_unresolved')::boolean,false) THEN RETURN jsonb_build_object('valid',false);END IF;
 IF private.commercial_uuid(p_row->>'company_id') IS NOT NULL AND private.commercial_uuid(p_row->>'company_id')<>p_company THEN RETURN jsonb_build_object('valid',false);END IF;
 kind:=CASE p_table WHEN 'marketing_contacts' THEN 'contact' WHEN 'marketing_opportunities' THEN 'opportunity' WHEN 'appointments' THEN 'appointment' WHEN 'quotes' THEN 'quote' WHEN 'orders' THEN 'order' WHEN 'invoices' THEN 'invoice' WHEN 'tasks' THEN 'task' END;
 IF kind IS NOT NULL AND p_row->>'id' IS NOT NULL THEN EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1)',p_table) INTO own_exists USING private.commercial_uuid(p_row->>'id');END IF;
 IF coalesce(own_exists,false) THEN
  part:=private.commercial_record_scope(p_company,kind,private.commercial_uuid(p_row->>'id'));
  IF part->>'valid'<>'true' THEN RETURN part;END IF;s:=part->'scope';
 END IF;
 d:=CASE WHEN p_table=ANY(ARRAY['marketing_contact_activities','contact_messages','email_inbox','email_outbox','email_logs','email_delivery_log','sms_logs','sms_messages','whatsapp_messages','company_openwa_jobs','company_openwa_messages','notifications','lifecycle_notifications']) THEN coalesce(p_row->'metadata'->'_commercial_scope',p_row->'payload'->'_commercial_scope','{}') ELSE '{}' END;
 IF s IS NULL OR s='null'::jsonb THEN s:=jsonb_build_object('pipeline_id',coalesce(p_row->>'commercial_pipeline_id',d->>'pipeline_id'),'calendar_id',coalesce(p_row->>'commercial_calendar_id',d->>'calendar_id'),'opportunity_id',coalesce(p_row->>'commercial_opportunity_id',d->>'opportunity_id'));END IF;
 FOREACH f IN ARRAY ARRAY['opportunity_id','commercial_opportunity_id','appointment_id','quote_id','order_id','invoice_id','task_id','survey_id','document_id','quote_section_id','survey_section_id','contact_id','matched_contact_id'] LOOP
  rid:=private.commercial_uuid(p_row->>f);IF rid IS NULL THEN CONTINUE;END IF;
  tab:=CASE f WHEN 'opportunity_id' THEN 'marketing_opportunities' WHEN 'commercial_opportunity_id' THEN 'marketing_opportunities' WHEN 'appointment_id' THEN 'appointments' WHEN 'quote_id' THEN 'quotes' WHEN 'order_id' THEN 'orders' WHEN 'invoice_id' THEN 'invoices' WHEN 'task_id' THEN 'tasks' WHEN 'survey_id' THEN 'surveys' WHEN 'document_id' THEN 'marketing_documents' WHEN 'quote_section_id' THEN 'quote_sections' WHEN 'survey_section_id' THEN 'survey_sections' WHEN 'contact_id' THEN 'marketing_contacts' WHEN 'matched_contact_id' THEN 'marketing_contacts' END;
  token:=tab||':'||rid::text;IF token=ANY(seen) THEN CONTINUE;END IF;seen:=array_append(seen,token);
  IF to_regclass('public.'||tab) IS NULL THEN RETURN jsonb_build_object('valid',false);END IF;
  EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tab) INTO d USING rid;
  IF d IS NULL THEN RETURN jsonb_build_object('valid',false);END IF;
  part:=private.commercial_database_scope(p_company,tab,d,p_depth+1,seen);IF part->>'valid'<>'true' THEN RETURN part;END IF;
  FOREACH k IN ARRAY ARRAY['pipeline_id','calendar_id','opportunity_id'] LOOP
   IF s->>k IS NOT NULL AND part->'scope'->>k IS NOT NULL AND s->>k<>part->'scope'->>k THEN RETURN jsonb_build_object('valid',false);END IF;
   IF s->>k IS NULL AND part->'scope'->>k IS NOT NULL THEN s:=jsonb_set(s,ARRAY[k],part->'scope'->k);END IF;
  END LOOP;
 END LOOP;
 IF s->>'pipeline_id' IS NULL AND s->>'calendar_id' IS NULL THEN s:='null'::jsonb;END IF;
 RETURN jsonb_build_object('valid',true,'scope',s);
EXCEPTION WHEN invalid_text_representation THEN RETURN jsonb_build_object('valid',false);
END $$;
CREATE FUNCTION private.commercial_database_text_field(p_company uuid,p_row jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE kind text;
BEGIN
 IF to_regclass('public.marketing_custom_fields') IS NULL THEN RETURN false;END IF;
 EXECUTE 'SELECT field_type FROM public.marketing_custom_fields WHERE id=$1 AND company_id=$2' INTO kind USING private.commercial_uuid(p_row->>'field_id'),p_company;
 RETURN coalesce(kind IN('text','textarea','long_text','select','multiselect','multi_select','tags','checkbox','boolean','date','datetime','time','phone','email','url'),false);
END $$;
CREATE FUNCTION private.commercial_database_money(p_value jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE result jsonb;k text;item jsonb;normalized text;
BEGIN
 IF jsonb_typeof(p_value)='object' THEN
  result:='{}';FOR k,item IN SELECT key,value FROM jsonb_each(p_value) LOOP
   normalized:=lower(regexp_replace(k,'([a-z])([A-Z])','\1_\2','g'));
   IF normalized~'(^|[._])(value|amount|total|subtotal|revenue|margin|cost|price|valore|importo|totale|costo|prezzo)([._]|$)' THEN result:=result||jsonb_build_object(k,NULL);ELSE result:=result||jsonb_build_object(k,private.commercial_database_money(item));END IF;
  END LOOP;RETURN result;
 ELSIF jsonb_typeof(p_value)='array' THEN SELECT coalesce(jsonb_agg(private.commercial_database_money(value)),'[]') INTO result FROM jsonb_array_elements(p_value);RETURN result;
 ELSE RETURN p_value;END IF;
END $$;
CREATE FUNCTION private.commercial_database_project(p_company uuid,p_queue uuid,p_table text,p_row jsonb,p_action text DEFAULT 'view') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;g jsonb;s jsonb;r_scope jsonb;actor uuid;source_contact uuid;rid uuid;kind text;money boolean;read_ok boolean;only_assigned boolean;contact_doc jsonb;
BEGIN
 IF p_row IS NULL THEN RETURN NULL;END IF;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue AND company_id=p_company;IF NOT FOUND THEN RETURN NULL;END IF;
 g:=public.commercial_automation_queue_guard(p_company,p_queue);IF g->>'allowed'<>'true' THEN RETURN NULL;END IF;s:=g->'scope';
 SELECT coalesce(created_by,updated_by) INTO actor FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company;
 IF NOT private.commercial_member(actor,p_company) THEN RETURN NULL;END IF;
 IF p_table LIKE 'automation_%' OR p_table='flow_execution_runs' THEN
  IF p_table='automation_flows' THEN read_ok:=p_row->>'id'=q.flow_id::text;ELSE read_ok:=p_row->>'flow_id'=q.flow_id::text;END IF;
  IF NOT coalesce(read_ok,false) OR p_action<>'view' THEN RETURN NULL;END IF;RETURN public.commercial_automation_payload(p_company,q.flow_id,s,p_row);
 END IF;
 IF p_table IN('marketing_pipelines','marketing_pipeline_stages','marketing_calendars') THEN
  kind:=CASE WHEN p_table='marketing_calendars' THEN 'calendar' ELSE 'pipeline' END;rid:=private.commercial_uuid(CASE WHEN p_table='marketing_pipeline_stages' THEN p_row->>'pipeline_id' ELSE p_row->>'id' END);
  IF NOT private.commercial_resource_exists(p_company,kind,rid) OR NOT coalesce((private.commercial_decision(actor,p_company,kind,rid,p_action)->>'allowed')::boolean,false) THEN RETURN NULL;END IF;
  IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type=kind AND resource_id=rid) OR(p_table='marketing_calendars' AND p_row->'booking_settings' IS NOT NULL AND p_row->'booking_settings'<>'null'::jsonb) THEN
   IF s IS NULL OR s='null'::jsonb OR rid::text IS DISTINCT FROM s->>(kind||'_id') THEN RETURN NULL;END IF;
  END IF;RETURN p_row;
 END IF;
 r_scope:=private.commercial_database_scope(p_company,p_table,p_row);IF r_scope->>'valid'<>'true' THEN RETURN NULL;END IF;r_scope:=r_scope->'scope';
 IF p_table='marketing_contacts' AND p_action='delete' AND EXISTS(SELECT 1 FROM public.appointments a JOIN public.marketing_calendars c ON c.id=a.calendar_id AND c.company_id=a.company_id WHERE a.company_id=p_company AND a.contact_id=private.commercial_uuid(p_row->>'id') AND(c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb OR EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=p_company AND p.resource_type='calendar' AND p.resource_id=c.id))) THEN RETURN NULL;END IF;
 IF p_table='marketing_contacts' AND p_action='delete' AND EXISTS(SELECT 1 FROM public.marketing_opportunities o JOIN public.commercial_resource_policies p ON p.company_id=o.company_id AND p.resource_type='pipeline' AND p.resource_id=o.pipeline_id WHERE o.company_id=p_company AND o.contact_id=private.commercial_uuid(p_row->>'id')) THEN RETURN NULL;END IF;
 IF p_table='marketing_contacts' OR p_table='marketing_contact_field_values' THEN
  IF NOT private.commercial_admin(actor,p_company) THEN
   IF NOT public.has_permission_for_company(actor,'can_view_marketing_contacts',p_company) THEN RETURN NULL;END IF;
   IF p_action<>'view' AND NOT public.has_permission_for_company(actor,'can_edit_marketing',p_company) THEN RETURN NULL;END IF;
   IF p_table='marketing_contacts' THEN contact_doc:=p_row;ELSE SELECT to_jsonb(c) INTO contact_doc FROM public.marketing_contacts c WHERE c.id=private.commercial_uuid(p_row->>'contact_id') AND c.company_id=p_company;END IF;
   SELECT coalesce(sp.only_assigned,false) INTO only_assigned FROM public.staff_permissions sp WHERE sp.user_id=actor AND sp.company_id=p_company;
   IF coalesce(only_assigned,false) AND coalesce(actor::text IN(contact_doc->>'assigned_to',contact_doc->>'call_center_id',contact_doc->>'follower_id'),false)=false AND NOT EXISTS(SELECT 1 FROM public.teams t JOIN public.team_members m ON m.team_id=t.id AND m.company_id=t.company_id WHERE t.company_id=p_company AND t.leader_id=actor AND m.user_id::text=contact_doc->>'assigned_to') AND NOT EXISTS(SELECT 1 FROM public.marketing_opportunities o WHERE o.company_id=p_company AND o.contact_id=private.commercial_uuid(contact_doc->>'id') AND o.deleted_at IS NULL AND private.commercial_opportunity_visible(actor,p_company,o.id)) THEN RETURN NULL;END IF;
  END IF;
  IF s IS NOT NULL AND s<>'null'::jsonb THEN
   IF q.entity_type='contact' THEN source_contact:=private.commercial_uuid(q.entity_id);
   ELSIF q.entity_type='opportunity' THEN SELECT contact_id INTO source_contact FROM public.marketing_opportunities WHERE id=private.commercial_uuid(q.entity_id) AND company_id=p_company;
   ELSIF q.entity_type='appointment' THEN SELECT contact_id INTO source_contact FROM public.appointments WHERE id=private.commercial_uuid(q.entity_id) AND company_id=p_company;END IF;
   IF (CASE WHEN p_table='marketing_contacts' THEN p_row->>'id' ELSE p_row->>'contact_id' END) IS DISTINCT FROM source_contact::text THEN RETURN NULL;END IF;
   IF r_scope IS NULL OR r_scope='null'::jsonb THEN IF p_action<>'view' THEN RETURN NULL;END IF;
   ELSIF r_scope->>'pipeline_id' IS DISTINCT FROM s->>'pipeline_id' OR r_scope->>'calendar_id' IS DISTINCT FROM s->>'calendar_id' THEN RETURN NULL;END IF;
  ELSIF r_scope IS NOT NULL AND r_scope<>'null'::jsonb THEN RETURN NULL;END IF;
 ELSE
  IF r_scope IS NOT NULL AND r_scope<>'null'::jsonb THEN
   IF r_scope->>'opportunity_id' IS NOT NULL AND r_scope->>'opportunity_id'=s->>'opportunity_id' AND r_scope->>'calendar_id' IS NULL THEN r_scope:=jsonb_set(r_scope,ARRAY['calendar_id'],coalesce(s->'calendar_id','null'::jsonb));END IF;
   IF s IS NULL OR s='null'::jsonb OR r_scope IS DISTINCT FROM s THEN RETURN NULL;END IF;
  ELSIF s IS NOT NULL AND s<>'null'::jsonb THEN RETURN NULL;END IF;
 END IF;
 IF NOT private.commercial_ancestor_allowed(actor,p_company,p_row,p_action) THEN RETURN NULL;END IF;
 IF NOT private.commercial_admin(actor,p_company) AND p_action<>'view' AND EXISTS(SELECT 1 FROM public.staff_permissions sp WHERE sp.company_id=p_company AND sp.user_id=actor AND sp.sola_lettura) THEN RETURN NULL;END IF;
 IF p_table='marketing_opportunities' AND NOT private.commercial_module_allowed(actor,p_company,'pipeline',p_action) THEN RETURN NULL;END IF;
 IF p_table='marketing_opportunities' AND NOT private.commercial_opportunity_visible(actor,p_company,private.commercial_uuid(p_row->>'id')) THEN RETURN NULL;END IF;
 money:=private.commercial_ancestor_allowed(actor,p_company,p_row,'view_values') AND(s IS NULL OR s='null'::jsonb OR private.commercial_actor_scope_allowed(actor,p_company,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),'view_values'));
 IF NOT money THEN
  IF p_table IN('marketing_contact_field_values','marketing_opportunity_field_values','entity_custom_field_values') AND private.commercial_database_text_field(p_company,p_row) THEN RETURN p_row;END IF;
  RETURN private.commercial_database_money(p_row);END IF;
 IF p_table='marketing_opportunities' AND p_row->>'value' IS NULL THEN
  p_row:=p_row||jsonb_build_object('value',(SELECT v.value FROM public.commercial_opportunity_values v WHERE v.opportunity_id=private.commercial_uuid(p_row->>'id') AND v.company_id=p_company));
 END IF;RETURN p_row;
END $$;
-- Filter expressions use the table's actual types, after authorization/redaction.
CREATE FUNCTION private.commercial_database_predicate(p_table text,p_filters jsonb) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE f jsonb;field text;op text;left_sql text;right_sql text;part text;parts text[]:='{}';neg boolean;
BEGIN
 IF p_filters IS NULL THEN RETURN 'true';END IF;
 IF jsonb_typeof(p_filters)<>'array' OR jsonb_array_length(p_filters)>100 THEN RAISE EXCEPTION 'Invalid query filters';END IF;
 FOR f IN SELECT value FROM jsonb_array_elements(p_filters) LOOP
  field:=f->>'field';op:=f->>'op';neg:=coalesce((f->>'not')::boolean,false);
  IF field !~ '^[a-zA-Z_][a-zA-Z_0-9]*$' OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name=field) THEN RAISE EXCEPTION 'Unsupported query field';END IF;
  left_sql:=format('(jsonb_populate_record(NULL::public.%I,d)).%I',p_table,field);
  right_sql:=format('(jsonb_populate_record(NULL::public.%I,jsonb_build_object(%L,%L::jsonb))).%I',p_table,field,(f->'value')::text,field);
  IF op IN('eq','neq','gt','gte','lt','lte') THEN part:=left_sql||CASE op WHEN 'eq' THEN '=' WHEN 'neq' THEN '<>' WHEN 'gt' THEN '>' WHEN 'gte' THEN '>=' WHEN 'lt' THEN '<' ELSE '<=' END||right_sql;
  ELSIF op='is' THEN IF f->'value'='null'::jsonb THEN part:=left_sql||' IS NULL';ELSIF f->'value' IN('true'::jsonb,'false'::jsonb) THEN part:=left_sql||' IS '||(f->>'value');ELSE RAISE EXCEPTION 'Unsupported is predicate';END IF;
  ELSIF op='in' THEN
   IF jsonb_typeof(f->'value')<>'array' OR jsonb_array_length(f->'value')>1000 THEN RAISE EXCEPTION 'Invalid in predicate';END IF;
   part:=format('%s IN(SELECT(jsonb_populate_record(NULL::public.%I,jsonb_build_object(%L,x.value))).%I FROM jsonb_array_elements(%L::jsonb)x)',left_sql,p_table,field,field,(f->'value')::text);
  ELSIF op IN('like','ilike') THEN part:=format('%s %s %L',left_sql,upper(op),f->>'value');
  ELSIF op IN('contains','containedBy','overlaps') THEN
   IF op='overlaps' THEN part:=format('EXISTS(SELECT 1 FROM jsonb_array_elements(d->%L)a JOIN jsonb_array_elements(%L::jsonb)b ON a.value=b.value)',field,(f->'value')::text);
   ELSE part:=format('(d->%L)%s%L::jsonb',field,CASE WHEN op='contains' THEN '@>' ELSE '<@' END,(f->'value')::text);END IF;
  ELSE RAISE EXCEPTION 'Unsupported query predicate';END IF;
  IF neg THEN part:='NOT('||part||')';END IF;parts:=array_append(parts,'('||part||')');
 END LOOP;RETURN coalesce(nullif(array_to_string(parts,' AND '),''),'true');
END $$;
CREATE FUNCTION private.commercial_database_mutation_guard(p_company uuid,p_queue uuid,p_table text,p_actor uuid,p_old jsonb,p_new jsonb,p_scope jsonb) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;action text;pipeline uuid;field text;needed boolean;derived jsonb;contact_row jsonb;
BEGIN
 -- A queue's JSON scope is not persisted provenance on an arbitrary descendant.
 -- Unknown nullable parents (including ON DELETE SET NULL) can later detach:
 -- keep their writes closed until a reviewed persistent source adapter exists.
 IF p_scope IS NOT NULL AND p_scope<>'null'::jsonb AND p_table NOT IN('marketing_opportunities','marketing_contact_field_values','marketing_opportunity_field_values','entity_custom_field_values') AND NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name='commercial_pipeline_id') THEN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint fk JOIN pg_attribute a ON a.attrelid=fk.conrelid AND a.attnum=fk.conkey[1] WHERE fk.conrelid=to_regclass('public.'||p_table) AND fk.contype='f' AND cardinality(fk.conkey)=1 AND a.attnotnull AND fk.confdeltype IN('a','r','c') AND a.attname IN('quote_id','order_id','invoice_id','task_id','survey_id','document_id','quote_section_id','survey_section_id') AND p_new->>a.attname IS NOT NULL) THEN RAISE EXCEPTION 'Persistent commercial provenance required' USING ERRCODE='42501';END IF;
 END IF;
 IF p_table='marketing_opportunities' AND p_old IS NULL THEN
  IF NOT private.commercial_module_allowed(p_actor,p_company,'pipeline','create') THEN RAISE EXCEPTION 'Opportunity module creation denied' USING ERRCODE='42501';END IF;
  pipeline:=private.commercial_uuid(p_new->>'pipeline_id');
  IF pipeline IS NULL OR NOT coalesce((private.commercial_decision(p_actor,p_company,'pipeline',pipeline,'create')->>'allowed')::boolean,false) OR NOT public.commercial_automation_action_allowed(p_company,p_queue,p_new) THEN RAISE EXCEPTION 'Opportunity creation target denied' USING ERRCODE='42501';END IF;
  IF p_scope IS NOT NULL AND p_scope<>'null'::jsonb AND pipeline::text IS DISTINCT FROM p_scope->>'pipeline_id' THEN RAISE EXCEPTION 'Cross-channel opportunity creation denied' USING ERRCODE='42501';END IF;
  SELECT to_jsonb(c) INTO contact_row FROM public.marketing_contacts c WHERE c.id=private.commercial_uuid(p_new->>'contact_id') AND c.company_id=p_company AND c.deleted_at IS NULL;
  IF contact_row IS NULL OR NOT private.commercial_ancestor_allowed(p_actor,p_company,contact_row,'view') THEN RAISE EXCEPTION 'Opportunity contact unavailable' USING ERRCODE='42501';END IF;
  derived:=private.commercial_database_scope(p_company,'marketing_contacts',contact_row);
  IF derived->>'valid'<>'true' OR(derived->'scope'<>'null'::jsonb AND derived->'scope'->>'pipeline_id' IS DISTINCT FROM pipeline::text) THEN RAISE EXCEPTION 'Opportunity contact channel denied' USING ERRCODE='42501';END IF;
  FOREACH field IN ARRAY ARRAY['assigned_to','call_center_id','follower_id'] LOOP
   IF p_new->>field IS NOT NULL AND(NOT private.commercial_member(private.commercial_uuid(p_new->>field),p_company) OR NOT coalesce((private.commercial_decision(p_actor,p_company,'pipeline',pipeline,'assign')->>'allowed')::boolean,false)) THEN RAISE EXCEPTION 'Opportunity assignment denied' USING ERRCODE='42501';END IF;
  END LOOP;
  IF p_new->>'stage_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.marketing_pipeline_stages WHERE id=private.commercial_uuid(p_new->>'stage_id') AND pipeline_id=pipeline AND company_id=p_company) THEN RAISE EXCEPTION 'Opportunity stage mismatch' USING ERRCODE='42501';END IF;
  RETURN;
 END IF;
 derived:=private.commercial_database_scope(p_company,p_table,p_new);IF derived->>'valid'<>'true' THEN RAISE EXCEPTION 'Invalid target ancestry' USING ERRCODE='42501';END IF;derived:=derived->'scope';
 IF p_table='marketing_contacts' AND p_old IS NULL AND p_scope IS NOT NULL AND p_scope<>'null'::jsonb THEN derived:=derived||jsonb_build_object('opportunity_id',p_scope->'opportunity_id');END IF;
 IF derived->>'opportunity_id' IS NOT NULL AND derived->>'opportunity_id'=p_scope->>'opportunity_id' AND derived->>'calendar_id' IS NULL THEN derived:=derived||jsonb_build_object('calendar_id',p_scope->'calendar_id');END IF;
 IF coalesce(derived,'null'::jsonb) IS DISTINCT FROM coalesce(p_scope,'null'::jsonb) AND NOT(p_table='marketing_contacts' AND(p_scope IS NULL OR p_scope='null'::jsonb) AND(derived IS NULL OR derived='null'::jsonb)) THEN RAISE EXCEPTION 'Target belongs to another commercial channel' USING ERRCODE='42501';END IF;
 IF NOT public.commercial_automation_action_allowed(p_company,p_queue,p_new) THEN RAISE EXCEPTION 'Target resource action denied' USING ERRCODE='42501';END IF;
 IF p_table IN('quotes','orders','invoices','surveys') AND NOT private.commercial_actor_scope_allowed(p_actor,p_company,private.commercial_uuid(p_scope->>'pipeline_id'),private.commercial_uuid(p_scope->>'calendar_id'),private.commercial_uuid(p_scope->>'opportunity_id'),'view_values') THEN RAISE EXCEPTION 'Financial document action denied' USING ERRCODE='42501';END IF;
 IF p_table IN('marketing_contacts','marketing_contact_field_values') AND p_old IS NOT NULL AND p_scope IS NOT NULL AND p_scope<>'null'::jsonb AND private.commercial_database_scope(p_company,p_table,p_old)->'scope'='null'::jsonb THEN RAISE EXCEPTION 'A private flow cannot mutate shared contact data' USING ERRCODE='42501';END IF;
 IF p_table IN('marketing_contacts','marketing_contact_field_values') AND NOT private.commercial_admin(p_actor,p_company) AND NOT public.has_permission_for_company(p_actor,'can_edit_marketing',p_company) THEN RAISE EXCEPTION 'Contact module mutation denied' USING ERRCODE='42501';END IF;
 IF NOT private.commercial_admin(p_actor,p_company) AND EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id=p_actor AND company_id=p_company AND sola_lettura) THEN RAISE EXCEPTION 'Read-only actor' USING ERRCODE='42501';END IF;
 FOREACH field IN ARRAY ARRAY['assigned_to','call_center_id','follower_id'] LOOP IF p_new->>field IS NOT NULL AND(p_old IS NULL OR p_new->>field IS DISTINCT FROM p_old->>field) AND NOT private.commercial_member(private.commercial_uuid(p_new->>field),p_company) THEN RAISE EXCEPTION 'Assignment principal outside company' USING ERRCODE='42501';END IF;END LOOP;
 IF p_old IS NOT NULL AND(p_new->'created_by' IS DISTINCT FROM p_old->'created_by' OR p_new->'created_at' IS DISTINCT FROM p_old->'created_at') THEN RAISE EXCEPTION 'Immutable attribution' USING ERRCODE='42501';END IF;
 FOREACH k IN ARRAY ARRAY['commercial_pipeline_id','commercial_calendar_id','commercial_opportunity_id'] LOOP
  IF NOT(p_table='marketing_contacts' AND p_old IS NULL AND k='commercial_opportunity_id') AND p_new?k AND p_scope IS NOT NULL AND p_scope<>'null'::jsonb AND p_new->k IS DISTINCT FROM p_scope->replace(k,'commercial_','') THEN RAISE EXCEPTION 'Scope mutation denied' USING ERRCODE='42501';END IF;
 END LOOP;
 IF p_old IS NOT NULL AND p_new->>'source_queue_id' IS DISTINCT FROM p_old->>'source_queue_id' AND p_old->>'source_queue_id' IS NOT NULL THEN RAISE EXCEPTION 'Immutable queue source' USING ERRCODE='42501';END IF;
 IF p_new->>'source_queue_id' IS NOT NULL AND p_new->>'source_queue_id'<>p_queue::text THEN RAISE EXCEPTION 'Queue source mismatch' USING ERRCODE='42501';END IF;
 IF p_new->>'enrollment_id' IS NOT NULL AND p_new->>'enrollment_id' IS DISTINCT FROM(SELECT to_jsonb(q)->>'enrollment_id' FROM public.automation_queue q WHERE q.id=p_queue AND q.company_id=p_company) THEN RAISE EXCEPTION 'Enrollment source mismatch' USING ERRCODE='42501';END IF;
 IF p_table IN('notifications','lifecycle_notifications') AND p_new->>'user_id' IS NOT NULL AND NOT public.commercial_automation_recipient_allowed(p_company,p_queue,private.commercial_uuid(p_new->>'user_id')) THEN RAISE EXCEPTION 'Notification recipient denied' USING ERRCODE='42501';END IF;
 IF p_old IS NOT NULL THEN
  FOREACH action IN ARRAY ARRAY['assign','move','view_values'] LOOP
   needed:=false;
   FOR field IN SELECT key FROM jsonb_each(p_new) LOOP
    IF p_new->field IS NOT DISTINCT FROM p_old->field THEN CONTINUE;END IF;
    IF action='view_values' AND field='value' AND p_table IN('marketing_contact_field_values','marketing_opportunity_field_values','entity_custom_field_values') AND private.commercial_database_text_field(p_company,p_new) THEN CONTINUE;END IF;
    IF action='assign' AND field IN('assigned_to','call_center_id','follower_id') OR action='move' AND field IN('pipeline_id','stage_id','calendar_id') OR action='view_values' AND field~* '(^|_)(value|amount|total|subtotal|revenue|margin|cost|price|valore|importo|totale|costo|prezzo)(_|$)' THEN needed:=true;END IF;
   END LOOP;
   IF needed AND p_table='marketing_opportunities' THEN
    IF p_old->>'pipeline_id' IS NOT NULL AND NOT coalesce((private.commercial_decision(p_actor,p_company,'pipeline',private.commercial_uuid(p_old->>'pipeline_id'),action)->>'allowed')::boolean,false) OR p_new->>'pipeline_id' IS NOT NULL AND NOT coalesce((private.commercial_decision(p_actor,p_company,'pipeline',private.commercial_uuid(p_new->>'pipeline_id'),action)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Opportunity granular action denied' USING ERRCODE='42501';END IF;
   END IF;
   IF needed AND(NOT private.commercial_actor_scope_allowed(p_actor,p_company,private.commercial_uuid(p_scope->>'pipeline_id'),private.commercial_uuid(p_scope->>'calendar_id'),private.commercial_uuid(p_scope->>'opportunity_id'),action) OR NOT private.commercial_ancestor_allowed(p_actor,p_company,p_new,action)) THEN RAISE EXCEPTION 'Granular mutation action denied' USING ERRCODE='42501';END IF;
  END LOOP;
 END IF;
 IF p_table='marketing_opportunities' AND p_new->>'pipeline_id' IS NOT NULL THEN
  pipeline:=private.commercial_uuid(p_new->>'pipeline_id');
  IF NOT coalesce((private.commercial_decision(p_actor,p_company,'pipeline',pipeline,CASE WHEN p_old IS NULL THEN 'create' ELSE 'edit' END)->>'allowed')::boolean,false) OR(p_old IS NOT NULL AND p_new->>'pipeline_id' IS DISTINCT FROM p_old->>'pipeline_id' AND p_scope IS NOT NULL AND p_scope<>'null'::jsonb) THEN RAISE EXCEPTION 'Opportunity target denied' USING ERRCODE='42501';END IF;
 END IF;
END $$;
CREATE FUNCTION public.commercial_automation_database(p_company_id uuid,p_queue_id uuid,p_table text,p_operation text,p_query jsonb DEFAULT '{}',p_rows jsonb DEFAULT '[]') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g jsonb;q public.automation_queue;s jsonb;actor uuid;sql text;predicate text;orders text:='';o jsonb;field text;columns_sql text;values_sql text;set_sql text;item jsonb;old_row jsonb;new_row jsonb;projected jsonb;result jsonb:='[]';count_rows bigint;lim integer;off integer;ids uuid[];row_id uuid;write_action text;returning_rows boolean;has_company boolean;restricted boolean;conflict_fields text[];conflict_predicate text;fast_filter jsonb;fast_where text:='';
BEGIN
 IF p_table IS NULL OR NOT private.commercial_database_table(p_table) OR to_regclass('public.'||p_table) IS NULL OR p_operation IS NULL OR p_operation NOT IN('select','insert','update','upsert','delete') THEN RAISE EXCEPTION 'Unsupported commercial database operation' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_query)<>'object' OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)>1000 THEN RAISE EXCEPTION 'Invalid commercial query';END IF;
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'Commercial execution denied' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id FOR SHARE;
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Commercial execution denied' USING ERRCODE='42501';END IF;s:=g->'scope';
 SELECT coalesce(created_by,updated_by) INTO actor FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id;
 SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name='company_id') INTO has_company;
 predicate:=private.commercial_database_predicate(p_table,p_query->'filters');
 FOR fast_filter IN SELECT value FROM jsonb_array_elements(coalesce(p_query->'filters','[]')) LOOP
  IF fast_filter->>'field' IN('id','company_id','contact_id','opportunity_id','calendar_id','flow_id','field_id') AND fast_filter->>'op'='eq' AND coalesce((fast_filter->>'not')::boolean,false)=false AND fast_filter->'value'<>'null'::jsonb THEN
   fast_where:=fast_where||format(' AND r.%I=(jsonb_populate_record(NULL::public.%I,%L::jsonb)).%I',fast_filter->>'field',p_table,jsonb_build_object(fast_filter->>'field',fast_filter->'value')::text,fast_filter->>'field');
  END IF;
 END LOOP;
 FOR o IN SELECT value FROM jsonb_array_elements(coalesce(p_query->'orders','[]')) LOOP
  field:=o->>'field';IF field !~ '^[a-zA-Z_][a-zA-Z_0-9]*$' OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name=field) THEN RAISE EXCEPTION 'Unsupported ordering';END IF;
  orders:=orders||CASE WHEN orders<>'' THEN ',' ELSE '' END||format('(jsonb_populate_record(NULL::public.%I,d)).%I %s NULLS %s',p_table,field,CASE WHEN coalesce((o->>'ascending')::boolean,true) THEN 'ASC' ELSE 'DESC' END,CASE WHEN coalesce((o->>'nullsFirst')::boolean,false) THEN 'FIRST' ELSE 'LAST' END);
 END LOOP;
 lim:=least(greatest(coalesce((p_query->>'limit')::int,1000),0),1000);off:=greatest(coalesce((p_query->>'offset')::int,0),0);IF off>100000 THEN RAISE EXCEPTION 'Query offset too large';END IF;
 sql:=format('WITH authorized AS MATERIALIZED(SELECT private.commercial_database_project($1,$2,%L,to_jsonb(r)) d FROM public.%I r %s),filtered AS MATERIALIZED(SELECT d FROM authorized WHERE d IS NOT NULL AND %s) SELECT coalesce(jsonb_agg(d),''[]''::jsonb),(SELECT count(*) FROM filtered) FROM(SELECT d FROM filtered %s LIMIT %s OFFSET %s)x',p_table,p_table,CASE WHEN has_company THEN 'WHERE r.company_id=$1'||fast_where ELSE 'WHERE true'||fast_where END,predicate,CASE WHEN orders<>'' THEN 'ORDER BY '||orders ELSE '' END,lim,off);
 IF p_operation='select' THEN
  EXECUTE sql INTO result,count_rows USING p_company_id,p_queue_id;
 ELSE
  IF p_table LIKE 'automation_%' OR p_table IN('flow_execution_runs','marketing_pipelines','marketing_pipeline_stages','marketing_calendars') THEN RAISE EXCEPTION 'Definition mutations require their dedicated operation' USING ERRCODE='42501';END IF;
  IF p_operation IN('update','delete') THEN
   IF jsonb_array_length(coalesce(p_query->'filters','[]'))=0 THEN RAISE EXCEPTION 'Explicit mutation filter required';END IF;
   EXECUTE sql INTO result,count_rows USING p_company_id,p_queue_id;
   SELECT array_agg((x->>'id')::uuid) INTO ids FROM jsonb_array_elements(result)x;result:='[]';
  ELSE
   SELECT array_agg(private.commercial_uuid(x->>'id')) INTO ids FROM jsonb_array_elements(p_rows)x;
  END IF;
  IF p_operation IN('update','insert','upsert') AND jsonb_array_length(p_rows)=0 THEN RAISE EXCEPTION 'Mutation payload required';END IF;
  IF p_operation='update' AND jsonb_array_length(p_rows)<>1 THEN RAISE EXCEPTION 'Single update payload required';END IF;
  IF p_operation IN('insert','upsert') THEN
   FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    IF jsonb_typeof(item)<>'object' THEN RAISE EXCEPTION 'Invalid mutation row';END IF;
    row_id:=coalesce(private.commercial_uuid(item->>'id'),gen_random_uuid());old_row:=NULL;
    IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name='source_queue_id') THEN item:=item||jsonb_build_object('source_queue_id',p_queue_id);END IF;
    IF p_table IN('email_outbox','email_logs','email_delivery_log') AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name='commercial_source_queue_id') THEN item:=item||jsonb_build_object('commercial_source_queue_id',p_queue_id);END IF;
    IF p_operation='upsert' THEN
     conflict_fields:=CASE p_table WHEN 'marketing_contact_field_values' THEN ARRAY['contact_id','field_id'] WHEN 'marketing_opportunity_field_values' THEN ARRAY['opportunity_id','field_id'] WHEN 'entity_custom_field_values' THEN ARRAY['company_id','entity_type','entity_id','field_id'] ELSE NULL END;
     IF p_query->>'conflict' IS NOT NULL AND p_query->>'conflict'<>'id' THEN
      IF conflict_fields IS NULL OR string_to_array(p_query->>'conflict',',') IS DISTINCT FROM conflict_fields THEN RAISE EXCEPTION 'Unsupported conflict target';END IF;
      item:=item||CASE WHEN p_table='entity_custom_field_values' THEN jsonb_build_object('company_id',p_company_id) ELSE '{}'::jsonb END;
      conflict_predicate:='true';FOREACH field IN ARRAY conflict_fields LOOP IF item->>field IS NULL THEN RAISE EXCEPTION 'Missing conflict key';END IF;conflict_predicate:=conflict_predicate||format(' AND r.%I=(jsonb_populate_record(NULL::public.%I,$1)).%I',field,p_table,field);END LOOP;
      PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_table||':'||(SELECT jsonb_object_agg(k,item->k)::text FROM unnest(conflict_fields)k),0));
      EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE %s FOR UPDATE',p_table,conflict_predicate) INTO old_row USING item;
      IF old_row IS NOT NULL THEN IF item->>'id' IS NOT NULL AND item->>'id' IS DISTINCT FROM old_row->>'id' THEN RAISE EXCEPTION 'Conflict identity mismatch';END IF;row_id:=private.commercial_uuid(old_row->>'id');END IF;
     ELSE EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE id=$1 FOR UPDATE',p_table) INTO old_row USING row_id;END IF;
    END IF;
    IF old_row IS NOT NULL THEN write_action:='edit';ELSE write_action:='create';END IF;
    -- Public contacts are shared anagraphics; a private flow cannot mutate them.
    IF old_row IS NOT NULL AND private.commercial_database_project(p_company_id,p_queue_id,p_table,old_row,'edit') IS NULL THEN RAISE EXCEPTION 'Commercial mutation denied' USING ERRCODE='42501';END IF;
    new_row:=coalesce(old_row,'{}')||item||jsonb_build_object('id',row_id,'company_id',p_company_id);
    IF item?'company_id' AND item->>'company_id'<>p_company_id::text THEN RAISE EXCEPTION 'Mutation company mismatch' USING ERRCODE='42501';END IF;
    IF s IS NOT NULL AND s<>'null'::jsonb THEN
     new_row:=new_row||jsonb_build_object('commercial_pipeline_id',s->'pipeline_id','commercial_calendar_id',s->'calendar_id','commercial_opportunity_id',s->'opportunity_id');
     IF p_table='marketing_contacts' AND old_row IS NULL THEN new_row:=new_row||jsonb_build_object('commercial_opportunity_id',NULL);END IF;
     IF p_table='marketing_opportunities' THEN new_row:=new_row-ARRAY['commercial_pipeline_id','commercial_calendar_id','commercial_opportunity_id'];END IF;
    END IF;
    IF p_table='marketing_opportunities' AND old_row IS NULL THEN
     new_row:=new_row||jsonb_build_object('pipeline_id',coalesce(new_row->>'pipeline_id',s->>'pipeline_id'));
     IF NOT coalesce((private.commercial_decision(actor,p_company_id,'pipeline',private.commercial_uuid(new_row->>'pipeline_id'),'view_values')->>'allowed')::boolean,false) THEN new_row:=new_row||jsonb_build_object('value',0);END IF;
    END IF;
    IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name='created_by') AND old_row IS NULL THEN new_row:=new_row||jsonb_build_object('created_by',actor);END IF;
    IF NOT private.commercial_actor_scope_allowed(actor,p_company_id,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),write_action) OR NOT private.commercial_ancestor_allowed(actor,p_company_id,new_row,write_action) THEN RAISE EXCEPTION 'Commercial mutation denied' USING ERRCODE='42501';END IF;
    -- Validate exactly the columns that will survive the SQL mutation.
    SELECT coalesce(jsonb_object_agg(k.key,k.value),'{}'::jsonb) INTO new_row FROM jsonb_each(new_row) k WHERE EXISTS(SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=p_table AND c.column_name=k.key);
    PERFORM private.commercial_database_mutation_guard(p_company_id,p_queue_id,p_table,actor,old_row,new_row,s);
    IF old_row IS NULL THEN
     SELECT string_agg(format('%I',c.column_name),','),string_agg(format('(jsonb_populate_record(NULL::public.%I,$1)).%I',p_table,c.column_name),',') INTO columns_sql,values_sql FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=p_table AND new_row?c.column_name AND c.is_generated='NEVER';
     EXECUTE format('INSERT INTO public.%I AS r(%s) SELECT %s RETURNING to_jsonb(r)',p_table,columns_sql,values_sql) INTO new_row USING new_row;
    ELSE
     SELECT string_agg(format('%I=(jsonb_populate_record(NULL::public.%I,$1)).%I',c.column_name,p_table,c.column_name),',') INTO set_sql FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=p_table AND new_row?c.column_name AND c.column_name NOT IN('id','company_id') AND c.is_generated='NEVER';
     EXECUTE format('UPDATE public.%I AS r SET %s WHERE id=$2 RETURNING to_jsonb(r)',p_table,set_sql) INTO new_row USING new_row,row_id;
    END IF;
    IF p_operation<>'delete' THEN PERFORM private.commercial_database_mutation_guard(p_company_id,p_queue_id,p_table,actor,old_row,new_row,s);END IF;
    IF NOT private.commercial_ancestor_allowed(actor,p_company_id,new_row,'view_values') OR NOT private.commercial_actor_scope_allowed(actor,p_company_id,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),'view_values') THEN IF NOT(p_table IN('marketing_contact_field_values','marketing_opportunity_field_values','entity_custom_field_values') AND private.commercial_database_text_field(p_company_id,new_row)) THEN new_row:=private.commercial_database_money(new_row);END IF;END IF;result:=result||jsonb_build_array(new_row);
   END LOOP;
  ELSE
   FOREACH row_id IN ARRAY coalesce(ids,'{}') LOOP
    EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE id=$1 FOR UPDATE',p_table) INTO old_row USING row_id;
    write_action:=CASE WHEN p_operation='delete' THEN 'delete' ELSE 'edit' END;
    IF private.commercial_database_project(p_company_id,p_queue_id,p_table,old_row,write_action) IS NULL THEN RAISE EXCEPTION 'Commercial mutation denied' USING ERRCODE='42501';END IF;
    IF p_operation='delete' THEN EXECUTE format('DELETE FROM public.%I WHERE id=$1',p_table) USING row_id;new_row:=old_row;
    ELSE
     new_row:=old_row||(p_rows->0);
     IF p_table IN('email_outbox','email_logs','email_delivery_log') AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name='commercial_source_queue_id') THEN new_row:=new_row||jsonb_build_object('commercial_source_queue_id',p_queue_id);END IF;
     IF new_row->>'company_id' IS DISTINCT FROM old_row->>'company_id' OR new_row->>'id' IS DISTINCT FROM old_row->>'id' THEN RAISE EXCEPTION 'Mutation identity mismatch' USING ERRCODE='42501';END IF;
     IF s IS NOT NULL AND s<>'null'::jsonb THEN new_row:=new_row||jsonb_build_object('commercial_pipeline_id',s->'pipeline_id','commercial_calendar_id',s->'calendar_id','commercial_opportunity_id',s->'opportunity_id');END IF;
     -- Validate exactly the columns that will survive the SQL mutation.
    SELECT coalesce(jsonb_object_agg(k.key,k.value),'{}'::jsonb) INTO new_row FROM jsonb_each(new_row) k WHERE EXISTS(SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=p_table AND c.column_name=k.key);
    PERFORM private.commercial_database_mutation_guard(p_company_id,p_queue_id,p_table,actor,old_row,new_row,s);
     IF NOT private.commercial_ancestor_allowed(actor,p_company_id,new_row,'edit') THEN RAISE EXCEPTION 'Commercial target denied' USING ERRCODE='42501';END IF;
     SELECT string_agg(format('%I=(jsonb_populate_record(NULL::public.%I,$1)).%I',c.column_name,p_table,c.column_name),',') INTO set_sql FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=p_table AND new_row?c.column_name AND c.column_name NOT IN('id','company_id') AND c.is_generated='NEVER';
     EXECUTE format('UPDATE public.%I AS r SET %s WHERE id=$2 RETURNING to_jsonb(r)',p_table,set_sql) INTO new_row USING new_row,row_id;
    END IF;
    IF p_operation<>'delete' THEN PERFORM private.commercial_database_mutation_guard(p_company_id,p_queue_id,p_table,actor,old_row,new_row,s);END IF;
    IF NOT private.commercial_ancestor_allowed(actor,p_company_id,new_row,'view_values') OR NOT private.commercial_actor_scope_allowed(actor,p_company_id,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),'view_values') THEN IF NOT(p_table IN('marketing_contact_field_values','marketing_opportunity_field_values','entity_custom_field_values') AND private.commercial_database_text_field(p_company_id,new_row)) THEN new_row:=private.commercial_database_money(new_row);END IF;END IF;result:=result||jsonb_build_array(new_row);
   END LOOP;
  END IF;
  count_rows:=jsonb_array_length(result);
 END IF;
 -- Flat projection only: no embedded relations, SQL expressions, casts or aggregates.
 columns_sql:=coalesce(p_query->>'select','*');
 IF columns_sql<>'*' THEN
  IF columns_sql !~ '^[a-zA-Z_][a-zA-Z_0-9]*(,[a-zA-Z_][a-zA-Z_0-9]*)*$' THEN RAISE EXCEPTION 'Only flat select columns are supported';END IF;
  SELECT coalesce(jsonb_agg((SELECT jsonb_object_agg(k,x->k) FROM unnest(string_to_array(columns_sql,','))k)),'[]') INTO result FROM jsonb_array_elements(result)x;
 END IF;
 IF p_query->>'cardinality'='single' AND jsonb_array_length(result)<>1 OR p_query->>'cardinality'='maybeSingle' AND jsonb_array_length(result)>1 THEN IF p_operation<>'select' THEN RAISE EXCEPTION 'Unexpected mutation cardinality' USING ERRCODE='42501';END IF;RETURN jsonb_build_object('data',NULL,'error',jsonb_build_object('code','PGRST116','message','Unexpected result cardinality'),'count',NULL,'status',406);END IF;
 IF p_query->>'cardinality' IN('single','maybeSingle') THEN result:=result->0;END IF;
 IF coalesce((p_query->>'head')::boolean,false) OR(p_operation<>'select' AND coalesce((p_query->>'returning')::boolean,false)=false) THEN result:='null'::jsonb;END IF;
 RETURN jsonb_build_object('data',result,'error',NULL,'count',CASE WHEN p_query->>'count'='exact' THEN count_rows END,'status',200);
END $$;
CREATE FUNCTION public.commercial_automation_assign_next(p_company_id uuid,p_queue_id uuid,p_n integer) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;node uuid;result integer;
BEGIN
 IF p_n IS NULL OR p_n NOT BETWEEN 1 AND 200 OR public.commercial_automation_queue_guard(p_company_id,p_queue_id)->>'allowed'<>'true' THEN RAISE EXCEPTION 'Assignment counter denied' USING ERRCODE='42501';END IF;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id FOR SHARE;node:=private.commercial_uuid(to_jsonb(q)->>'current_node_id');
 IF node IS NULL OR NOT EXISTS(SELECT 1 FROM public.automation_nodes WHERE id=node AND flow_id=q.flow_id AND company_id=p_company_id) THEN RAISE EXCEPTION 'Assignment node unavailable' USING ERRCODE='42501';END IF;
 SELECT public.automation_assign_next(q.flow_id,node,p_n) INTO result;RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_assign_next(uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_assign_next(uuid,uuid,integer) TO service_role;
CREATE FUNCTION public.commercial_automation_write_custom_field(p_company_id uuid,p_queue_id uuid,p_entity_type text,p_entity_id uuid,p_field_id uuid,p_value text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;actor uuid;g jsonb;s jsonb;tab text;r jsonb;field_doc jsonb;path jsonb;result uuid;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id FOR SHARE;
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Custom field execution denied' USING ERRCODE='42501';END IF;s:=g->'scope';
 SELECT coalesce(created_by,updated_by) INTO actor FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id FOR SHARE;
 tab:=CASE WHEN p_entity_type='contact' THEN 'marketing_contacts' WHEN p_entity_type='opportunity' THEN 'marketing_opportunities' WHEN p_entity_type='appointment' THEN 'appointments' WHEN p_entity_type='order' THEN 'orders' WHEN p_entity_type='invoice' THEN 'invoices' WHEN p_entity_type='task' THEN 'tasks' WHEN p_entity_type='quote' OR p_entity_type LIKE 'quote\_%' ESCAPE '\' THEN 'quotes' END;
 IF tab IS NULL THEN RAISE EXCEPTION 'Custom field object requires a reviewed scoped operation' USING ERRCODE='42501';END IF;
 EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND company_id=$2',tab) INTO r USING p_entity_id,p_company_id;
 IF r IS NULL OR private.commercial_database_project(p_company_id,p_queue_id,tab,r,'edit') IS NULL THEN RAISE EXCEPTION 'Custom field target denied' USING ERRCODE='42501';END IF;
 SELECT to_jsonb(f) INTO field_doc FROM public.marketing_custom_fields f WHERE id=p_field_id AND company_id=p_company_id AND deleted_at IS NULL;
 IF field_doc IS NULL THEN RAISE EXCEPTION 'Custom field unavailable' USING ERRCODE='42501';END IF;
 IF NOT private.commercial_database_text_field(p_company_id,jsonb_build_object('field_id',p_field_id)) AND(NOT private.commercial_ancestor_allowed(actor,p_company_id,r,'view_values') OR NOT private.commercial_actor_scope_allowed(actor,p_company_id,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),'view_values')) THEN RAISE EXCEPTION 'Financial custom field denied' USING ERRCODE='42501';END IF;
 path:=coalesce(q.context_json->'payload'->'custom_field_flow_path','[]'::jsonb);
 SELECT public.automation_write_custom_field(p_company_id,p_entity_type,p_entity_id,p_field_id,p_value,private.commercial_uuid(to_jsonb(q)->>'enrollment_id'),path) INTO result;RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_write_custom_field(uuid,uuid,text,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_write_custom_field(uuid,uuid,text,uuid,uuid,text) TO service_role;
CREATE FUNCTION private.commercial_database_field_company(p_table text,p_row jsonb) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE company uuid;kind text;tab text;
BEGIN
 company:=private.commercial_uuid(p_row->>'company_id');
 IF p_table='marketing_contact_field_values' THEN SELECT company_id INTO company FROM public.marketing_contacts WHERE id=private.commercial_uuid(p_row->>'contact_id');
 ELSIF p_table='marketing_opportunity_field_values' THEN SELECT company_id INTO company FROM public.marketing_opportunities WHERE id=private.commercial_uuid(p_row->>'opportunity_id');END IF;
 RETURN company;
END $$;
CREATE FUNCTION public.commercial_automation_field_access(p_table text,p_row jsonb,p_action text DEFAULT 'view') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE company uuid;s jsonb;
BEGIN
 IF p_table NOT IN('marketing_contact_field_values','marketing_opportunity_field_values','entity_custom_field_values') THEN RETURN false;END IF;
 company:=private.commercial_database_field_company(p_table,p_row);IF NOT private.commercial_member(auth.uid(),company) THEN RETURN false;END IF;
 s:=private.commercial_database_scope(company,p_table,p_row);IF s->>'valid'<>'true' THEN RETURN false;END IF;s:=s->'scope';
 RETURN private.commercial_actor_scope_allowed(auth.uid(),company,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),p_action);
END $$;
CREATE FUNCTION private.commercial_database_field_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);old_d jsonb;company uuid;s jsonb;k text;
BEGIN
 company:=private.commercial_database_field_company(TG_TABLE_NAME,d);IF company IS NULL THEN RAISE EXCEPTION 'Custom field parent unavailable' USING ERRCODE='42501';END IF;
 IF TG_TABLE_NAME='marketing_contact_field_values' AND d->>'commercial_opportunity_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.marketing_opportunities o WHERE o.id=private.commercial_uuid(d->>'commercial_opportunity_id') AND o.company_id=company AND o.contact_id=private.commercial_uuid(d->>'contact_id')) THEN RAISE EXCEPTION 'Custom field contact does not match opportunity' USING ERRCODE='42501';END IF;
 s:=private.commercial_database_scope(company,TG_TABLE_NAME,d);IF s->>'valid'<>'true' THEN RAISE EXCEPTION 'Custom field scope mismatch' USING ERRCODE='42501';END IF;s:=s->'scope';
 IF TG_OP='UPDATE' AND NOT private.commercial_system_writer() THEN old_d:=to_jsonb(OLD);FOREACH k IN ARRAY ARRAY['commercial_pipeline_id','commercial_calendar_id','commercial_opportunity_id'] LOOP IF old_d->>k IS NOT NULL AND d->>k IS DISTINCT FROM old_d->>k THEN RAISE EXCEPTION 'Custom field scope cannot be erased' USING ERRCODE='42501';END IF;END LOOP;END IF;
 IF NOT private.commercial_system_writer() AND NOT public.commercial_automation_field_access(TG_TABLE_NAME,d,CASE WHEN TG_OP='INSERT' THEN 'create' ELSE 'edit' END) THEN RAISE EXCEPTION 'Custom field access denied' USING ERRCODE='42501';END IF;
 NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_pipeline_id',s->'pipeline_id','commercial_calendar_id',s->'calendar_id','commercial_opportunity_id',s->'opportunity_id'));RETURN NEW;
END $$;
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['marketing_contact_field_values','marketing_opportunity_field_values','entity_custom_field_values'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid,ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid,ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY commercial_field_scope ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_automation_field_access(%L,to_jsonb(%I))) WITH CHECK(public.commercial_automation_field_access(%L,to_jsonb(%I),''edit''))',t,t,t,t,t);
  EXECUTE format('CREATE TRIGGER a_commercial_database_field_guard BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_database_field_guard()',t);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_field_access(text,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_automation_field_access(text,jsonb,text) TO authenticated,service_role;
DO $$DECLARE f record;BEGIN
 FOR f IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname LIKE 'commercial_database_%' OR(n.nspname='public' AND p.proname IN('commercial_automation_database','commercial_automation_database_mode')) LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig);EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.sig);END LOOP;
END $$;
