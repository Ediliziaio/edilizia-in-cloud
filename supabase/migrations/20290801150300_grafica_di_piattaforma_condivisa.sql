SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.commercial_storage_grafica_condivisa(p_bucket text, p_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $fn$
  SELECT coalesce(p_path LIKE 'pdf-stock/%' OR p_path LIKE 'module-art/%', false)
     AND private.commercial_storage_path_company(p_bucket, p_path) IS NULL
$fn$;

REVOKE ALL ON FUNCTION private.commercial_storage_grafica_condivisa(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.commercial_storage_grafica_condivisa(text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.commercial_storage_register(p_table text, p_row jsonb, p_validate_actor boolean DEFAULT true, p_parent_action text DEFAULT 'edit'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE refs jsonb;ref jsonb;company uuid;id uuid;bucket text;path text;count_refs int:=0;input jsonb;tab text;field text;decision jsonb;actor uuid:=auth.uid();integrity_error text;prefix uuid;
BEGIN
 IF private.commercial_storage_source_table(p_table) IS NULL THEN RETURN 0;END IF;
 company:=private.commercial_storage_company(p_table,p_row);id:=coalesce(private.commercial_storage_uuid(p_row->>'id'),CASE WHEN p_table IN('fv_template_pdf','sr_template_pdf') THEN company END);
 IF company IS NULL OR id IS NULL THEN RETURN 0;END IF;
 IF p_table='document_analysis_results' THEN RETURN 0;END IF;
 IF p_table='preventivo_da_foto_runs' AND NOT EXISTS(SELECT 1 FROM public.quotes q WHERE q.ai_pdf_run_id=private.commercial_storage_uuid(p_row->>'id') AND q.company_id=company) THEN RETURN 0;END IF;
 IF p_table='computo_uploads' AND coalesce(p_row->>'quote_id',p_row->>'order_id',p_row->>'variante_di',p_row->>'ripartizione_origine_id') IS NULL THEN RETURN 0;END IF;
 refs:=private.commercial_storage_row_references(p_table,p_row);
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
 FOR ref IN SELECT value FROM(SELECT DISTINCT value FROM jsonb_array_elements(refs)) entries ORDER BY value->>'bucket',value->>'path' LOOP
  bucket:=ref->>'bucket';path:=ref->>'path';
  -- (1) Grafica di piattaforma: non e' di nessuna azienda, non si rivendica e non si contende.
  IF private.commercial_storage_grafica_condivisa(bucket,path) THEN CONTINUE;END IF;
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
  -- (2) Si vieta solo il riferimento di un'ALTRA azienda.
  IF EXISTS(SELECT 1 FROM private.commercial_storage_links WHERE bucket_id=bucket AND object_path=path AND company_id<>company) OR EXISTS(SELECT 1 FROM private.commercial_storage_claims WHERE bucket_id=bucket AND object_path=path AND company_id<>company) THEN
   IF NOT p_validate_actor THEN RAISE EXCEPTION 'Storage reference company mismatch' USING ERRCODE='42501',DETAIL=jsonb_build_object('references',refs)::text;END IF;
   RAISE EXCEPTION 'Storage reference company mismatch' USING ERRCODE='42501';
  END IF;
 END LOOP;
 FOR ref IN SELECT value FROM(SELECT DISTINCT value FROM jsonb_array_elements(refs)) entries ORDER BY value->>'bucket',value->>'path' LOOP
  bucket:=ref->>'bucket';path:=ref->>'path';
  IF private.commercial_storage_grafica_condivisa(bucket,path) THEN CONTINUE;END IF;
  INSERT INTO private.commercial_storage_links(bucket_id,object_path,company_id,source_type,source_id,origin_table,origin_id,created_by,finalized_at) VALUES(bucket,path,company,p_table,id,p_table,id,actor,now()) ON CONFLICT DO NOTHING;
  UPDATE private.commercial_storage_links SET finalized_at=coalesce(finalized_at,now()) WHERE bucket_id=bucket AND object_path=path AND(source_type<>'personal_upload' OR created_by=actor);
  count_refs:=count_refs+1;
 END LOOP;RETURN count_refs;
END $function$;