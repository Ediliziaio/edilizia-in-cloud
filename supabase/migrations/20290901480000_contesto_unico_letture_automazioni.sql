BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='10s';
SET LOCAL search_path='';
-- Context lives inside the SELECT statement. Mutation checks are unchanged.
DO $precondition$ BEGIN
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE oid=to_regprocedure('public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)') AND md5(prosrc) IN ('51bfbc56216a4e47e919c0810d78b86a','aeb51d866df831b069316d936dff434a') AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=""'] AND NOT proisstrict AND NOT proleakproof AND has_function_privilege('service_role',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE') AND NOT has_function_privilege('authenticated',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Function contract changed: public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)';END IF;
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE oid=to_regprocedure('private.commercial_database_project(uuid,uuid,text,jsonb,text)') AND md5(prosrc) IN ('946512ce8e6e590f77bd4f8bd0e8de4e') AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND NOT proisstrict AND NOT proleakproof AND proowner=(SELECT proowner FROM pg_catalog.pg_proc WHERE oid='public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)'::regprocedure)) THEN RAISE EXCEPTION 'Function contract changed: private.commercial_database_project(uuid,uuid,text,jsonb,text)';END IF;
IF to_regprocedure('private.commercial_database_read_context(uuid,uuid)') IS NOT NULL THEN
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE oid=to_regprocedure('private.commercial_database_read_context(uuid,uuid)') AND md5(prosrc) IN ('71dfc60916212d0bfc1101a1ed0da1eb') AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND NOT proisstrict AND NOT proleakproof AND proowner=(SELECT proowner FROM pg_catalog.pg_proc WHERE oid='private.commercial_database_project(uuid,uuid,text,jsonb,text)'::regprocedure) AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)) THEN RAISE EXCEPTION 'Function contract changed: private.commercial_database_read_context(uuid,uuid)';END IF;
END IF;
IF to_regprocedure('private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)') IS NOT NULL THEN
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE oid=to_regprocedure('private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)') AND md5(prosrc) IN ('554a25d84850dfa06e44126dfb8d754e') AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND NOT proisstrict AND NOT proleakproof AND proowner=(SELECT proowner FROM pg_catalog.pg_proc WHERE oid='private.commercial_database_project(uuid,uuid,text,jsonb,text)'::regprocedure) AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)) THEN RAISE EXCEPTION 'Function contract changed: private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)';END IF;
END IF;
END $precondition$;
CREATE OR REPLACE FUNCTION private.commercial_database_read_context(p_company uuid,p_queue uuid)
RETURNS TABLE(queue_record public.automation_queue,scope jsonb,actor_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE q public.automation_queue;g jsonb;v_actor uuid;
BEGIN
 -- A later change to the original row projection requires reviewing this split.
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc WHERE oid='private.commercial_database_project(uuid,uuid,text,jsonb,text)'::regprocedure AND md5(prosrc)='946512ce8e6e590f77bd4f8bd0e8de4e' AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND pg_catalog.pg_get_userbyid(proowner)=current_user) THEN
  RAISE EXCEPTION 'Commercial read projection contract changed' USING ERRCODE='42501';
 END IF;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue AND company_id=p_company;
 IF NOT FOUND THEN RETURN;END IF;
 g:=public.commercial_automation_queue_guard(p_company,p_queue);
 IF g->>'allowed'<>'true' THEN RETURN;END IF;
 SELECT private.commercial_flow_actor(company_id,id) INTO v_actor FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company;
 RETURN QUERY SELECT q,g->'scope',v_actor;
