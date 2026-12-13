-- 190000: stessa V2 revisionata, confezionata senza cambiare il codice dei guard.
-- Richiede esattamente gli otto helper diretti/transitivi verificati prima del rilascio.
-- Un solo DO rende atomiche creazione helper e sostituzione del corpo pubblico.
-- Riprova consentita soltanto se corpi e contratti coincidono esattamente.
DO $eic190000$
DECLARE
 public_id oid:=to_regprocedure('public.commercial_ancestor_access(uuid,jsonb,text)');
 helper_id oid;owner_id oid;owner_name name;definition text;old_body text;
 new_body text:=$public_body$
DECLARE comp uuid; governo boolean;
BEGIN
 -- Ramo originario integrale: conserva anche la semantica sentinel globale false.
 governo:=private.commercial_governo_attivo(p_company_id);
 IF NOT governo THEN
  comp:=coalesce(p_company_id,private.commercial_azienda_della_riga(p_row));
  IF comp IS NOT NULL THEN RETURN private.commercial_member(auth.uid(),comp); END IF;
 END IF;
 -- Il solo ramo nuovo: NULL + sentinel globale true, prima del full guard.
 IF p_company_id IS NULL AND governo IS TRUE THEN
  comp:=private.commercial_company_plain_chain(p_row);
  IF comp IS NOT NULL AND NOT private.commercial_governo_attivo(comp) THEN
   RETURN private.commercial_member(auth.uid(),comp);
  END IF;
 END IF;
 RETURN private.commercial_ancestor_allowed(auth.uid(),p_company_id,p_row,p_action);
END $public_body$;
 public_before jsonb;public_after jsonb;schemas_before jsonb;dependencies_before jsonb;
 dep record;actual record;grant_row record;role_name text;
BEGIN
 IF public_id IS NULL THEN RAISE EXCEPTION 'EIC190000_PUBLIC_MISSING';END IF;
 SELECT to_jsonb(p)-'prosrc',p.prosrc,p.proowner,pg_get_functiondef(p.oid)
 INTO STRICT public_before,old_body,owner_id,definition FROM pg_proc p WHERE p.oid=public_id;
 IF md5(old_body) NOT IN ('04eb7a52c292252b69e0e48c7e61d397','3e7ebdc969b31181341d7ebbef6e0c3b') THEN
  RAISE EXCEPTION 'EIC190000_PUBLIC_BODY_DRIFT';
 END IF;
 IF EXISTS(SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.oid=public_id
  AND (l.lanname<>'plpgsql' OR NOT p.prosecdef OR p.provolatile<>'s' OR p.proretset
   OR p.prorettype<>'boolean'::regtype OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[])) THEN
  RAISE EXCEPTION 'EIC190000_PUBLIC_CONTRACT_DRIFT';
 END IF;
 SELECT pg_get_userbyid(owner_id) INTO owner_name;
 SELECT jsonb_agg(to_jsonb(n) ORDER BY n.oid) INTO schemas_before
 FROM pg_namespace n WHERE n.nspname IN ('public','private');
 FOR dep IN SELECT * FROM (VALUES
   ('private.commercial_governo_attivo(uuid)','32fa2fd22984f4bde8eb6bcb77c6f361'),
   ('private.commercial_azienda_della_riga(jsonb)','331db628f49eb4f24d5ed93438093dd8'),
   ('private.commercial_member(uuid,uuid)','59e2d1e6f3741525fe723c567e682481'),
   ('private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])','7c94afe27a835fdcb1bb19802de4ad3f'),
   ('private.commercial_record_by_id(text,uuid,boolean)','085fe4b9fb047765b84f8959ee2c7df9'),
   ('private.commercial_ancestor_coppia(uuid,uuid,jsonb,text,integer,text[])','d034d6318481897cda0090266c09ec60'),
   ('private.commercial_actor_row_allowed(uuid,uuid,jsonb,text)','155869e404654037b4830aa46735c423'),
   ('private.commercial_actor_scope_allowed(uuid,uuid,uuid,uuid,uuid,text)','c5a81b5ef51445cc82554bf631bb1cc7')
 ) d(signature,body_md5) LOOP
  IF to_regprocedure(dep.signature) IS NULL THEN
   RAISE EXCEPTION 'EIC190000_DEPENDENCY_MISSING: %',dep.signature;
  END IF;
  SELECT p.*,l.lanname INTO STRICT actual FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
  WHERE p.oid=to_regprocedure(dep.signature);
  IF md5(actual.prosrc) IS DISTINCT FROM dep.body_md5 THEN
   RAISE EXCEPTION 'EIC190000_DEPENDENCY_BODY_DRIFT: %',dep.signature;
  END IF;
  IF actual.proowner<>owner_id OR NOT actual.prosecdef OR actual.provolatile<>'s'
   OR actual.lanname<>'plpgsql' OR actual.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] THEN
   RAISE EXCEPTION 'EIC190000_DEPENDENCY_CONTRACT_DRIFT: %',dep.signature;
  END IF;
 END LOOP;
 SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) INTO dependencies_before FROM pg_proc p
 WHERE p.oid IN (to_regprocedure('private.commercial_governo_attivo(uuid)'),to_regprocedure('private.commercial_azienda_della_riga(jsonb)'),to_regprocedure('private.commercial_member(uuid,uuid)'),to_regprocedure('private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])'),to_regprocedure('private.commercial_record_by_id(text,uuid,boolean)'),to_regprocedure('private.commercial_ancestor_coppia(uuid,uuid,jsonb,text,integer,text[])'),to_regprocedure('private.commercial_actor_row_allowed(uuid,uuid,jsonb,text)'),to_regprocedure('private.commercial_actor_scope_allowed(uuid,uuid,uuid,uuid,uuid,text)'));
 helper_id:=to_regprocedure('private.commercial_company_plain_chain(jsonb)');
 IF helper_id IS NULL THEN
  IF md5(old_body)='3e7ebdc969b31181341d7ebbef6e0c3b' THEN RAISE EXCEPTION 'EIC190000_REAPPLY_HELPER_MISSING';END IF;
  EXECUTE $helper_ddl$CREATE FUNCTION private.commercial_company_plain_chain(p_row jsonb)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $plain$
