-- A public contact is not authority to destroy its private FK descendants.
CREATE TABLE private.commercial_contact_delete_intents(company_id uuid NOT NULL,contact_id uuid NOT NULL,queue_id uuid NOT NULL,actor_id uuid NOT NULL,transaction_id bigint NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(company_id,contact_id,queue_id,transaction_id));
CREATE FUNCTION private.commercial_contact_delete_graph(p_company uuid,p_contact uuid) RETURNS jsonb[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE nodes jsonb[];seen text[];i int:=1;parent jsonb;doc jsonb;part jsonb;s jsonb;e record;token text;rid uuid;root jsonb;depth int;
BEGIN
 SELECT to_jsonb(c) INTO root FROM public.marketing_contacts c WHERE c.id=p_contact AND c.company_id=p_company;
 IF root IS NULL THEN RAISE EXCEPTION 'Contact unavailable' USING ERRCODE='42501';END IF;
 part:=private.commercial_database_scope(p_company,'marketing_contacts',root);IF part->>'valid'<>'true' THEN RAISE EXCEPTION 'Contact source requires review' USING ERRCODE='42501';END IF;
 nodes:=ARRAY[jsonb_build_object('table','marketing_contacts','row',root,'scope',part->'scope','depth',0)];seen:=ARRAY['marketing_contacts:'||p_contact::text];
 WHILE i<=cardinality(nodes) LOOP
  parent:=nodes[i];i:=i+1;rid:=private.commercial_uuid(parent->'row'->>'id');depth:=(parent->>'depth')::int;IF rid IS NULL THEN CONTINUE;END IF;
  IF depth>=12 THEN RAISE EXCEPTION 'Contact deletion graph exceeds review bound' USING ERRCODE='42501';END IF;
  FOR e IN
   SELECT DISTINCT edges.tab,edges.field FROM(
    SELECT child.relname tab,ca.attname field FROM pg_constraint k JOIN pg_class par ON par.oid=k.confrelid JOIN pg_namespace pn ON pn.oid=par.relnamespace JOIN pg_class child ON child.oid=k.conrelid JOIN pg_namespace cn ON cn.oid=child.relnamespace JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=k.conkey[1] JOIN pg_attribute pa ON pa.attrelid=par.oid AND pa.attnum=k.confkey[1]
    WHERE k.contype='f' AND cardinality(k.conkey)=1 AND cardinality(k.confkey)=1 AND pn.nspname='public' AND cn.nspname='public' AND par.relname=parent->>'table' AND pa.attname='id'
    UNION ALL
    SELECT c.relname,a.attname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
    WHERE n.nspname='public' AND c.relkind IN('r','p') AND NOT a.attisdropped AND a.atttypid='uuid'::regtype
    AND((parent->>'table'='marketing_contacts' AND a.attname IN('contact_id','matched_contact_id')) OR(parent->>'table'='marketing_opportunities' AND a.attname IN('opportunity_id','commercial_opportunity_id')) OR(parent->>'table'='appointments' AND a.attname IN('appointment_id','appuntamento_id')))
   ) edges
  LOOP
   FOR doc IN EXECUTE format('SELECT to_jsonb(c) FROM public.%I c WHERE %I=$1 LIMIT 5001',e.tab,e.field) USING rid LOOP
    IF doc->>'company_id' IS NOT NULL AND private.commercial_uuid(doc->>'company_id') IS DISTINCT FROM p_company THEN RAISE EXCEPTION 'Cross-company contact descendant requires review' USING ERRCODE='42501';END IF;
    token:=e.tab||':'||coalesce(doc->>'id',md5(doc::text));IF token=ANY(seen) THEN CONTINUE;END IF;seen:=array_append(seen,token);
    part:=private.commercial_database_scope(p_company,e.tab,doc||jsonb_build_object('company_id',p_company));IF part->>'valid'<>'true' THEN RAISE EXCEPTION 'Contact descendant source requires review' USING ERRCODE='42501';END IF;
    s:=part->'scope';IF s IS NULL OR s='null'::jsonb THEN s:=parent->'scope';END IF;
    nodes:=array_append(nodes,jsonb_build_object('table',e.tab,'row',doc,'scope',s,'depth',depth+1));IF cardinality(nodes)>5000 THEN RAISE EXCEPTION 'Contact deletion graph exceeds review bound' USING ERRCODE='42501';END IF;
   END LOOP;
  END LOOP;
 END LOOP;
 RETURN nodes;
END $$;
CREATE FUNCTION private.commercial_contact_delete_actor_allowed(p_actor uuid,p_company uuid,p_graph jsonb[]) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE node jsonb;s jsonb;
BEGIN
 IF p_actor IS NULL OR NOT private.commercial_member(p_actor,p_company) OR EXISTS(SELECT 1 FROM public.staff_permissions x WHERE x.user_id=p_actor AND x.company_id=p_company AND x.sola_lettura) THEN RETURN false;END IF;
 FOREACH node IN ARRAY p_graph LOOP
  s:=node->'scope';IF s IS NULL OR s='null'::jsonb THEN CONTINUE;END IF;
  IF NOT private.commercial_actor_scope_allowed(p_actor,p_company,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),'delete') OR NOT private.commercial_actor_scope_allowed(p_actor,p_company,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),'view_values') OR NOT private.commercial_ancestor_allowed(p_actor,p_company,node->'row','delete') THEN RETURN false;END IF;
 END LOOP;
 RETURN true;
