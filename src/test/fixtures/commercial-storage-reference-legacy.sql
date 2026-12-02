CREATE FUNCTION private.fixture_storage_references_before(p_value jsonb,p_default_bucket text,p_key text DEFAULT '',p_depth int DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE result jsonb:='[]';k text;v jsonb;ref jsonb;bucket text;
BEGIN
 IF p_depth>16 OR p_value IS NULL THEN RETURN result;END IF;
 IF jsonb_typeof(p_value)='object' THEN
  bucket:=coalesce(p_value->>'bucket',p_value->>'storage_bucket',p_default_bucket);
  IF p_value->>'path' IS NOT NULL AND private.commercial_storage_bucket(bucket) THEN ref:=private.commercial_storage_reference(p_value->>'path',bucket);IF ref IS NOT NULL THEN result:=result||jsonb_build_array(ref);END IF;END IF;
  FOR k,v IN SELECT key,value FROM jsonb_each(p_value) LOOP
   IF k IN('raw_text','raw_extracted_json','structured_fields','related_entities','extraction_error','description','notes','internal_notes') THEN CONTINUE;END IF;
   result:=result||private.fixture_storage_references_before(v,bucket,k,p_depth+1);
  END LOOP;
 ELSIF jsonb_typeof(p_value)='array' THEN FOR v IN SELECT value FROM jsonb_array_elements(p_value) LOOP result:=result||private.fixture_storage_references_before(v,p_default_bucket,p_key,p_depth+1);END LOOP;
 ELSIF jsonb_typeof(p_value)='string' AND(p_key~'(^|_)(path|url|paths|urls)$' OR p_key IN('src','file_url','documento_path','signed_pdf_path','pdf_report_url','accettato_allegato_path','thumbnail_url','foto','storagePath')) THEN
  ref:=private.commercial_storage_reference(p_value#>>'{}',p_default_bucket);IF ref IS NOT NULL THEN result:=jsonb_build_array(ref);END IF;
 END IF;RETURN result;
END $$;
