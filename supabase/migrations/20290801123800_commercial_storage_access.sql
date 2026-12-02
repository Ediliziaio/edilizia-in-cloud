-- Additive Storage fence. Existing bucket privacy and permissive policies remain intact.
-- Object metadata and owner_id are never authorization grants.
-- Acquire exactly the locks that later CREATE POLICY statements require before
-- any census/backfill work. A long reader then fails the caller's lock_timeout
-- immediately, rather than blocking a late SHARE-to-ACCESS-EXCLUSIVE upgrade.
DO $policy_locks$
DECLARE target record;
BEGIN
 FOR target IN SELECT n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind IN('r','p') AND((n.nspname='storage' AND c.relname='objects')
   OR(n.nspname='public' AND(c.relname='whatsapp_quote_artifacts'
    OR(c.relrowsecurity AND c.relname=ANY(ARRAY['quotes','marketing_documents','survey_media','surveys','order_attachments','order_item_attachments','signature_requests','computo_uploads','document_analysis_results','preventivo_da_foto_runs','computo_preventivo_drafts','fv_progetti','sr_progetti','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti'])))))
  ORDER BY n.nspname,c.relname LOOP
  EXECUTE format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE',target.nspname,target.relname);
 END LOOP;
END $policy_locks$;
CREATE TABLE private.commercial_storage_links(
 bucket_id text NOT NULL,object_path text NOT NULL,company_id uuid NOT NULL REFERENCES public.companies(id),
 source_type text NOT NULL,source_id uuid NOT NULL,origin_table text NOT NULL,origin_id uuid NOT NULL,
 created_by uuid,staged_until timestamptz,finalized_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(bucket_id,object_path,origin_table,origin_id,source_type,source_id)
);
CREATE INDEX commercial_storage_links_source ON private.commercial_storage_links(source_type,source_id);
ALTER TABLE private.commercial_storage_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_storage_links FROM PUBLIC,anon,authenticated;
GRANT ALL ON private.commercial_storage_links TO service_role;
CREATE POLICY service_only ON private.commercial_storage_links TO service_role USING(true) WITH CHECK(true);
-- Historical rows with a missing/inconsistent known parent remain unregistered.
-- Keep only reviewable identity metadata, never file paths or row/error contents.
CREATE TABLE private.commercial_storage_backfill_issues(
 origin_table text NOT NULL,origin_id uuid NOT NULL,company_id uuid NOT NULL REFERENCES public.companies(id),
 reason text NOT NULL CHECK(reason IN('module_parent_mismatch','module_parent_unavailable','input_parent_mismatch','input_parent_unavailable','reference_company_mismatch','path_company_mismatch')),
 first_seen_at timestamptz NOT NULL DEFAULT now(),last_seen_at timestamptz NOT NULL DEFAULT now(),attempts integer NOT NULL DEFAULT 1,
 requires_review boolean NOT NULL DEFAULT false,PRIMARY KEY(origin_table,origin_id,company_id)
);
CREATE INDEX commercial_storage_backfill_issues_company ON private.commercial_storage_backfill_issues(company_id,origin_table);
ALTER TABLE private.commercial_storage_backfill_issues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_storage_backfill_issues FROM PUBLIC,anon,authenticated;
GRANT ALL ON private.commercial_storage_backfill_issues TO service_role;
CREATE POLICY service_only ON private.commercial_storage_backfill_issues TO service_role USING(true) WITH CHECK(true);
-- A complete historical reference census is identity metadata, never a grant.
-- Claims remain sticky until a separately reviewed resolution proves ownership.
CREATE TABLE private.commercial_storage_claims(
 bucket_id text NOT NULL,object_path text NOT NULL,origin_table text NOT NULL,origin_id uuid NOT NULL,
 company_id uuid NOT NULL REFERENCES public.companies(id),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(bucket_id,object_path,origin_table,origin_id,company_id)
);
CREATE INDEX commercial_storage_claims_path ON private.commercial_storage_claims(bucket_id,object_path,company_id);
ALTER TABLE private.commercial_storage_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_storage_claims FROM PUBLIC,anon,authenticated;
GRANT ALL ON private.commercial_storage_claims TO service_role;
CREATE POLICY service_only ON private.commercial_storage_claims TO service_role USING(true) WITH CHECK(true);
CREATE FUNCTION private.commercial_storage_uuid(p_value text) RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT CASE WHEN p_value~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN p_value::uuid END $$;
CREATE FUNCTION private.commercial_storage_bucket(p_bucket text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT p_bucket=ANY(ARRAY['quote-pdfs','quote-materials','marketing-attachments','surveys','order-attachments','order-variation-documents','computi','documenti-smart','silvio-uploads','email-attachments','campo-rapportini','firme-tecnici','sr-progetti','fv-progetti']) $$;
CREATE FUNCTION private.commercial_storage_path_company(p_bucket text,p_path text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT id FROM public.companies WHERE id=private.commercial_storage_uuid(split_part(p_path,'/',CASE
 WHEN p_bucket='documenti-smart' AND split_part(p_path,'/',1)='captures' OR p_bucket='quote-pdfs' AND split_part(p_path,'/',1)='bagno' THEN 2 ELSE 1 END))
$$;
CREATE FUNCTION private.commercial_storage_advanced(p_company uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company) OR EXISTS(SELECT 1 FROM public.marketing_calendars WHERE company_id=p_company AND booking_settings IS NOT NULL AND booking_settings<>'null'::jsonb)
$$;
CREATE FUNCTION private.commercial_storage_source_table(p_type text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE p_type WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'contact' THEN 'marketing_contacts' WHEN 'survey' THEN 'surveys' WHEN 'signature_request' THEN 'signature_requests' WHEN 'order_item' THEN 'order_items' WHEN 'purchase_order' THEN 'purchase_orders' WHEN 'sal' THEN 'appalto_sal' WHEN 'personal_upload' THEN 'profiles' WHEN 'company_catalog' THEN 'companies' ELSE CASE WHEN p_type=ANY(ARRAY['quotes','orders','marketing_opportunities','marketing_contacts','appointments','surveys','survey_media','tasks','invoices','marketing_documents','signature_requests','order_attachments','order_item_attachments','order_items','purchase_orders','appalto_sal','computo_uploads','document_analysis_results','documento_sessioni','contratti_subappalto','ordini_variazione','fv_progetti','sr_progetti','sr_preventivi','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','fv_template_pdf','sr_template_pdf','quote_pdf_materials','email_outbox','email_inbox','rapportini','rapportini_lavoro','order_work_reports','preventivo_da_foto_runs','computo_preventivo_drafts']) THEN p_type END END
$$;
CREATE FUNCTION private.commercial_storage_source(p_actor uuid,p_type text,p_id uuid,p_action text,p_company uuid DEFAULT NULL,p_depth int DEFAULT 0,p_seen text[] DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;r jsonb;company uuid:=p_company;parent_company uuid;fk record;parent jsonb;token text;seen text[]:=p_seen;has_parent boolean:=false;financial boolean;found_group boolean:=false;module_key text;shadow record;assigned_only boolean;contact_doc jsonb;action text:=CASE p_action WHEN 'select' THEN 'view' WHEN 'insert' THEN 'create' WHEN 'update' THEN 'edit' ELSE p_action END;
BEGIN
 IF p_actor IS NULL OR p_id IS NULL OR p_depth>12 OR action IS NULL OR action NOT IN('view','view_values','create','edit','delete') THEN RETURN jsonb_build_object('allowed',false);END IF;
 IF p_type='signature_group' THEN
  IF to_regclass('public.signature_requests') IS NULL THEN RETURN jsonb_build_object('allowed',false);END IF;
  FOR r IN EXECUTE 'SELECT to_jsonb(x) FROM public.signature_requests x WHERE gruppo_firma_id=$1' USING p_id LOOP
   found_group:=true;parent:=private.commercial_storage_source(p_actor,'signature_requests',(r->>'id')::uuid,action,company,p_depth+1,seen);
   IF parent->>'allowed'<>'true' THEN RETURN jsonb_build_object('allowed',false);END IF;
   parent_company:=private.commercial_storage_uuid(parent->>'company_id');IF company IS NOT NULL AND company<>parent_company THEN RETURN jsonb_build_object('allowed',false);END IF;company:=parent_company;
  END LOOP;RETURN jsonb_build_object('allowed',found_group,'company_id',company);
 END IF;
 tab:=private.commercial_storage_source_table(p_type);IF tab IS NULL OR to_regclass('public.'||tab) IS NULL THEN RETURN jsonb_build_object('allowed',false);END IF;
 token:=tab||':'||p_id::text;IF token=ANY(seen) THEN RETURN jsonb_build_object('allowed',true,'company_id',company);END IF;seen:=array_append(seen,token);
 EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE %I=$1',tab,CASE WHEN tab IN('fv_template_pdf','sr_template_pdf') AND NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=tab AND column_name='id') THEN 'company_id' ELSE 'id' END) INTO r USING p_id;
 IF r IS NULL OR r->>'deleted_at' IS NOT NULL THEN RETURN jsonb_build_object('allowed',false);END IF;
 IF p_type='personal_upload' THEN
  company:=coalesce(company,private.commercial_storage_uuid(r->>'company_id'));
  RETURN jsonb_build_object('allowed',private.commercial_member(p_actor,company) AND(p_actor=p_id OR private.commercial_admin(p_actor,company)),'company_id',company);
 END IF;
 parent_company:=CASE WHEN tab='companies' THEN p_id ELSE private.commercial_storage_uuid(r->>'company_id') END;
 IF company IS NOT NULL AND parent_company IS NOT NULL AND company<>parent_company THEN RETURN jsonb_build_object('allowed',false);END IF;company:=coalesce(company,parent_company);
 financial:=tab=ANY(ARRAY['quotes','orders','invoices','signature_requests','appalto_sal','contratti_subappalto','ordini_variazione','fv_progetti','sr_progetti','sr_preventivi','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts']);
 IF tab='marketing_opportunities' THEN
  IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company AND resource_type='pipeline' AND resource_id=private.commercial_storage_uuid(r->>'pipeline_id')) AND(NOT private.commercial_opportunity_visible(p_actor,company,p_id) OR NOT coalesce((private.commercial_decision(p_actor,company,'pipeline',private.commercial_storage_uuid(r->>'pipeline_id'),action)->>'allowed')::boolean,false)) THEN RETURN jsonb_build_object('allowed',false);END IF;
  r:=r||jsonb_build_object('commercial_opportunity_id',p_id);
 END IF;
 -- Traverse only actual database foreign keys into known commercial parents.
 FOR fk IN SELECT a.attname AS field,c.relname AS parent_table,pa.attname AS parent_key FROM pg_constraint k JOIN pg_class c ON c.oid=k.confrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1] JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=k.confkey[1] WHERE k.conrelid=to_regclass('public.'||tab) AND k.contype='f' AND cardinality(k.conkey)=1 AND n.nspname='public' AND pa.attname='id' AND c.relname NOT IN('companies','profiles','quote_pdf_materials','preventivo_da_foto_runs') AND NOT(tab='quotes' AND c.relname='computo_uploads') AND private.commercial_storage_source_table(c.relname) IS NOT NULL LOOP
  IF r->>fk.field IS NULL THEN CONTINUE;END IF;has_parent:=true;
  parent:=private.commercial_storage_source(p_actor,fk.parent_table,private.commercial_storage_uuid(r->>fk.field),action,company,p_depth+1,seen);
  IF parent->>'allowed'<>'true' THEN RETURN jsonb_build_object('allowed',false);END IF;
  IF financial AND action<>'view_values' THEN parent:=private.commercial_storage_source(p_actor,fk.parent_table,private.commercial_storage_uuid(r->>fk.field),'view_values',company,p_depth+1,seen);IF parent->>'allowed'<>'true' THEN RETURN jsonb_build_object('allowed',false);END IF;END IF;
  parent_company:=private.commercial_storage_uuid(parent->>'company_id');IF company IS NOT NULL AND parent_company IS NOT NULL AND company<>parent_company THEN RETURN jsonb_build_object('allowed',false);END IF;company:=coalesce(company,parent_company);
 END LOOP;
 IF tab='preventivo_da_foto_runs' THEN
  found_group:=false;FOR shadow IN SELECT id FROM public.quotes WHERE ai_pdf_run_id=p_id AND company_id=company LOOP
   found_group:=true;parent:=private.commercial_storage_source(p_actor,'quotes',shadow.id,action,company,p_depth+1,seen);IF parent->>'allowed'<>'true' THEN RETURN jsonb_build_object('allowed',false);END IF;
  END LOOP;IF NOT found_group AND private.commercial_storage_advanced(company) THEN RETURN jsonb_build_object('allowed',false);END IF;
 END IF;
 IF tab='quotes' AND r->>'source'~'^modulo:(fv|sr|rst|bagni|tetti|clm|ele|idr|pav|pis|computo):[0-9a-f-]{36}$' THEN
  module_key:=split_part(r->>'source',':',2);parent_company:=company;
  parent:=private.commercial_storage_source(p_actor,CASE module_key WHEN 'fv' THEN 'fv_progetti' WHEN 'sr' THEN 'sr_progetti' WHEN 'rst' THEN 'rst_progetti' WHEN 'bagni' THEN 'bgn_progetti' WHEN 'tetti' THEN 'tet_progetti' WHEN 'computo' THEN 'computo_preventivo_drafts' ELSE module_key||'_progetti' END,private.commercial_storage_uuid(split_part(r->>'source',':',3)),action,company,p_depth+1,seen);
  IF parent->>'allowed'<>'true' THEN RETURN jsonb_build_object('allowed',false);END IF;
 END IF;
 IF tab=ANY(ARRAY['fv_progetti','sr_progetti','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts']) THEN
  module_key:=CASE tab WHEN 'bgn_progetti' THEN 'bagni' WHEN 'tet_progetti' THEN 'tetti' WHEN 'computo_preventivo_drafts' THEN 'computo' ELSE split_part(tab,'_',1) END;
  IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='quotes' AND column_name='source') THEN
   FOR shadow IN SELECT id FROM public.quotes WHERE source='modulo:'||module_key||':'||p_id::text AND company_id=company LOOP
    parent:=private.commercial_storage_source(p_actor,'quotes',shadow.id,action,company,p_depth+1,seen);IF parent->>'allowed'<>'true' THEN RETURN jsonb_build_object('allowed',false);END IF;
   END LOOP;
  END IF;
 END IF;
 IF NOT private.commercial_member(p_actor,company) THEN RETURN jsonb_build_object('allowed',false);END IF;
 IF NOT private.commercial_admin(p_actor,company) THEN
  SELECT coalesce(sp.only_assigned,false) INTO assigned_only FROM public.staff_permissions sp WHERE sp.user_id=p_actor AND sp.company_id=company;
  IF coalesce(assigned_only,false) AND tab=ANY(ARRAY['fv_progetti','sr_progetti','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts']) AND r->>'created_by' IS DISTINCT FROM p_actor::text AND NOT EXISTS(SELECT 1 FROM public.teams t JOIN public.team_members m ON m.team_id=t.id AND m.company_id=t.company_id WHERE t.company_id=company AND t.leader_id=p_actor AND m.user_id::text=r->>'created_by') THEN RETURN jsonb_build_object('allowed',false);END IF;
  IF coalesce(assigned_only,false) AND tab='marketing_contacts' AND NOT coalesce(p_actor::text IN(r->>'assigned_to',r->>'call_center_id',r->>'follower_id'),false) AND NOT EXISTS(SELECT 1 FROM public.teams t JOIN public.team_members m ON m.team_id=t.id AND m.company_id=t.company_id WHERE t.company_id=company AND t.leader_id=p_actor AND m.user_id::text=r->>'assigned_to') AND NOT EXISTS(SELECT 1 FROM public.marketing_opportunities o WHERE o.company_id=company AND o.contact_id=p_id AND o.deleted_at IS NULL AND private.commercial_opportunity_visible(p_actor,company,o.id)) THEN RETURN jsonb_build_object('allowed',false);END IF;
 END IF;

 IF tab IN('companies','quote_pdf_materials','sr_template_pdf','fv_template_pdf') THEN RETURN jsonb_build_object('allowed',action IN('view','view_values') OR private.commercial_admin(p_actor,company),'company_id',company);END IF;
 -- A scan/capture with only an owner/company field does not prove a commercial parent.
 IF tab IN('document_analysis_results','computo_uploads') AND NOT has_parent AND private.commercial_storage_advanced(company) THEN RETURN jsonb_build_object('allowed',false,'company_id',company);END IF;
 IF NOT private.commercial_ancestor_allowed(p_actor,company,r,action) THEN RETURN jsonb_build_object('allowed',false,'company_id',company);END IF;
 financial:=tab=ANY(ARRAY['quotes','orders','invoices','signature_requests','appalto_sal','contratti_subappalto','ordini_variazione','fv_progetti','sr_progetti','sr_preventivi','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts']);
 IF financial AND NOT private.commercial_ancestor_allowed(p_actor,company,r,'view_values') THEN RETURN jsonb_build_object('allowed',false,'company_id',company);END IF;
 IF action IN('create','edit','delete') AND NOT private.commercial_admin(p_actor,company) AND EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id=p_actor AND company_id=company AND sola_lettura) THEN RETURN jsonb_build_object('allowed',false,'company_id',company);END IF;
 RETURN jsonb_build_object('allowed',true,'company_id',company);