END $function$;
DO $owner$ BEGIN EXECUTE format('ALTER FUNCTION private.commercial_database_read_context(uuid,uuid) OWNER TO %I',(SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='private.commercial_database_project(uuid,uuid,text,jsonb,text)'::regprocedure));END $owner$;
REVOKE ALL ON FUNCTION private.commercial_database_read_context(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.commercial_database_project_read(p_company uuid, p_table text, p_row jsonb, p_queue_record public.automation_queue, p_scope jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE q public.automation_queue:=p_queue_record;p_action constant text:='view';s jsonb:=p_scope;r_scope jsonb;actor uuid:=p_actor;source_contact uuid;rid uuid;kind text;money boolean;read_ok boolean;only_assigned boolean;contact_doc jsonb;
BEGIN
 IF p_row IS NULL THEN RETURN NULL;END IF;
 IF NOT private.commercial_member(actor,p_company) THEN RETURN NULL;END IF; IF NOT private.commercial_storage_row_actor_allowed(actor,p_company,p_table,p_row) THEN RETURN NULL;END IF;
 IF p_table LIKE 'automation_%' OR p_table='flow_execution_runs' THEN
  IF p_table='automation_flows' THEN read_ok:=p_row->>'id'=q.flow_id::text;ELSE read_ok:=p_row->>'flow_id'=q.flow_id::text;END IF;
  IF NOT coalesce(read_ok,false) OR p_action<>'view' THEN RETURN NULL;END IF;IF p_table='automation_flows' THEN p_row:=p_row||jsonb_build_object('commercial_execution_actor_id',private.commercial_flow_actor(p_company,q.flow_id),'created_by',private.commercial_flow_actor(p_company,q.flow_id),'updated_by',private.commercial_flow_actor(p_company,q.flow_id));END IF;RETURN public.commercial_automation_payload(p_company,q.flow_id,s,p_row);
 END IF;
 IF p_table IN('marketing_pipelines','marketing_pipeline_stages','marketing_calendars') THEN
  kind:=CASE WHEN p_table='marketing_calendars' THEN 'calendar' ELSE 'pipeline' END;rid:=private.commercial_uuid(CASE WHEN p_table='marketing_pipeline_stages' THEN p_row->>'pipeline_id' ELSE p_row->>'id' END);
  IF NOT private.commercial_resource_exists(p_company,kind,rid) OR NOT coalesce((private.commercial_decision(actor,p_company,kind,rid,p_action)->>'allowed')::boolean,false) THEN RETURN NULL;END IF;
  IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type=kind AND resource_id=rid) OR(p_table='marketing_calendars' AND p_row->'booking_settings' IS NOT NULL AND p_row->'booking_settings'<>'null'::jsonb) THEN
   IF s IS NULL OR s='null'::jsonb OR rid::text IS DISTINCT FROM s->>(kind||'_id') THEN RETURN NULL;END IF;
  END IF;RETURN p_row;
 END IF;
 r_scope:=private.commercial_database_scope(p_company,p_table,p_row);IF r_scope->>'valid'<>'true' THEN RETURN NULL;END IF;r_scope:=r_scope->'scope';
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
END $function$;

DO $owner$ BEGIN EXECUTE format('ALTER FUNCTION private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid) OWNER TO %I',(SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='private.commercial_database_project(uuid,uuid,text,jsonb,text)'::regprocedure));END $owner$;
REVOKE ALL ON FUNCTION private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.commercial_automation_database(p_company_id uuid, p_queue_id uuid, p_table text, p_operation text, p_query jsonb DEFAULT '{}'::jsonb, p_rows jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE g jsonb;q public.automation_queue;s jsonb;actor uuid;sql text;predicate text;orders text:='';o jsonb;field text;columns_sql text;values_sql text;set_sql text;item jsonb;old_row jsonb;new_row jsonb;projected jsonb;result jsonb:='[]';count_rows bigint;lim integer;off integer;ids uuid[];row_id uuid;write_action text;returning_rows boolean;has_company boolean;restricted boolean;conflict_fields text[];conflict_predicate text;fast_filter jsonb;fast_where text:='';
BEGIN
 IF p_table IS NULL OR NOT private.commercial_database_table(p_table) OR to_regclass('public.'||p_table) IS NULL OR p_operation IS NULL OR p_operation NOT IN('select','insert','update','upsert','delete') THEN RAISE EXCEPTION 'Unsupported commercial database operation' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_query)<>'object' OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)>1000 THEN RAISE EXCEPTION 'Invalid commercial query';END IF;
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'Commercial execution denied' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id FOR SHARE;
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Commercial execution denied' USING ERRCODE='42501';END IF;s:=g->'scope';
 SELECT private.commercial_flow_actor(company_id,id) INTO actor FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id;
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
 sql:=format('WITH authorized AS MATERIALIZED(SELECT private.commercial_database_project($1,$2,%L,to_jsonb(r)) d FROM public.%I r %s),filtered AS MATERIALIZED(SELECT d FROM authorized WHERE d IS NOT NULL AND %s) SELECT coalesce(jsonb_agg(d),''[]''::jsonb),%s FROM(SELECT d FROM filtered %s LIMIT %s OFFSET %s)x',p_table,p_table,CASE WHEN has_company THEN 'WHERE r.company_id=$1'||fast_where ELSE 'WHERE true'||fast_where END,predicate,CASE WHEN p_operation='select' AND coalesce(p_query->>'count','')<>'exact' THEN 'NULL::bigint' ELSE '(SELECT count(*) FROM filtered)' END,CASE WHEN orders<>'' THEN 'ORDER BY '||orders ELSE '' END,lim,off);
 IF p_operation='select' THEN
 sql:=format('WITH execution_context AS MATERIALIZED(SELECT * FROM private.commercial_database_read_context($1,$2)),authorized AS MATERIALIZED(SELECT private.commercial_database_project_read($1,%L,to_jsonb(r),ctx.queue_record,ctx.scope,ctx.actor_id) d FROM public.%I r CROSS JOIN execution_context ctx %s),filtered AS MATERIALIZED(SELECT d FROM authorized WHERE d IS NOT NULL AND %s) SELECT coalesce(jsonb_agg(d),''[]''::jsonb),%s FROM(SELECT d FROM filtered %s LIMIT %s OFFSET %s)x',p_table,p_table,CASE WHEN has_company THEN 'WHERE r.company_id=$1'||fast_where ELSE 'WHERE true'||fast_where END,predicate,CASE WHEN p_operation='select' AND coalesce(p_query->>'count','')<>'exact' THEN 'NULL::bigint' ELSE '(SELECT count(*) FROM filtered)' END,CASE WHEN orders<>'' THEN 'ORDER BY '||orders ELSE '' END,lim,off);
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
    IF p_operation='delete' THEN IF p_table='marketing_contacts' THEN PERFORM private.commercial_assert_bound_contact_delete(p_company_id,p_queue_id,row_id);END IF;EXECUTE format('DELETE FROM public.%I WHERE id=$1',p_table) USING row_id;new_row:=old_row;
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
END $function$;