END $$;
CREATE FUNCTION private.commercial_contact_channel_matches(p_left jsonb,p_right jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT (p_left->>'pipeline_id') IS NOT DISTINCT FROM(p_right->>'pipeline_id') AND(p_left->>'calendar_id') IS NOT DISTINCT FROM(p_right->>'calendar_id') AND(p_left->>'opportunity_id' IS NULL OR p_right->>'opportunity_id' IS NULL OR p_left->>'opportunity_id'=p_right->>'opportunity_id')
$$;
CREATE FUNCTION private.commercial_assert_bound_contact_delete(p_company uuid,p_queue uuid,p_contact uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;g jsonb;graph jsonb[];node jsonb;actor uuid;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company FOR SHARE;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue AND company_id=p_company;IF NOT FOUND THEN RAISE EXCEPTION 'Contact deletion source unavailable' USING ERRCODE='42501';END IF;
 g:=public.commercial_automation_queue_guard(p_company,p_queue);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Contact deletion source revoked' USING ERRCODE='42501';END IF;
 actor:=private.commercial_flow_actor(p_company,q.flow_id);graph:=private.commercial_contact_delete_graph(p_company,p_contact);
 FOREACH node IN ARRAY graph LOOP IF NOT private.commercial_contact_channel_matches(node->'scope',g->'scope') THEN RAISE EXCEPTION 'Contact deletion affects a different commercial channel' USING ERRCODE='42501';END IF;END LOOP;
 IF NOT private.commercial_contact_delete_actor_allowed(actor,p_company,graph) THEN RAISE EXCEPTION 'Contact cascade deletion denied' USING ERRCODE='42501';END IF;
 INSERT INTO private.commercial_contact_delete_intents(company_id,contact_id,queue_id,actor_id,transaction_id)VALUES(p_company,p_contact,p_queue,actor,txid_current())ON CONFLICT DO NOTHING;
END $$;
CREATE FUNCTION private.commercial_contact_delete_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE graph jsonb[];node jsonb;actor uuid;intent record;g jsonb;has_private boolean:=false;
BEGIN
 -- Deliberate SQL maintenance is distinct from an unattributed service request.
 IF coalesce(current_setting('role',true),'none') IN('none','') AND session_user::text IN('postgres','supabase_admin') THEN RETURN OLD;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=OLD.company_id) AND NOT EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=OLD.company_id AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb) THEN RETURN OLD;END IF;
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=OLD.company_id FOR SHARE;
 graph:=private.commercial_contact_delete_graph(OLD.company_id,OLD.id);FOREACH node IN ARRAY graph LOOP IF node->'scope' IS NOT NULL AND node->'scope'<>'null'::jsonb THEN has_private:=true;EXIT;END IF;END LOOP;
 IF NOT has_private THEN RETURN OLD;END IF;
 SELECT * INTO intent FROM private.commercial_contact_delete_intents WHERE company_id=OLD.company_id AND contact_id=OLD.id AND transaction_id=txid_current() LIMIT 1;
 IF FOUND THEN
  g:=public.commercial_automation_queue_guard(OLD.company_id,intent.queue_id);
  SELECT private.commercial_flow_actor(q.company_id,q.flow_id) INTO actor FROM public.automation_queue q WHERE q.id=intent.queue_id AND q.company_id=OLD.company_id;
  IF g->>'allowed'<>'true' OR actor IS DISTINCT FROM intent.actor_id THEN RAISE EXCEPTION 'Contact deletion source revoked' USING ERRCODE='42501';END IF;
  FOREACH node IN ARRAY graph LOOP IF NOT private.commercial_contact_channel_matches(node->'scope',g->'scope') THEN RAISE EXCEPTION 'Contact deletion affects a different commercial channel' USING ERRCODE='42501';END IF;END LOOP;
 ELSE actor:=private.commercial_verified_config_actor();END IF;
 IF NOT private.commercial_contact_delete_actor_allowed(actor,OLD.company_id,graph) THEN RAISE EXCEPTION 'Private descendants prohibit contact deletion' USING ERRCODE='42501';END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER a00_commercial_contact_delete BEFORE DELETE ON public.marketing_contacts FOR EACH ROW EXECUTE FUNCTION private.commercial_contact_delete_guard();
DO $$ DECLARE b text;patched text;BEGIN
 b:=pg_get_functiondef('private.commercial_database_project(uuid,uuid,text,jsonb,text)'::regprocedure);
 -- Replace the earlier blanket contact denials with the source-aware atomic guard.
 patched:=regexp_replace(b,'[^\n]*IF p_table=''marketing_contacts'' AND p_action=''delete'' AND EXISTS[^\n]*\n','','g');IF patched=b THEN RAISE EXCEPTION 'Contact projection deletion contract changed';END IF;EXECUTE patched;
 b:=pg_get_functiondef('public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)'::regprocedure);
 patched:=replace(b,'IF p_operation=''delete'' THEN EXECUTE format(''DELETE FROM public.%I WHERE id=$1'',p_table)', 'IF p_operation=''delete'' THEN IF p_table=''marketing_contacts'' THEN PERFORM private.commercial_assert_bound_contact_delete(p_company_id,p_queue_id,row_id);END IF;EXECUTE format(''DELETE FROM public.%I WHERE id=$1'',p_table)');
 IF patched=b THEN RAISE EXCEPTION 'Automation deletion contract changed';END IF;EXECUTE patched;
END $$;
REVOKE ALL ON FUNCTION private.commercial_contact_delete_graph(uuid,uuid),private.commercial_contact_delete_actor_allowed(uuid,uuid,jsonb[]),private.commercial_contact_channel_matches(jsonb,jsonb),private.commercial_assert_bound_contact_delete(uuid,uuid,uuid),private.commercial_contact_delete_guard() FROM PUBLIC,anon,authenticated,service_role;