DECLARE
 current_row jsonb:=p_row; comp uuid; own_company uuid; parent_company uuid;
 field text; parent_field text; parent_table text; rid uuid; parent_row jsonb;
 token text; seen text[]:='{}'; resolved integer:=0; parent_count integer;
BEGIN
 LOOP
  IF jsonb_typeof(current_row) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  -- Questi due test sono sulla presenza del dato, non sulla sua veridicità.
  IF current_row?'pipeline_id' OR current_row->>'deleted_at' IS NOT NULL THEN RETURN NULL; END IF;
  -- I riferimenti a sezioni non sono eleggibili, neppure se futuri/irrisolti.
  FOREACH field IN ARRAY ARRAY['section_id','quote_section_id','survey_section_id'] LOOP
   IF current_row->>field IS NOT NULL THEN RETURN NULL; END IF;
  END LOOP;
  FOREACH field IN ARRAY ARRAY[
   'commercial_unresolved','commercial_pipeline_id','commercial_calendar_id',
   'calendar_id','contact_id','matched_contact_id','entity_type','entity_id'
  ] LOOP
   IF nullif(current_row->>field,'') IS NOT NULL THEN RETURN NULL; END IF;
  END LOOP;
  IF nullif(current_row->'metadata'->>'appointment_id','') IS NOT NULL
   OR coalesce(current_row->'metadata'->'_commercial_scope','null'::jsonb) NOT IN ('null'::jsonb,'{}'::jsonb)
   OR coalesce(current_row->'payload'->'_commercial_scope','null'::jsonb) NOT IN ('null'::jsonb,'{}'::jsonb)
   OR coalesce(current_row->'context_json'->'_commercial_scope','null'::jsonb) NOT IN ('null'::jsonb,'{}'::jsonb)
   OR coalesce(current_row->'context_json'->'payload'->'_commercial_scope','null'::jsonb) NOT IN ('null'::jsonb,'{}'::jsonb)
  THEN RETURN NULL; END IF;
  IF current_row->>'company_id' IS NOT NULL THEN
   IF current_row->>'company_id' !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
   own_company:=(current_row->>'company_id')::uuid;
   IF comp IS NOT NULL AND comp<>own_company THEN RETURN NULL; END IF;
   -- Il company_id del JSON iniziale serve solo come vincolo di coerenza.
   comp:=own_company;
  END IF;
  parent_count:=0; parent_field:=NULL;
  FOREACH field IN ARRAY ARRAY[
   'opportunity_id','commercial_opportunity_id','appointment_id','quote_id',
   'order_id','invoice_id','task_id','survey_id','document_id'
  ] LOOP
   IF current_row->>field IS NOT NULL THEN
    parent_count:=parent_count+1; parent_field:=field;
    IF parent_count>1 THEN RETURN NULL; END IF;
   END IF;
  END LOOP;
  IF parent_count=0 THEN
   -- Mai autorizzare il ramo nuovo sulla sola azienda del JSON iniziale.
   RETURN CASE WHEN resolved>0 THEN comp ELSE NULL END;
  END IF;
  IF resolved>=12 THEN RETURN NULL; END IF;
  IF current_row->>parent_field !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  rid:=(current_row->>parent_field)::uuid;
  parent_table:=CASE parent_field
   WHEN 'opportunity_id' THEN 'marketing_opportunities'
   WHEN 'commercial_opportunity_id' THEN 'marketing_opportunities'
   WHEN 'appointment_id' THEN 'appointments' WHEN 'quote_id' THEN 'quotes'
   WHEN 'order_id' THEN 'orders' WHEN 'invoice_id' THEN 'invoices'
   WHEN 'task_id' THEN 'tasks' WHEN 'survey_id' THEN 'surveys'
   WHEN 'document_id' THEN 'marketing_documents'
  END;
  IF to_regclass('public.'||parent_table) IS NULL THEN RETURN NULL; END IF;
  token:=parent_table||':'||rid::text;
  IF token=ANY(seen) THEN RETURN NULL; END IF;
  seen:=array_append(seen,token);
  parent_row:=private.commercial_record_by_id(parent_table,rid);
  -- Ogni parent letto deve avere un'azienda propria, non ereditata.
  IF parent_row IS NULL OR coalesce(parent_row->>'company_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  parent_company:=(parent_row->>'company_id')::uuid;
  IF comp IS NOT NULL AND comp<>parent_company THEN RETURN NULL; END IF;
  comp:=parent_company; current_row:=parent_row; resolved:=resolved+1;
 END LOOP;
EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
END $plain$;$helper_ddl$;
  EXECUTE format('ALTER FUNCTION private.commercial_company_plain_chain(jsonb) OWNER TO %I',owner_name);
  helper_id:='private.commercial_company_plain_chain(jsonb)'::regprocedure;
  -- Rimuove anche eventuali concessioni ereditate dai default privileges del deployer.
  FOR grant_row IN SELECT DISTINCT a.grantee FROM pg_proc p
   CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.oid=helper_id AND a.grantee<>p.proowner LOOP
   IF grant_row.grantee=0 THEN
    REVOKE ALL ON FUNCTION private.commercial_company_plain_chain(jsonb) FROM PUBLIC;
   ELSE
    EXECUTE format('REVOKE ALL ON FUNCTION private.commercial_company_plain_chain(jsonb) FROM %I',pg_get_userbyid(grant_row.grantee));
   END IF;
  END LOOP;
 END IF;
 IF EXISTS(SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.oid=helper_id
  AND (md5(p.prosrc)<>'86419c2a55f40fa95f48e62f88ab2f40' OR p.proowner<>owner_id OR NOT p.prosecdef
   OR p.provolatile<>'s' OR l.lanname<>'plpgsql' OR p.proretset OR p.prorettype<>'uuid'::regtype
   OR p.pronargdefaults<>0 OR p.proargnames IS DISTINCT FROM ARRAY['p_row']::text[]
   OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[])) THEN
  RAISE EXCEPTION 'EIC190000_HELPER_CONTRACT_DRIFT';
 END IF;
 IF EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL
  aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.oid=helper_id AND a.grantee<>p.proowner) THEN
  RAISE EXCEPTION 'EIC190000_HELPER_ACL_DRIFT';
 END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_function_privilege(role_name,helper_id,'EXECUTE') THEN
   RAISE EXCEPTION 'EIC190000_HELPER_CLIENT_EXECUTE: %',role_name;
  END IF;
 END LOOP;
 IF old_body IS DISTINCT FROM new_body THEN
  IF (length(definition)-length(replace(definition,old_body,'')))/length(old_body)<>1 THEN
   RAISE EXCEPTION 'EIC190000_PUBLIC_BODY_ANCHOR';
  END IF;
  EXECUTE replace(definition,old_body,new_body);
 END IF;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT public_after FROM pg_proc p WHERE p.oid=public_id;
 IF public_after IS DISTINCT FROM public_before
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid=public_id)<>'3e7ebdc969b31181341d7ebbef6e0c3b' THEN
  RAISE EXCEPTION 'EIC190000_PUBLIC_METADATA_CHANGED';
 END IF;
 IF schemas_before IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(n) ORDER BY n.oid)
  FROM pg_namespace n WHERE n.nspname IN ('public','private')) THEN
  RAISE EXCEPTION 'EIC190000_SCHEMA_CHANGED';
 END IF;
 IF dependencies_before IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid)
  FROM pg_proc p WHERE p.oid IN (to_regprocedure('private.commercial_governo_attivo(uuid)'),to_regprocedure('private.commercial_azienda_della_riga(jsonb)'),to_regprocedure('private.commercial_member(uuid,uuid)'),to_regprocedure('private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])'),to_regprocedure('private.commercial_record_by_id(text,uuid,boolean)'),to_regprocedure('private.commercial_ancestor_coppia(uuid,uuid,jsonb,text,integer,text[])'),to_regprocedure('private.commercial_actor_row_allowed(uuid,uuid,jsonb,text)'),to_regprocedure('private.commercial_actor_scope_allowed(uuid,uuid,uuid,uuid,uuid,text)'))) THEN
  RAISE EXCEPTION 'EIC190000_DEPENDENCY_CHANGED';
 END IF;
 RAISE NOTICE 'PASS EIC190000: reviewed V2 body; public metadata and schemas preserved; helper private; exact reapply allowed';
END $eic190000$;