END $$;
-- Return only sources whose IDs come from an understood path and exist in the DB.
CREATE FUNCTION private.commercial_storage_path_sources(p_bucket text,p_path text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE p text[]:=string_to_array(p_path,'/');id uuid;kind text;company uuid;result jsonb:='[]';base text;
BEGIN
 IF p_bucket='quote-pdfs' THEN
  company:=private.commercial_storage_uuid(p[1]);
  IF p[1]='bagno' AND coalesce(array_length(p,1),0)=4 AND p[4]~'^[a-f0-9]{64}-[a-f0-9]{64}\.pdf$' THEN
   company:=private.commercial_storage_uuid(p[2]);id:=private.commercial_storage_uuid(p[3]);kind:='bgn_progetti';
  ELSIF p[2] IN('preventivi','contratti-carta') THEN
   base:=p[3];IF base~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN id:=base::uuid;kind:='quotes';
   ELSIF base~* '^(fv|sr|rst|bagni|bgn|tetti|tet|clm|ele|idr|pav|pis)-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN id:=right(base,36)::uuid;kind:=CASE split_part(base,'-',1) WHEN 'fv' THEN 'fv_progetti' WHEN 'sr' THEN 'sr_progetti' WHEN 'rst' THEN 'rst_progetti' WHEN 'bagni' THEN 'bgn_progetti' WHEN 'bgn' THEN 'bgn_progetti' WHEN 'tetti' THEN 'tet_progetti' WHEN 'tet' THEN 'tet_progetti' WHEN 'clm' THEN 'clm_progetti' WHEN 'ele' THEN 'ele_progetti' WHEN 'idr' THEN 'idr_progetti' WHEN 'pav' THEN 'pav_progetti' WHEN 'pis' THEN 'pis_progetti' END;END IF;
  ELSIF p[2]='richieste' THEN id:=private.commercial_storage_uuid(regexp_replace(p[3],'\.pdf$',''));kind:='signature_requests';
  ELSIF p[2]='firmati' THEN base:=regexp_replace(p[3],'\.pdf$','');IF base LIKE 'gruppo-%' THEN id:=private.commercial_storage_uuid(substring(base from 8));kind:='signature_group';ELSE id:=private.commercial_storage_uuid(base);kind:='signature_requests';END IF;
  ELSIF p[2]='rendiconti' THEN id:=private.commercial_storage_uuid(p[3]);kind:='appalto_sal';END IF;
 ELSIF p_bucket='surveys' THEN company:=private.commercial_storage_uuid(p[1]);id:=private.commercial_storage_uuid(p[2]);kind:='surveys';
 ELSIF p_bucket='campo-rapportini' THEN company:=private.commercial_storage_uuid(p[1]);id:=private.commercial_storage_uuid(p[2]);kind:='orders';
 ELSIF p_bucket='firme-tecnici' AND p_path~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-' THEN id:=substring(p_path from 1 for 36)::uuid;kind:='orders';
 ELSIF p_bucket IN('order-attachments','order-variation-documents') THEN
  IF p[1]='orders' THEN id:=private.commercial_storage_uuid(p[2]);kind:='orders';
  ELSIF p[1]='oda' THEN id:=private.commercial_storage_uuid(p[2]);kind:='purchase_orders';
  ELSIF p[2]='ai-contratti' THEN id:=private.commercial_storage_uuid(p[1]);kind:='orders';
  ELSIF coalesce(array_length(p,1),0)>=3 THEN company:=private.commercial_storage_uuid(p[1]);id:=private.commercial_storage_uuid(p[2]);kind:='order_items';
  ELSE id:=private.commercial_storage_uuid(p[1]);kind:='order_items';END IF;
 END IF;
 IF id IS NOT NULL AND kind IS NOT NULL THEN result:=jsonb_build_array(jsonb_build_object('source_type',kind,'source_id',id,'company_id',company));END IF;RETURN result;
EXCEPTION WHEN invalid_text_representation OR invalid_parameter_value THEN RETURN '[]';
END $$;
CREATE FUNCTION private.commercial_storage_decision(p_actor uuid,p_bucket text,p_path text,p_action text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE item jsonb;decision jsonb;company uuid;known boolean:=false;link private.commercial_storage_links;personal_has_parent boolean;prefix uuid;actor_has_advanced boolean;
BEGIN
 IF p_actor IS NULL OR p_path IS NULL OR p_path='' OR p_path~'(^|/)\.\.(/|$)' OR p_path LIKE '%\\%' OR p_action IS NULL OR p_action NOT IN('view','create','edit','delete') THEN RETURN false;END IF;
 IF NOT private.commercial_storage_bucket(p_bucket) THEN RETURN true;END IF;
 prefix:=private.commercial_storage_path_company(p_bucket,p_path);
 IF prefix IS NOT NULL AND NOT private.commercial_member(p_actor,prefix) THEN RETURN false;END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(private.commercial_storage_path_sources(p_bucket,p_path)) LOOP
  known:=true;decision:=private.commercial_storage_source(p_actor,item->>'source_type',(item->>'source_id')::uuid,p_action,private.commercial_storage_uuid(item->>'company_id'));
  IF decision->>'allowed'<>'true' THEN RETURN false;END IF;
  IF prefix IS NOT NULL AND prefix IS DISTINCT FROM private.commercial_storage_uuid(decision->>'company_id') THEN RETURN false;END IF;
  IF company IS NOT NULL AND company IS DISTINCT FROM private.commercial_storage_uuid(decision->>'company_id') THEN RETURN false;END IF;company:=private.commercial_storage_uuid(decision->>'company_id');
 END LOOP;
 SELECT EXISTS(SELECT 1 FROM private.commercial_storage_links WHERE bucket_id=p_bucket AND object_path=p_path AND source_type NOT IN('personal_upload','company_catalog') AND origin_table<>'__stage') INTO personal_has_parent;
 FOR link IN SELECT * FROM private.commercial_storage_links WHERE bucket_id=p_bucket AND object_path=p_path LOOP
  known:=true;IF prefix IS NOT NULL AND prefix IS DISTINCT FROM link.company_id THEN RETURN false;END IF;IF company IS NOT NULL AND company<>link.company_id THEN RETURN false;END IF;company:=link.company_id;
  IF link.staged_until IS NOT NULL AND link.finalized_at IS NULL THEN
   IF link.staged_until<=now() OR p_actor IS DISTINCT FROM link.created_by THEN RETURN false;END IF;
  END IF;
  -- Personal staging never bypasses a later commercial parent. Every registered
  -- parent is checked below; once finalized, scratch provenance only fixes tenant.
  IF link.source_type='personal_upload' AND personal_has_parent AND link.finalized_at IS NOT NULL THEN
   IF NOT private.commercial_member(p_actor,company) THEN RETURN false;END IF;
  ELSE
   decision:=private.commercial_storage_source(p_actor,link.source_type,link.source_id,p_action,company);IF decision->>'allowed'<>'true' THEN RETURN false;END IF;
  END IF;
 END LOOP;
 IF known THEN RETURN private.commercial_member(p_actor,company);END IF;
 -- A company prefix is an identity check only, never a private-resource grant.
 prefix:=private.commercial_storage_uuid(split_part(p_path,'/',CASE WHEN p_bucket='documenti-smart' AND split_part(p_path,'/',1)='captures' THEN 2 ELSE 1 END));
 IF EXISTS(SELECT 1 FROM public.companies c WHERE c.id=prefix) THEN RETURN private.commercial_member(p_actor,prefix) AND NOT private.commercial_storage_advanced(prefix);END IF;
 -- User-only historical paths cannot establish which MCA company owns the file.
 -- Preserve legacy access only when none of this actor's companies is advanced.
 SELECT EXISTS(SELECT 1 FROM public.companies c WHERE private.commercial_member(p_actor,c.id) AND private.commercial_storage_advanced(c.id)) INTO actor_has_advanced;
 IF actor_has_advanced THEN RETURN false;END IF;
 RETURN prefix=p_actor AND EXISTS(SELECT 1 FROM public.profiles WHERE id=p_actor AND NOT coalesce(is_blocked,false));
END $$;
CREATE FUNCTION public.commercial_storage_access(p_bucket text,p_path text,p_action text DEFAULT 'view') RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT private.commercial_storage_decision(auth.uid(),p_bucket,p_path,p_action) $$;
CREATE FUNCTION public.commercial_storage_service_decision(p_actor_id uuid,p_bucket text,p_path text,p_action text DEFAULT 'view') RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT jsonb_build_object('allowed',private.commercial_storage_decision(p_actor_id,p_bucket,p_path,p_action)) $$;
REVOKE ALL ON FUNCTION public.commercial_storage_access(text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_storage_access(text,text,text) TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.commercial_storage_service_decision(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_storage_service_decision(uuid,text,text,text) TO service_role;
CREATE POLICY commercial_storage_select ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_storage_access(bucket_id,name,'view'));
CREATE POLICY commercial_storage_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(public.commercial_storage_access(bucket_id,name,'create'));
CREATE POLICY commercial_storage_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated USING(public.commercial_storage_access(bucket_id,name,'edit')) WITH CHECK(public.commercial_storage_access(bucket_id,name,'edit'));
CREATE POLICY commercial_storage_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated USING(public.commercial_storage_access(bucket_id,name,'delete'));
CREATE FUNCTION public.commercial_storage_stage(p_company_id uuid,p_bucket text,p_path text,p_source_type text,p_source_id uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE decision jsonb;item jsonb;id uuid:=gen_random_uuid();existing private.commercial_storage_links;
BEGIN
 IF NOT private.commercial_storage_bucket(p_bucket) OR p_path IS NULL OR p_path='' OR length(p_path)>1500 OR p_path~'(^|/)\.\.(/|$)' OR p_path LIKE '%\\%' OR p_path LIKE '/%' OR p_path LIKE '%//%' THEN RAISE EXCEPTION 'Invalid storage target' USING ERRCODE='42501';END IF;
 IF private.commercial_storage_path_company(p_bucket,p_path) IS NOT NULL AND private.commercial_storage_path_company(p_bucket,p_path) IS DISTINCT FROM p_company_id THEN RAISE EXCEPTION 'Storage path company mismatch' USING ERRCODE='42501';END IF;
 decision:=private.commercial_storage_source(auth.uid(),p_source_type,p_source_id,'create',p_company_id);IF decision->>'allowed'<>'true' OR private.commercial_storage_uuid(decision->>'company_id') IS DISTINCT FROM p_company_id THEN RAISE EXCEPTION 'Storage source denied' USING ERRCODE='42501';END IF;
 IF p_source_type='personal_upload' AND p_source_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Personal source denied' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('commercial-storage:'||p_bucket||':'||p_path,0));
 IF EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id=p_bucket AND name=p_path) THEN
  SELECT * INTO existing FROM private.commercial_storage_links WHERE bucket_id=p_bucket AND object_path=p_path AND company_id=p_company_id AND source_type=p_source_type AND source_id=p_source_id AND origin_table='__stage' AND created_by=auth.uid() LIMIT 1;
  IF FOUND AND private.commercial_storage_decision(auth.uid(),p_bucket,p_path,'create') THEN RETURN existing.origin_id;END IF;
  -- Historical deterministic paths can retry an unchanged, actual parent binding.
  -- This never adds a new source or converts an existing object to personal.
  IF p_source_type<>'personal_upload' AND private.commercial_storage_decision(auth.uid(),p_bucket,p_path,'create') THEN
   IF EXISTS(SELECT 1 FROM private.commercial_storage_links l WHERE l.bucket_id=p_bucket AND l.object_path=p_path AND l.company_id=p_company_id AND private.commercial_storage_source_table(l.source_type)=private.commercial_storage_source_table(p_source_type) AND l.source_id=p_source_id) OR EXISTS(SELECT 1 FROM jsonb_array_elements(private.commercial_storage_path_sources(p_bucket,p_path))x WHERE private.commercial_storage_source_table(x->>'source_type')=private.commercial_storage_source_table(p_source_type) AND private.commercial_storage_uuid(x->>'source_id')=p_source_id) THEN RETURN p_source_id;END IF;
  END IF;
  RAISE EXCEPTION 'Storage target cannot be rebound' USING ERRCODE='42501';
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(private.commercial_storage_path_sources(p_bucket,p_path)) LOOP
  decision:=private.commercial_storage_source(auth.uid(),item->>'source_type',(item->>'source_id')::uuid,'create',private.commercial_storage_uuid(item->>'company_id'));
  IF decision->>'allowed'<>'true' OR private.commercial_storage_uuid(decision->>'company_id') IS DISTINCT FROM p_company_id THEN RAISE EXCEPTION 'Storage path parent denied' USING ERRCODE='42501';END IF;
 END LOOP;
 SELECT * INTO existing FROM private.commercial_storage_links WHERE bucket_id=p_bucket AND object_path=p_path LIMIT 1;
 IF FOUND THEN
  IF existing.origin_table<>'__stage' OR existing.source_type<>p_source_type OR existing.source_id<>p_source_id OR existing.company_id<>p_company_id OR existing.created_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Storage target already bound' USING ERRCODE='42501';END IF;RETURN existing.origin_id;
 END IF;
 INSERT INTO private.commercial_storage_links(bucket_id,object_path,company_id,source_type,source_id,origin_table,origin_id,created_by,staged_until) VALUES(p_bucket,p_path,p_company_id,p_source_type,p_source_id,'__stage',id,auth.uid(),now()+interval '30 minutes');RETURN id;
END $$;
REVOKE ALL ON FUNCTION public.commercial_storage_stage(uuid,text,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_storage_stage(uuid,text,text,text,uuid) TO authenticated;
-- Decode metadata URLs once. Raw Storage object names are never URL-decoded.
CREATE FUNCTION private.commercial_storage_decode(p_text text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE b bytea:=''::bytea;i int:=1;c text;
BEGIN
 WHILE i<=length(p_text) LOOP c:=substring(p_text from i for 1);IF c='%' AND substring(p_text from i+1 for 2)~'^[0-9a-fA-F]{2}$' THEN b:=b||decode(substring(p_text from i+1 for 2),'hex');i:=i+3;ELSE b:=b||convert_to(c,'UTF8');i:=i+1;END IF;END LOOP;RETURN convert_from(b,'UTF8');
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
CREATE FUNCTION private.commercial_storage_reference(p_value text,p_default_bucket text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE value text:=p_value;bucket text;path text;pos int;
BEGIN
 IF value IS NULL OR value='' OR value LIKE 'data:%' THEN RETURN NULL;END IF;
 IF value~'^https?://' THEN
  IF value NOT LIKE '%/storage/v1/object/%' THEN RETURN NULL;END IF;
  value:=split_part(split_part(value,'/storage/v1/object/',2),'?',1);value:=regexp_replace(value,'^(public|sign|authenticated)/','');value:=private.commercial_storage_decode(value);
 END IF;
 value:=regexp_replace(value,'^/','');bucket:=split_part(value,'/',1);
 IF private.commercial_storage_bucket(bucket) THEN path:=substring(value from length(bucket)+2);
 ELSIF private.commercial_storage_bucket(p_default_bucket) AND value!~'^[a-zA-Z]+://' THEN bucket:=p_default_bucket;path:=value;
 ELSE RETURN NULL;END IF;
 IF path IS NULL OR path='' OR path~'(^|/)\.\.(/|$)' THEN RETURN NULL;END IF;RETURN jsonb_build_object('bucket',bucket,'path',path);
END $$;
CREATE FUNCTION private.commercial_storage_references(p_value jsonb,p_default_bucket text,p_key text DEFAULT '',p_depth int DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE result jsonb:='[]';k text;v jsonb;ref jsonb;bucket text;key_relevant boolean;
BEGIN
 IF p_depth>16 OR p_value IS NULL THEN RETURN result;END IF;
 IF jsonb_typeof(p_value)='object' THEN
  bucket:=coalesce(p_value->>'bucket',p_value->>'storage_bucket',p_default_bucket);
  IF p_value->>'path' IS NOT NULL AND private.commercial_storage_bucket(bucket) THEN ref:=private.commercial_storage_reference(p_value->>'path',bucket);IF ref IS NOT NULL THEN result:=result||jsonb_build_array(ref);END IF;END IF;
  FOR k,v IN SELECT key,value FROM jsonb_each(p_value)
   WHERE key NOT IN('raw_text','raw_extracted_json','structured_fields','related_entities','extraction_error','description','notes','internal_notes')
   AND(jsonb_typeof(value) IN('object','array') OR(jsonb_typeof(value)='string' AND(key~'(^|_)(path|url|paths|urls)$' OR key IN('src','file_url','documento_path','signed_pdf_path','pdf_report_url','accettato_allegato_path','thumbnail_url','foto','storagePath')))) LOOP
   result:=result||private.commercial_storage_references(v,bucket,k,p_depth+1);
  END LOOP;
 ELSIF jsonb_typeof(p_value)='array' THEN
  key_relevant:=p_key~'(^|_)(path|url|paths|urls)$' OR p_key IN('src','file_url','documento_path','signed_pdf_path','pdf_report_url','accettato_allegato_path','thumbnail_url','foto','storagePath');
  FOR v IN SELECT value FROM jsonb_array_elements(p_value)
   WHERE jsonb_typeof(value) IN('object','array') OR(key_relevant AND jsonb_typeof(value)='string') LOOP
   result:=result||private.commercial_storage_references(v,p_default_bucket,p_key,p_depth+1);
  END LOOP;
 ELSIF jsonb_typeof(p_value)='string' AND(p_key~'(^|_)(path|url|paths|urls)$' OR p_key IN('src','file_url','documento_path','signed_pdf_path','pdf_report_url','accettato_allegato_path','thumbnail_url','foto','storagePath')) THEN
  ref:=private.commercial_storage_reference(p_value#>>'{}',p_default_bucket);IF ref IS NOT NULL THEN result:=jsonb_build_array(ref);END IF;
 END IF;RETURN result;
END $$;
-- Every default-bucket-free reference needs a literal known bucket or the
-- literal Storage URL marker after JSONB normalization. This broad serialized
-- predicate can have false positives; it must never exclude a real reference.
CREATE FUNCTION private.commercial_storage_qualified_pattern() RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT $storage_candidate$quote-pdfs|quote-materials|marketing-attachments|surveys|order-attachments|order-variation-documents|computi|documenti-smart|silvio-uploads|email-attachments|campo-rapportini|firme-tecnici|sr-progetti|fv-progetti|/storage/v1/object/$storage_candidate$
$$;
CREATE FUNCTION private.commercial_storage_qualified_candidate(p_value jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce((p_value::text) OPERATOR(pg_catalog.~) private.commercial_storage_qualified_pattern(),false)
$$;
CREATE FUNCTION private.commercial_storage_company(p_table text,p_row jsonb,p_depth int DEFAULT 0,p_seen text[] DEFAULT '{}') RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE company uuid;fk record;r jsonb;token text;
BEGIN
 IF p_depth>12 OR p_row IS NULL THEN RETURN NULL;END IF;company:=private.commercial_storage_uuid(p_row->>'company_id');IF company IS NOT NULL THEN RETURN company;END IF;
 FOR fk IN SELECT a.attname field,c.relname parent_table,pa.attname parent_key FROM pg_constraint k JOIN pg_class c ON c.oid=k.confrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1] JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=k.confkey[1] WHERE k.conrelid=to_regclass('public.'||p_table) AND k.contype='f' AND cardinality(k.conkey)=1 AND n.nspname='public' AND pa.attname='id' AND private.commercial_storage_source_table(c.relname) IS NOT NULL LOOP
  IF p_row->>fk.field IS NULL THEN CONTINUE;END IF;token:=fk.parent_table||':'||(p_row->>fk.field);IF token=ANY(p_seen) THEN CONTINUE;END IF;
  EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',fk.parent_table) INTO r USING private.commercial_storage_uuid(p_row->>fk.field);
  company:=private.commercial_storage_company(fk.parent_table,r,p_depth+1,array_append(p_seen,token));IF company IS NOT NULL THEN RETURN company;END IF;
 END LOOP;RETURN NULL;
END $$;
CREATE FUNCTION private.commercial_storage_default_bucket(p_table text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE p_table WHEN 'quotes' THEN 'quote-pdfs' WHEN 'signature_requests' THEN 'quote-pdfs' WHEN 'appalto_sal' THEN 'quote-pdfs' WHEN 'contratti_subappalto' THEN 'quote-pdfs' WHEN 'ordini_variazione' THEN 'quote-pdfs' WHEN 'quote_pdf_materials' THEN 'quote-materials' WHEN 'computo_preventivo_drafts' THEN 'quote-materials' WHEN 'marketing_documents' THEN 'marketing-attachments' WHEN 'survey_media' THEN 'surveys' WHEN 'surveys' THEN 'surveys' WHEN 'order_attachments' THEN 'order-attachments' WHEN 'order_item_attachments' THEN 'order-attachments' WHEN 'purchase_orders' THEN 'order-attachments' WHEN 'computo_uploads' THEN 'computi' WHEN 'document_analysis_results' THEN 'documenti-smart' WHEN 'preventivo_da_foto_runs' THEN 'documenti-smart' WHEN 'fv_template_pdf' THEN 'fv-progetti' WHEN 'sr_template_pdf' THEN 'sr-progetti' WHEN 'fv_progetti' THEN 'fv-progetti' WHEN 'sr_progetti' THEN 'sr-progetti' WHEN 'sr_preventivi' THEN 'sr-progetti' WHEN 'rst_progetti' THEN 'quote-pdfs' WHEN 'bgn_progetti' THEN 'quote-pdfs' WHEN 'tet_progetti' THEN 'quote-pdfs' WHEN 'clm_progetti' THEN 'quote-pdfs' WHEN 'ele_progetti' THEN 'quote-pdfs' WHEN 'idr_progetti' THEN 'quote-pdfs' WHEN 'pav_progetti' THEN 'quote-pdfs' WHEN 'pis_progetti' THEN 'quote-pdfs' WHEN 'email_outbox' THEN 'email-attachments' WHEN 'email_inbox' THEN 'email-attachments' WHEN 'rapportini' THEN 'campo-rapportini' WHEN 'rapportini_lavoro' THEN 'campo-rapportini' WHEN 'order_work_reports' THEN 'campo-rapportini' END
$$;
CREATE FUNCTION private.commercial_storage_row_references(p_table text,p_row jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE refs jsonb;item jsonb;company uuid;id uuid;file uuid;
BEGIN
 refs:=private.commercial_storage_references(p_row,private.commercial_storage_default_bucket(p_table));
 IF p_table='computo_preventivo_drafts' THEN
  company:=private.commercial_storage_uuid(p_row->>'company_id');id:=private.commercial_storage_uuid(p_row->>'id');
  IF company IS NOT NULL AND id IS NOT NULL AND jsonb_typeof(p_row->'payload'->'allegati')='array' THEN
   FOR item IN SELECT value FROM jsonb_array_elements(p_row->'payload'->'allegati') LOOP file:=private.commercial_storage_uuid(item->>'id');IF file IS NOT NULL THEN refs:=refs||jsonb_build_array(jsonb_build_object('bucket','quote-materials','path',company::text||'/computo-preventivi/'||id::text||'/'||file::text));END IF;END LOOP;
  END IF;
 END IF;RETURN refs;
END $$;
CREATE FUNCTION private.commercial_storage_register(p_table text,p_row jsonb,p_validate_actor boolean DEFAULT true,p_parent_action text DEFAULT 'edit') RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE refs jsonb;ref jsonb;company uuid;id uuid;bucket text;path text;count_refs int:=0;input jsonb;tab text;field text;decision jsonb;actor uuid:=auth.uid();integrity_error text;prefix uuid;
BEGIN
 IF private.commercial_storage_source_table(p_table) IS NULL THEN RETURN 0;END IF;
 company:=private.commercial_storage_company(p_table,p_row);id:=coalesce(private.commercial_storage_uuid(p_row->>'id'),CASE WHEN p_table IN('fv_template_pdf','sr_template_pdf') THEN company END);
 IF company IS NULL OR id IS NULL THEN RETURN 0;END IF;
 -- A classifier's free JSON is not a relationship grant. Such new uploads need
 -- staging; only a later real quote/order/survey reference can finalize them.
 IF p_table='document_analysis_results' THEN RETURN 0;END IF;
 IF p_table='preventivo_da_foto_runs' AND NOT EXISTS(SELECT 1 FROM public.quotes q WHERE q.ai_pdf_run_id=private.commercial_storage_uuid(p_row->>'id') AND q.company_id=company) THEN RETURN 0;END IF;
 IF p_table='computo_uploads' AND coalesce(p_row->>'quote_id',p_row->>'order_id',p_row->>'variante_di',p_row->>'ripartizione_origine_id') IS NULL THEN RETURN 0;END IF;
 refs:=private.commercial_storage_row_references(p_table,p_row);
 -- Collect every understood reference before validation/insertion. A bad first
 -- parent must not hide a second input/module path from quarantine review.
 IF p_table='quotes' THEN
  FOREACH field IN ARRAY ARRAY['computo_upload_id','ai_pdf_run_id'] LOOP
   IF p_row->>field IS NULL THEN CONTINUE;END IF;tab:=CASE field WHEN 'computo_upload_id' THEN 'computo_uploads' ELSE 'preventivo_da_foto_runs' END;
   IF to_regclass('public.'||tab) IS NULL THEN CONTINUE;END IF;
   EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tab) INTO input USING private.commercial_storage_uuid(p_row->>field);
   IF input IS NULL OR private.commercial_storage_company(tab,input) IS DISTINCT FROM company THEN integrity_error:=coalesce(integrity_error,'Storage input parent mismatch');END IF;
   IF input IS NOT NULL THEN refs:=refs||private.commercial_storage_references(input,private.commercial_storage_default_bucket(tab));END IF;
  END LOOP;
 END IF;
 IF p_table='quotes' AND p_row->>'source'~'^modulo:(fv|sr|rst|bagni|tetti|clm|ele|idr|pav|pis|computo):[0-9a-f-]{36}$' THEN
  field:=split_part(p_row->>'source',':',2);tab:=CASE field WHEN 'fv' THEN 'fv_progetti' WHEN 'sr' THEN 'sr_progetti' WHEN 'rst' THEN 'rst_progetti' WHEN 'bagni' THEN 'bgn_progetti' WHEN 'tetti' THEN 'tet_progetti' WHEN 'computo' THEN 'computo_preventivo_drafts' ELSE field||'_progetti' END;
  IF to_regclass('public.'||tab) IS NULL THEN integrity_error:=coalesce(integrity_error,'Storage module parent unavailable');
  ELSE
   EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tab) INTO input USING private.commercial_storage_uuid(split_part(p_row->>'source',':',3));
   IF input IS NULL OR private.commercial_storage_company(tab,input) IS DISTINCT FROM company THEN integrity_error:=coalesce(integrity_error,'Storage module parent mismatch');END IF;
   IF input IS NOT NULL THEN refs:=refs||private.commercial_storage_row_references(tab,input);END IF;
  END IF;
 END IF;
 IF integrity_error IS NOT NULL THEN
  IF NOT p_validate_actor THEN RAISE EXCEPTION USING MESSAGE=integrity_error,ERRCODE='42501',DETAIL=jsonb_build_object('references',refs)::text;END IF;
  RAISE EXCEPTION USING MESSAGE=integrity_error,ERRCODE='42501';
 END IF;
 -- A recognized company prefix is a deny-only identity check, never a grant.
 -- Some UUID-leading formats contain an order/item/user ID instead: only an
 -- actual companies row establishes this particular mismatch condition.
 FOR ref IN SELECT value FROM(SELECT DISTINCT value FROM jsonb_array_elements(refs)) entries ORDER BY value->>'bucket',value->>'path' LOOP
  bucket:=ref->>'bucket';path:=ref->>'path';
  PERFORM pg_advisory_xact_lock(hashtextextended('commercial-storage:'||bucket||':'||path,0));
  IF p_validate_actor AND NOT private.commercial_system_writer() THEN
   IF NOT private.commercial_storage_decision(actor,bucket,path,'view') AND EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id=bucket AND name=path) THEN RAISE EXCEPTION 'Existing storage object is not accessible' USING ERRCODE='42501';END IF;
   decision:=private.commercial_storage_source(actor,p_table,id,p_parent_action,company);IF decision->>'allowed'<>'true' THEN RAISE EXCEPTION 'Storage reference parent denied' USING ERRCODE='42501';END IF;
  END IF;
  prefix:=private.commercial_storage_path_company(bucket,path);
  IF prefix IS DISTINCT FROM company AND EXISTS(SELECT 1 FROM public.companies c WHERE c.id=prefix) THEN
   IF NOT p_validate_actor THEN RAISE EXCEPTION 'Storage path company mismatch' USING ERRCODE='42501',DETAIL=jsonb_build_object('references',refs)::text;END IF;
   RAISE EXCEPTION 'Storage path company mismatch' USING ERRCODE='42501';
  END IF;
  IF EXISTS(SELECT 1 FROM private.commercial_storage_links WHERE bucket_id=bucket AND object_path=path AND(company_id<>company OR source_type='__quarantine')) OR EXISTS(SELECT 1 FROM private.commercial_storage_claims WHERE bucket_id=bucket AND object_path=path AND company_id<>company) THEN
   IF NOT p_validate_actor THEN RAISE EXCEPTION 'Storage reference company mismatch' USING ERRCODE='42501',DETAIL=jsonb_build_object('references',refs)::text;END IF;
   RAISE EXCEPTION 'Storage reference company mismatch' USING ERRCODE='42501';
  END IF;
 END LOOP;
 -- The complete preflight succeeded; only now may any reference become a link.
 FOR ref IN SELECT value FROM(SELECT DISTINCT value FROM jsonb_array_elements(refs)) entries ORDER BY value->>'bucket',value->>'path' LOOP
  bucket:=ref->>'bucket';path:=ref->>'path';
  INSERT INTO private.commercial_storage_links(bucket_id,object_path,company_id,source_type,source_id,origin_table,origin_id,created_by,finalized_at) VALUES(bucket,path,company,p_table,id,p_table,id,actor,now()) ON CONFLICT DO NOTHING;
  -- Staging provenance remains sticky. Finalization removes only temporary access
  -- rules; every source (including an earlier private source) still participates.
  UPDATE private.commercial_storage_links SET finalized_at=coalesce(finalized_at,now()) WHERE bucket_id=bucket AND object_path=path AND(source_type<>'personal_upload' OR created_by=actor);
  count_refs:=count_refs+1;
 END LOOP;RETURN count_refs;
END $$;
CREATE FUNCTION private.commercial_storage_metadata_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN PERFORM private.commercial_storage_register(TG_TABLE_NAME,to_jsonb(NEW),true,CASE WHEN TG_OP='INSERT' THEN 'create' ELSE 'edit' END);RETURN NULL;END $$;
CREATE FUNCTION public.commercial_storage_backfill(p_table text,p_after_id uuid DEFAULT NULL,p_limit int DEFAULT 500) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;key text;processed int:=0;linked int:=0;deferred int:=0;last_id uuid;company uuid;failure_message text;failure_reason text;failure_detail text;details jsonb;refs jsonb;ref jsonb;affected jsonb;item jsonb;prior record;sentinel uuid;prefix uuid;lim int:=greatest(1,least(coalesce(p_limit,500),2000));
BEGIN
 IF private.commercial_storage_source_table(p_table) IS NULL OR private.commercial_storage_default_bucket(p_table) IS NULL OR to_regclass('public.'||p_table) IS NULL THEN RAISE EXCEPTION 'Unsupported storage backfill source';END IF;
 key:=CASE WHEN EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name='id') THEN 'id' ELSE 'company_id' END;
 FOR r IN EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE($1 IS NULL OR %I>$1) ORDER BY %I LIMIT $2',p_table,key,key) USING p_after_id,lim LOOP
  processed:=processed+1;last_id:=private.commercial_storage_uuid(r->>key);
  BEGIN
   linked:=linked+private.commercial_storage_register(p_table,r,false);
   DELETE FROM private.commercial_storage_backfill_issues WHERE origin_table=p_table AND origin_id=last_id AND company_id=private.commercial_storage_company(p_table,r) AND NOT requires_review;
  EXCEPTION WHEN SQLSTATE '42501' THEN
   GET STACKED DIAGNOSTICS failure_message=MESSAGE_TEXT,failure_detail=PG_EXCEPTION_DETAIL;
   failure_reason:=CASE failure_message WHEN 'Storage module parent mismatch' THEN 'module_parent_mismatch' WHEN 'Storage module parent unavailable' THEN 'module_parent_unavailable' WHEN 'Storage input parent mismatch' THEN 'input_parent_mismatch' WHEN 'Storage input parent unavailable' THEN 'input_parent_unavailable' WHEN 'Storage reference company mismatch' THEN 'reference_company_mismatch' WHEN 'Storage path company mismatch' THEN 'path_company_mismatch' END;
   -- Permission failures and every other unexpected error must abort the batch.
   IF failure_reason IS NULL THEN RAISE;END IF;
   company:=private.commercial_storage_company(p_table,r);
   IF company IS NULL OR last_id IS NULL THEN RAISE;END IF;
   refs:=private.commercial_storage_row_references(p_table,r);
   IF coalesce(failure_detail,'')<>'' THEN
    -- DETAIL is generated only by the backfill register call, never returned
    -- from an authenticated metadata trigger. Do not copy it into issue rows.
    BEGIN details:=failure_detail::jsonb;
    EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'Storage quarantine detail invalid' USING ERRCODE='22023';END;
    IF jsonb_typeof(details)<>'object' OR jsonb_typeof(details->'references') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Storage quarantine detail invalid' USING ERRCODE='22023';END IF;
    refs:=refs||(details->'references');
   ELSIF failure_reason IN('reference_company_mismatch','path_company_mismatch') THEN
    RAISE EXCEPTION 'Storage quarantine detail unavailable' USING ERRCODE='22023';
   END IF;
   affected:=jsonb_build_array(jsonb_build_object('table',p_table,'id',last_id,'company',company,'reason',failure_reason,'review',jsonb_array_length(refs)>0));
   -- This runs OUTSIDE the failed row subtransaction. Reacquire all path locks
   -- deterministically and deny every understood path, not only the first one.
   FOR ref IN SELECT value FROM(SELECT DISTINCT value FROM jsonb_array_elements(refs)) entries ORDER BY value->>'bucket',value->>'path' LOOP
    IF jsonb_typeof(ref)<>'object' OR jsonb_typeof(ref->'bucket') IS DISTINCT FROM 'string' OR jsonb_typeof(ref->'path') IS DISTINCT FROM 'string'
       OR NOT private.commercial_storage_bucket(ref->>'bucket') OR coalesce(ref->>'path','')='' OR (ref-ARRAY['bucket','path'])<>'{}'::jsonb THEN
     RAISE EXCEPTION 'Storage quarantine reference invalid' USING ERRCODE='22023';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('commercial-storage:'||(ref->>'bucket')||':'||(ref->>'path'),0));
    FOR prior IN SELECT DISTINCT l.origin_table,l.origin_id,l.company_id FROM(
      SELECT origin_table,origin_id,company_id FROM private.commercial_storage_links WHERE bucket_id=ref->>'bucket' AND object_path=ref->>'path' AND source_type<>'__quarantine'
      UNION SELECT origin_table,origin_id,company_id FROM private.commercial_storage_claims WHERE bucket_id=ref->>'bucket' AND object_path=ref->>'path'
     ) l WHERE NOT(l.origin_table=p_table AND l.origin_id=last_id AND l.company_id=company) LOOP
     affected:=affected||jsonb_build_array(jsonb_build_object('table',prior.origin_table,'id',prior.origin_id,'company',prior.company_id,'reason','reference_company_mismatch','review',true));
    END LOOP;
    SELECT l.source_id INTO sentinel FROM private.commercial_storage_links l WHERE l.bucket_id=ref->>'bucket' AND l.object_path=ref->>'path' AND l.source_type='__quarantine' LIMIT 1;
    IF NOT FOUND THEN
     sentinel:=gen_random_uuid();
     INSERT INTO private.commercial_storage_links(bucket_id,object_path,company_id,source_type,source_id,origin_table,origin_id,finalized_at)
     VALUES(ref->>'bucket',ref->>'path',company,'__quarantine',sentinel,'__quarantine',sentinel,now());
    END IF;
    prefix:=private.commercial_storage_path_company(ref->>'bucket',ref->>'path');
    IF prefix IS DISTINCT FROM company AND EXISTS(SELECT 1 FROM public.companies c WHERE c.id=prefix) THEN
     affected:=affected||jsonb_build_array(jsonb_build_object('table','__quarantine','id',sentinel,'company',prefix,'reason','path_company_mismatch','review',true));
    END IF;
   END LOOP;
   FOR item IN SELECT DISTINCT value FROM jsonb_array_elements(affected) LOOP
    INSERT INTO private.commercial_storage_backfill_issues(origin_table,origin_id,company_id,reason,requires_review)
    VALUES(item->>'table',(item->>'id')::uuid,(item->>'company')::uuid,item->>'reason',(item->>'review')::boolean)
    ON CONFLICT(origin_table,origin_id,company_id) DO UPDATE SET reason=excluded.reason,last_seen_at=now(),attempts=private.commercial_storage_backfill_issues.attempts+1,
     requires_review=private.commercial_storage_backfill_issues.requires_review OR excluded.requires_review;
   END LOOP;
   deferred:=deferred+1;
  END;
 END LOOP;RETURN jsonb_build_object('processed',processed,'linked',linked,'deferred',deferred,'last_id',last_id,'done',processed<lim);
END $$;
REVOKE ALL ON FUNCTION public.commercial_storage_backfill(text,uuid,int) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_storage_backfill(text,uuid,int) TO service_role;
DO $$DECLARE t text;r jsonb;ref jsonb;refs jsonb;company uuid;id uuid;column_list text;qualified_pattern text:=private.commercial_storage_qualified_pattern();BEGIN
 -- Fence concurrent source writers before the census snapshot is acquired.
 FOR t IN SELECT unnest(ARRAY['quotes','signature_requests','appalto_sal','contratti_subappalto','ordini_variazione','quote_pdf_materials','marketing_documents','survey_media','surveys','order_attachments','order_item_attachments','purchase_orders','computo_uploads','document_analysis_results','preventivo_da_foto_runs','fv_template_pdf','sr_template_pdf','fv_progetti','sr_progetti','sr_preventivi','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts','email_outbox','email_inbox','rapportini','rapportini_lavoro','order_work_reports','orders','invoices','tasks','appointments','marketing_contacts','marketing_opportunities','order_items','documento_sessioni']) ORDER BY 1 LOOP
  IF to_regclass('public.'||t) IS NOT NULL THEN EXECUTE format('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE',t);END IF;
 END LOOP;
 -- Complete every source census before the first bounded registration batch.
 FOREACH t IN ARRAY ARRAY['quotes','signature_requests','appalto_sal','contratti_subappalto','ordini_variazione','quote_pdf_materials','marketing_documents','survey_media','surveys','order_attachments','order_item_attachments','purchase_orders','computo_uploads','document_analysis_results','preventivo_da_foto_runs','fv_template_pdf','sr_template_pdf','fv_progetti','sr_progetti','sr_preventivi','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts','email_outbox','email_inbox','rapportini','rapportini_lavoro','order_work_reports','orders','invoices','tasks','appointments','marketing_contacts','marketing_opportunities','order_items','documento_sessioni'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  -- Preserve every possible reference/container and resolver identity field,
  -- but do not serialize unrelated email bodies/line descriptions into JSON.
  SELECT string_agg(format('%I',a.attname),',' ORDER BY a.attnum) INTO column_list
  FROM pg_attribute a JOIN pg_type ty ON ty.oid=a.atttypid
  WHERE a.attrelid=to_regclass('public.'||t) AND a.attnum>0 AND NOT a.attisdropped
  AND(a.attname IN('id','company_id','bucket','storage_bucket')
   OR EXISTS(SELECT 1 FROM pg_constraint k WHERE k.conrelid=a.attrelid AND k.contype='f' AND a.attnum=ANY(k.conkey))
   OR(a.attname NOT IN('raw_text','raw_extracted_json','structured_fields','related_entities','extraction_error','description','notes','internal_notes')
    AND(a.attname~'(^|_)(path|url|paths|urls)$' OR a.attname IN('src','file_url','documento_path','signed_pdf_path','pdf_report_url','accettato_allegato_path','thumbnail_url','foto','storagePath')
     OR EXISTS(WITH RECURSIVE bases AS(
      SELECT ty.oid,ty.typbasetype,ty.typcategory,ty.typtype
      UNION ALL SELECT bt.oid,bt.typbasetype,bt.typcategory,bt.typtype FROM pg_type bt JOIN bases b ON bt.oid=b.typbasetype WHERE b.typtype='d'
     ) SELECT 1 FROM bases bt WHERE bt.oid IN('json'::regtype,'jsonb'::regtype) OR bt.typcategory IN('A','C')
       OR EXISTS(SELECT 1 FROM pg_cast c WHERE c.castsource=bt.oid AND c.casttarget IN('json'::regtype,'jsonb'::regtype))))));
  IF column_list IS NULL THEN CONTINUE;END IF;
  FOR r IN EXECUTE format('SELECT to_jsonb(x) FROM(SELECT %s FROM public.%I) x%s',column_list,t,CASE WHEN private.commercial_storage_default_bucket(t) IS NULL THEN format(' WHERE to_jsonb(x)::text OPERATOR(pg_catalog.~) %L',qualified_pattern) ELSE '' END) LOOP
   refs:=private.commercial_storage_row_references(t,r);IF refs='[]'::jsonb THEN CONTINUE;END IF;
   company:=private.commercial_storage_company(t,r);id:=coalesce(private.commercial_storage_uuid(r->>'id'),CASE WHEN t IN('fv_template_pdf','sr_template_pdf') THEN company END);
   IF company IS NULL OR id IS NULL THEN CONTINUE;END IF;
   FOR ref IN SELECT DISTINCT value FROM jsonb_array_elements(refs) LOOP
    INSERT INTO private.commercial_storage_claims(bucket_id,object_path,origin_table,origin_id,company_id)
    VALUES(ref->>'bucket',ref->>'path',t,id,company) ON CONFLICT DO NOTHING;
   END LOOP;
  END LOOP;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['quotes','signature_requests','appalto_sal','contratti_subappalto','ordini_variazione','quote_pdf_materials','marketing_documents','survey_media','surveys','order_attachments','order_item_attachments','purchase_orders','computo_uploads','document_analysis_results','preventivo_da_foto_runs','fv_template_pdf','sr_template_pdf','fv_progetti','sr_progetti','sr_preventivi','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts','email_outbox','email_inbox','rapportini','rapportini_lavoro','order_work_reports'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('CREATE TRIGGER commercial_storage_metadata AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_storage_metadata_changed()',t);
  -- Initial bounded batch. The resumable service-only RPC completes large tables
  -- before advanced access is enabled. Unknown advanced paths remain fail-closed.
  PERFORM public.commercial_storage_backfill(t,NULL,500);
 END LOOP;
END $$;
DO $$DECLARE f record;BEGIN
 FOR f IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname LIKE 'commercial_storage_%' LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig);EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.sig);END LOOP;
END $$;
CREATE FUNCTION public.commercial_storage_readiness(p_company_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;key text;r jsonb;company uuid;unresolved bigint;registered bigint;total_unresolved bigint:=0;items jsonb:='[]';object_count bigint;table_deferred bigint;total_deferred bigint;
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';END IF;
 SELECT count(*) INTO total_deferred FROM private.commercial_storage_backfill_issues WHERE company_id=p_company_id;
 FOREACH tab IN ARRAY ARRAY['quotes','signature_requests','appalto_sal','contratti_subappalto','ordini_variazione','quote_pdf_materials','marketing_documents','survey_media','surveys','order_attachments','order_item_attachments','purchase_orders','computo_uploads','document_analysis_results','preventivo_da_foto_runs','fv_template_pdf','sr_template_pdf','fv_progetti','sr_progetti','sr_preventivi','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts','email_outbox','email_inbox','rapportini','rapportini_lavoro','order_work_reports'] LOOP
  IF to_regclass('public.'||tab) IS NULL THEN CONTINUE;END IF;unresolved:=0;
  key:=CASE WHEN EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=tab AND column_name='id') THEN 'id' ELSE 'company_id' END;
  FOR r IN EXECUTE format('SELECT to_jsonb(x) FROM public.%I x',tab) LOOP
   company:=private.commercial_storage_company(tab,r);IF company IS DISTINCT FROM p_company_id THEN CONTINUE;END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(private.commercial_storage_row_references(tab,r))ref WHERE NOT EXISTS(SELECT 1 FROM private.commercial_storage_links l WHERE l.company_id=p_company_id AND l.bucket_id=ref->>'bucket' AND l.object_path=ref->>'path' AND l.origin_table<>'__stage')) THEN unresolved:=unresolved+1;END IF;
  END LOOP;
  SELECT count(DISTINCT origin_id) INTO registered FROM private.commercial_storage_links WHERE company_id=p_company_id AND origin_table=tab;
  SELECT count(*) INTO table_deferred FROM private.commercial_storage_backfill_issues WHERE company_id=p_company_id AND origin_table=tab;
  total_unresolved:=total_unresolved+unresolved;items:=items||jsonb_build_array(jsonb_build_object('table',tab,'registered_rows',registered,'unresolved_rows',unresolved,'deferred_rows',table_deferred));
 END LOOP;
 SELECT count(*) INTO object_count FROM storage.objects o WHERE private.commercial_storage_bucket(o.bucket_id) AND private.commercial_storage_uuid(split_part(o.name,'/',CASE WHEN o.bucket_id='documenti-smart' AND split_part(o.name,'/',1)='captures' THEN 2 ELSE 1 END))=p_company_id AND jsonb_array_length(private.commercial_storage_path_sources(o.bucket_id,o.name))=0 AND NOT EXISTS(SELECT 1 FROM private.commercial_storage_links l WHERE l.bucket_id=o.bucket_id AND l.object_path=o.name);
 RETURN jsonb_build_object('ready',total_unresolved=0 AND object_count=0 AND total_deferred=0,'deferred_metadata_rows',total_deferred,'unresolved_metadata_rows',total_unresolved,'unresolved_company_objects',object_count,'sources',items,'owner_only_namespace','requires_explicit_staging_or_metadata');
END $$;
REVOKE ALL ON FUNCTION public.commercial_storage_readiness(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_storage_readiness(uuid) TO authenticated,service_role;
CREATE FUNCTION public.commercial_document_service_decision(p_actor_id uuid,p_company_id uuid,p_type text,p_id uuid,p_action text DEFAULT 'view') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE decision jsonb;r jsonb;assigned_only boolean;
BEGIN
 decision:=private.commercial_storage_source(p_actor_id,p_type,p_id,p_action,p_company_id);IF decision->>'allowed'<>'true' THEN RETURN decision;END IF;
 IF private.commercial_storage_source_table(p_type)='quotes' AND NOT private.commercial_admin(p_actor_id,p_company_id) THEN
  IF NOT(public.has_permission_for_company(p_actor_id,'can_view_preventivi',p_company_id) OR public.has_permission_for_company(p_actor_id,'can_view_orders',p_company_id)) THEN RETURN jsonb_build_object('allowed',false);END IF;
  SELECT to_jsonb(q) INTO r FROM public.quotes q WHERE id=p_id AND company_id=p_company_id;
  SELECT coalesce(sp.only_assigned,false) INTO assigned_only FROM public.staff_permissions sp WHERE sp.user_id=p_actor_id AND sp.company_id=p_company_id;
  IF coalesce(assigned_only,false) AND NOT coalesce(p_actor_id::text IN(r->>'created_by',r->>'assigned_to',r->>'salesperson_id'),false) AND NOT EXISTS(SELECT 1 FROM public.teams t JOIN public.team_members m ON m.team_id=t.id AND m.company_id=t.company_id WHERE t.company_id=p_company_id AND t.leader_id=p_actor_id AND m.user_id::text IN(r->>'created_by',r->>'assigned_to',r->>'salesperson_id')) AND NOT private.commercial_opportunity_visible(p_actor_id,p_company_id,private.commercial_storage_uuid(r->>'opportunity_id')) THEN RETURN jsonb_build_object('allowed',false);END IF;
 END IF;RETURN decision;
END $$;
REVOKE ALL ON FUNCTION public.commercial_document_service_decision(uuid,uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_document_service_decision(uuid,uuid,text,uuid,text) TO service_role;
CREATE FUNCTION private.commercial_storage_finalize_source(p_actor uuid,p_company uuid,p_type text,p_id uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE l private.commercial_storage_links;other private.commercial_storage_links;decision jsonb;changed int:=0;
BEGIN
 decision:=private.commercial_storage_source(p_actor,p_type,p_id,'create',p_company);IF decision->>'allowed'<>'true' THEN RAISE EXCEPTION 'Storage finalization source denied' USING ERRCODE='42501';END IF;
 FOR l IN SELECT stage.* FROM private.commercial_storage_links stage WHERE stage.company_id=p_company AND stage.origin_table='__stage' AND stage.finalized_at IS NULL AND stage.created_by=p_actor AND EXISTS(SELECT 1 FROM private.commercial_storage_links actual WHERE actual.bucket_id=stage.bucket_id AND actual.object_path=stage.object_path AND actual.origin_table<>'__stage' AND private.commercial_storage_source_table(actual.source_type)=private.commercial_storage_source_table(p_type) AND actual.source_id=p_id) LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('commercial-storage:'||l.bucket_id||':'||l.object_path,0));
  FOR other IN SELECT * FROM private.commercial_storage_links WHERE bucket_id=l.bucket_id AND object_path=l.object_path LOOP
   decision:=private.commercial_storage_source(p_actor,other.source_type,other.source_id,'view',p_company);IF decision->>'allowed'<>'true' THEN RAISE EXCEPTION 'Storage provenance denied' USING ERRCODE='42501';END IF;
  END LOOP;
  UPDATE private.commercial_storage_links SET finalized_at=now() WHERE bucket_id=l.bucket_id AND object_path=l.object_path AND origin_table='__stage' AND origin_id=l.origin_id;changed:=changed+1;
 END LOOP;RETURN changed;
END $$;
CREATE FUNCTION public.commercial_storage_finalize_source(p_company_id uuid,p_source_type text,p_source_id uuid) RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT private.commercial_storage_finalize_source(auth.uid(),p_company_id,p_source_type,p_source_id) $$;
CREATE FUNCTION public.commercial_storage_service_finalize_source(p_actor_id uuid,p_company_id uuid,p_source_type text,p_source_id uuid) RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT private.commercial_storage_finalize_source(p_actor_id,p_company_id,p_source_type,p_source_id) $$;
REVOKE ALL ON FUNCTION public.commercial_storage_finalize_source(uuid,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_storage_finalize_source(uuid,text,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.commercial_storage_service_finalize_source(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_storage_service_finalize_source(uuid,uuid,text,uuid) TO service_role;
DO $$DECLARE f record;BEGIN FOR f IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname LIKE 'commercial_storage_%' LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig);EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.sig);END LOOP;END $$;
CREATE FUNCTION public.commercial_document_access(p_company_id uuid,p_type text,p_id uuid,p_action text DEFAULT 'view') RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT coalesce((private.commercial_storage_source(auth.uid(),p_type,p_id,p_action,p_company_id)->>'allowed')::boolean,false) $$;
REVOKE ALL ON FUNCTION public.commercial_document_access(uuid,text,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_document_access(uuid,text,uuid,text) TO authenticated,service_role;
DO $$DECLARE f record;BEGIN FOR f IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname LIKE 'commercial_storage_%' LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig);EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.sig);END LOOP;END $$;
-- Existing rows use the actual persisted source; INSERT proposals validate each
-- actual FK parent while existing permissive policies retain role/module checks.
CREATE FUNCTION public.commercial_document_proposed_access(p_company_id uuid,p_type text,p_row jsonb,p_action text DEFAULT 'create') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;fk record;decision jsonb;id uuid:=private.commercial_storage_uuid(p_row->>'id');company uuid;seen boolean:=false;
BEGIN
 tab:=private.commercial_storage_source_table(p_type);
 IF tab IS NULL OR NOT(tab=ANY(ARRAY['fv_progetti','sr_progetti','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts'])) OR NOT private.commercial_member(auth.uid(),p_company_id) THEN RETURN false;END IF;
 company:=private.commercial_storage_uuid(p_row->>'company_id');IF company IS DISTINCT FROM p_company_id THEN RETURN false;END IF;
 IF p_action='edit' AND NOT public.commercial_document_access(p_company_id,p_type,id,'edit') THEN RETURN false;END IF;
 FOR fk IN SELECT a.attname field,c.relname parent_table FROM pg_constraint k JOIN pg_class c ON c.oid=k.confrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1] JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=k.confkey[1] WHERE k.conrelid=to_regclass('public.'||tab) AND k.contype='f' AND cardinality(k.conkey)=1 AND n.nspname='public' AND pa.attname='id' AND c.relname NOT IN('profiles','companies') AND private.commercial_storage_source_table(c.relname) IS NOT NULL LOOP
  IF p_row->>fk.field IS NULL THEN CONTINUE;END IF;
  decision:=private.commercial_storage_source(auth.uid(),fk.parent_table,private.commercial_storage_uuid(p_row->>fk.field),p_action,p_company_id);IF decision->>'allowed'<>'true' THEN RETURN false;END IF;
  decision:=private.commercial_storage_source(auth.uid(),fk.parent_table,private.commercial_storage_uuid(p_row->>fk.field),'view_values',p_company_id);IF decision->>'allowed'<>'true' THEN RETURN false;END IF;
 END LOOP;
 RETURN private.commercial_ancestor_allowed(auth.uid(),p_company_id,p_row,p_action) AND private.commercial_ancestor_allowed(auth.uid(),p_company_id,p_row,'view_values');
END $$;
REVOKE ALL ON FUNCTION public.commercial_document_proposed_access(uuid,text,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_document_proposed_access(uuid,text,jsonb,text) TO authenticated,service_role;
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['fv_progetti','sr_progetti','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts'] LOOP
  IF to_regclass('public.'||t) IS NULL OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.'||t) AND relrowsecurity) THEN CONTINUE;END IF;
  EXECUTE format('CREATE POLICY commercial_document_source_select ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_document_access(company_id,%L,id))',t,t);
  EXECUTE format('CREATE POLICY commercial_document_source_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(public.commercial_document_proposed_access(company_id,%L,to_jsonb(%I),''create''))',t,t,t);
  EXECUTE format('CREATE POLICY commercial_document_source_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING(public.commercial_document_access(company_id,%L,id,''edit'')) WITH CHECK(public.commercial_document_proposed_access(company_id,%L,to_jsonb(%I),''edit''))',t,t,t,t);
  EXECUTE format('CREATE POLICY commercial_document_source_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING(public.commercial_document_access(company_id,%L,id,''delete''))',t,t);
 END LOOP;
END $$;
CREATE FUNCTION private.commercial_storage_merge_scope(p_left jsonb,p_right jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE result jsonb:=coalesce(nullif(p_left,'null'::jsonb),'{"pipeline_id":null,"calendar_id":null,"opportunity_id":null}'::jsonb);k text;
BEGIN
 IF p_right IS NULL OR p_right='null'::jsonb THEN RETURN p_left;END IF;
 FOREACH k IN ARRAY ARRAY['pipeline_id','calendar_id','opportunity_id'] LOOP
  IF result->>k IS NOT NULL AND p_right->>k IS NOT NULL AND result->>k<>p_right->>k THEN RAISE EXCEPTION 'Storage sources require incompatible commercial scopes' USING ERRCODE='42501';END IF;
  IF result->>k IS NULL AND p_right->>k IS NOT NULL THEN result:=jsonb_set(result,ARRAY[k],p_right->k);END IF;
 END LOOP;RETURN result;
END $$;
CREATE FUNCTION private.commercial_storage_source_scope(p_company uuid,p_type text,p_id uuid,p_depth int DEFAULT 0,p_seen text[] DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;r jsonb;s jsonb;part jsonb;fk record;token text;seen text[]:=p_seen;kind text;key text;shadow record;
BEGIN
 IF p_type IN('personal_upload','company_catalog') THEN RETURN NULL;END IF;
 IF p_depth>12 THEN RAISE EXCEPTION 'Storage source scope is unresolved' USING ERRCODE='42501';END IF;
 IF p_type='signature_group' THEN
  FOR shadow IN SELECT id FROM public.signature_requests WHERE gruppo_firma_id=p_id AND company_id=p_company LOOP s:=private.commercial_storage_merge_scope(s,private.commercial_storage_source_scope(p_company,'signature_requests',shadow.id,p_depth+1,seen));END LOOP;RETURN s;
 END IF;
 tab:=private.commercial_storage_source_table(p_type);IF tab IS NULL OR to_regclass('public.'||tab) IS NULL THEN RAISE EXCEPTION 'Storage scope parent unavailable' USING ERRCODE='42501';END IF;
 token:=tab||':'||p_id::text;IF token=ANY(seen) THEN RETURN NULL;END IF;seen:=array_append(seen,token);
 EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE %I=$1',tab,CASE WHEN tab IN('fv_template_pdf','sr_template_pdf') AND NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=tab AND column_name='id') THEN 'company_id' ELSE 'id' END) INTO r USING p_id;
 IF r IS NULL OR r->>'deleted_at' IS NOT NULL THEN RAISE EXCEPTION 'Storage scope parent unavailable' USING ERRCODE='42501';END IF;
 IF private.commercial_storage_company(tab,r) IS DISTINCT FROM p_company THEN RAISE EXCEPTION 'Storage scope company mismatch' USING ERRCODE='42501';END IF;
 part:=private.commercial_database_scope(p_company,tab,r);IF part->>'valid'<>'true' THEN RAISE EXCEPTION 'Storage parent scope is unresolved' USING ERRCODE='42501';END IF;s:=part->'scope';
 FOR fk IN SELECT a.attname field,c.relname parent_table FROM pg_constraint k JOIN pg_class c ON c.oid=k.confrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1] JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=k.confkey[1] WHERE k.conrelid=to_regclass('public.'||tab) AND k.contype='f' AND cardinality(k.conkey)=1 AND n.nspname='public' AND pa.attname='id' AND c.relname NOT IN('profiles','companies','quote_pdf_materials','computo_uploads','preventivo_da_foto_runs') AND private.commercial_storage_source_table(c.relname) IS NOT NULL LOOP
  IF r->>fk.field IS NULL THEN CONTINUE;END IF;s:=private.commercial_storage_merge_scope(s,private.commercial_storage_source_scope(p_company,fk.parent_table,private.commercial_storage_uuid(r->>fk.field),p_depth+1,seen));
 END LOOP;
 IF tab=ANY(ARRAY['fv_progetti','sr_progetti','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts']) THEN
  key:=CASE tab WHEN 'bgn_progetti' THEN 'bagni' WHEN 'tet_progetti' THEN 'tetti' WHEN 'computo_preventivo_drafts' THEN 'computo' ELSE split_part(tab,'_',1) END;
  FOR shadow IN SELECT id FROM public.quotes WHERE source='modulo:'||key||':'||p_id::text AND company_id=p_company LOOP s:=private.commercial_storage_merge_scope(s,private.commercial_storage_source_scope(p_company,'quotes',shadow.id,p_depth+1,seen));END LOOP;
 END IF;RETURN s;
END $$;
CREATE FUNCTION private.commercial_storage_metadata_scope() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb:=to_jsonb(NEW);ref jsonb;source jsonb;l private.commercial_storage_links;company uuid;s jsonb;part jsonb;id uuid:=private.commercial_storage_uuid(r->>'id');
BEGIN
 company:=private.commercial_storage_company(TG_TABLE_NAME,r);IF company IS NULL THEN RETURN NEW;END IF;
 part:=private.commercial_database_scope(company,TG_TABLE_NAME,r);IF part->>'valid'<>'true' THEN RAISE EXCEPTION 'Document scope is unresolved' USING ERRCODE='42501';END IF;s:=part->'scope';
 FOR ref IN SELECT value FROM jsonb_array_elements(private.commercial_storage_row_references(TG_TABLE_NAME,r)) LOOP
  FOR source IN SELECT value FROM jsonb_array_elements(private.commercial_storage_path_sources(ref->>'bucket',ref->>'path')) LOOP
   IF private.commercial_storage_source_table(source->>'source_type')=TG_TABLE_NAME AND private.commercial_storage_uuid(source->>'source_id')=id THEN CONTINUE;END IF;
   s:=private.commercial_storage_merge_scope(s,private.commercial_storage_source_scope(company,source->>'source_type',private.commercial_storage_uuid(source->>'source_id')));
  END LOOP;
  FOR l IN SELECT * FROM private.commercial_storage_links WHERE bucket_id=ref->>'bucket' AND object_path=ref->>'path' LOOP
   IF private.commercial_storage_source_table(l.source_type)=TG_TABLE_NAME AND l.source_id=id THEN CONTINUE;END IF;
   s:=private.commercial_storage_merge_scope(s,private.commercial_storage_source_scope(company,l.source_type,l.source_id));
  END LOOP;
 END LOOP;
 NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_pipeline_id',s->'pipeline_id','commercial_calendar_id',s->'calendar_id','commercial_opportunity_id',s->'opportunity_id'));RETURN NEW;
END $$;
CREATE FUNCTION private.commercial_storage_row_actor_allowed(p_actor uuid,p_company uuid,p_table text,p_row jsonb,p_action text DEFAULT 'view') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE ref jsonb;
BEGIN
 IF NOT private.commercial_member(p_actor,p_company) THEN RETURN false;END IF;
 FOR ref IN SELECT value FROM jsonb_array_elements(private.commercial_storage_row_references(p_table,p_row)) LOOP
  IF NOT private.commercial_storage_decision(p_actor,ref->>'bucket',ref->>'path',p_action) THEN RETURN false;END IF;
 END LOOP;RETURN true;
END $$;
CREATE FUNCTION public.commercial_storage_metadata_access(p_table text,p_row jsonb,p_action text DEFAULT 'view') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE company uuid;
BEGIN
 IF private.commercial_storage_source_table(p_table) IS NULL THEN RETURN false;END IF;company:=private.commercial_storage_company(p_table,p_row);
 RETURN private.commercial_storage_row_actor_allowed(auth.uid(),company,p_table,p_row,p_action);
END $$;
REVOKE ALL ON FUNCTION public.commercial_storage_metadata_access(text,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_storage_metadata_access(text,jsonb,text) TO authenticated,service_role;
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['quotes','marketing_documents','survey_media','surveys','order_attachments','order_item_attachments','signature_requests','computo_uploads','document_analysis_results','preventivo_da_foto_runs','computo_preventivo_drafts'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  IF t=ANY(ARRAY['quotes','marketing_documents','order_attachments','order_item_attachments','survey_media','surveys']) THEN EXECUTE format('CREATE TRIGGER a0_commercial_storage_scope BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_storage_metadata_scope()',t);END IF;
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.'||t) AND relrowsecurity) THEN EXECUTE format('CREATE POLICY commercial_storage_metadata_select ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_storage_metadata_access(%L,to_jsonb(%I)))',t,t,t);END IF;
 END LOOP;
END $$;
-- Service automation lookups must apply the same file provenance to filenames,
-- not merely the permissive service-role SELECT on the metadata table.
DO $$DECLARE fn regprocedure;definition text;marker text;replacement text;BEGIN
 fn:=to_regprocedure('private.commercial_database_project(uuid,uuid,text,jsonb,text)');
 IF fn IS NOT NULL THEN
  definition:=pg_get_functiondef(fn);marker:='IF NOT private.commercial_member(actor,p_company) THEN RETURN NULL;END IF;';
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected scoped database storage guard placement';END IF;
  replacement:=marker||' IF NOT private.commercial_storage_row_actor_allowed(actor,p_company,p_table,p_row) THEN RETURN NULL;END IF;';EXECUTE replace(definition,marker,replacement);
 END IF;
 fn:=to_regprocedure('public.commercial_automation_record(uuid,uuid,text,uuid)');
 IF fn IS NOT NULL THEN
  definition:=pg_get_functiondef(fn);marker:='IF NOT private.commercial_actor_row_allowed(actor,p_company_id,r) THEN RETURN NULL;END IF;';
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected automation storage guard placement';END IF;
  replacement:=marker||' IF NOT private.commercial_storage_row_actor_allowed(actor,p_company_id,tab,r) THEN RETURN NULL;END IF;';EXECUTE replace(definition,marker,replacement);
 END IF;
END $$;
DO $$DECLARE f record;BEGIN FOR f IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname LIKE 'commercial_storage_%' LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig);EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.sig);END LOOP;END $$;

-- Canonical bathroom artifacts precede the company namespace. Existing qp_sel
-- only accepts company/file, so provide this one SELECT grant; every existing
-- restrictive office/module policy and the commercial fence still apply.
CREATE POLICY commercial_bathroom_pdf_select ON storage.objects FOR SELECT TO authenticated
USING(bucket_id='quote-pdfs' AND name~'^bagno/[0-9a-f-]{36}/[0-9a-f-]{36}/[a-f0-9]{64}-[a-f0-9]{64}\.pdf$' AND public.commercial_storage_access(bucket_id,name,'view'));
-- Receipts currently have no authenticated SELECT grant. Retain that contract,
-- and keep their real project protection if a future feature grants access.
DO $$BEGIN
 IF to_regclass('public.whatsapp_quote_artifacts') IS NOT NULL THEN
  CREATE POLICY commercial_bathroom_artifact_source ON public.whatsapp_quote_artifacts AS RESTRICTIVE FOR SELECT TO authenticated USING(module='bagni' AND public.commercial_document_access(company_id,'bgn_progetti',project_id));
 END IF;
END $$;