DO $postcondition$ BEGIN
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE oid=to_regprocedure('public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)') AND md5(prosrc) IN ('aeb51d866df831b069316d936dff434a') AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=""'] AND NOT proisstrict AND NOT proleakproof AND has_function_privilege('service_role',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE') AND NOT has_function_privilege('authenticated',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Function contract changed: public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)';END IF;
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE oid=to_regprocedure('private.commercial_database_project(uuid,uuid,text,jsonb,text)') AND md5(prosrc) IN ('946512ce8e6e590f77bd4f8bd0e8de4e') AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND NOT proisstrict AND NOT proleakproof AND proowner=(SELECT proowner FROM pg_catalog.pg_proc WHERE oid='public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)'::regprocedure)) THEN RAISE EXCEPTION 'Function contract changed: private.commercial_database_project(uuid,uuid,text,jsonb,text)';END IF;
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE oid=to_regprocedure('private.commercial_database_read_context(uuid,uuid)') AND md5(prosrc) IN ('71dfc60916212d0bfc1101a1ed0da1eb') AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND NOT proisstrict AND NOT proleakproof AND proowner=(SELECT proowner FROM pg_catalog.pg_proc WHERE oid='private.commercial_database_project(uuid,uuid,text,jsonb,text)'::regprocedure) AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)) THEN RAISE EXCEPTION 'Function contract changed: private.commercial_database_read_context(uuid,uuid)';END IF;
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE oid=to_regprocedure('private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)') AND md5(prosrc) IN ('554a25d84850dfa06e44126dfb8d754e') AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND NOT proisstrict AND NOT proleakproof AND proowner=(SELECT proowner FROM pg_catalog.pg_proc WHERE oid='private.commercial_database_project(uuid,uuid,text,jsonb,text)'::regprocedure) AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)) THEN RAISE EXCEPTION 'Function contract changed: private.commercial_database_project_read(uuid,text,jsonb,public.automation_queue,jsonb,uuid)';END IF;
END $postcondition$;
COMMIT;
