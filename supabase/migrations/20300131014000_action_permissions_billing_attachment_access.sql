-- Attachments inherit their actual native parent and source graph. The coarse
-- legacy policies, tenant trigger and all commercial row policies are retained.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_billing_attachment_kind(c uuid,fiscal uuid,invoice uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actual_company uuid;kind text;
BEGIN
 IF num_nonnulls(fiscal,invoice)<>1 THEN RETURN NULL;END IF;
 IF fiscal IS NOT NULL THEN SELECT company_id,tipo INTO actual_company,kind FROM public.documenti_fiscali WHERE id=fiscal;
  IF actual_company IS DISTINCT FROM c THEN RETURN 'invalid';END IF;
  IF kind='ddt' THEN RETURN NULL;END IF;
  RETURN 'fiscal';
 END IF;
 SELECT company_id INTO actual_company FROM public.invoices WHERE id=invoice;
 RETURN CASE WHEN actual_company IS DISTINCT FROM c THEN 'invalid' ELSE 'invoice' END;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_attachment_kind(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_attachment_kind(uuid,uuid,uuid) TO eic_billing_artifact_executor;
CREATE FUNCTION public.authorization_billing_attachment_access(c uuid,fiscal uuid,invoice uuid,writing boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE context jsonb:=public.authorization_billing_context();kind text;document uuid:=coalesce(fiscal,invoice);visible boolean;
BEGIN
 IF NOT(context?c::text) THEN RETURN NULL;END IF;
 kind:=private.authorization_billing_attachment_kind(c,fiscal,invoice);
 IF kind IS NULL THEN RETURN NULL;END IF;
 IF kind='invalid' OR auth.uid() IS NULL OR c IS DISTINCT FROM public.get_my_company_id() THEN RETURN false;END IF;
 IF writing THEN PERFORM public.authorization_billing_write_check(c,'can_view_billing.3');END IF;
 IF private.authorization_billing_actor_source(auth.uid(),c,kind,document) IS NOT TRUE THEN RETURN false;END IF;
 IF NOT writing AND coalesce((context->c::text->'can_view_billing.9'->>'granted')::boolean,false) THEN RETURN true;END IF;
 IF kind='fiscal' THEN SELECT EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=document AND company_id=c AND deleted_at IS NULL) INTO visible;
 ELSE SELECT EXISTS(SELECT 1 FROM public.invoices WHERE id=document AND company_id=c AND deleted_at IS NULL) INTO visible;END IF;
 RETURN visible;
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_artifact_executor;
ALTER FUNCTION public.authorization_billing_attachment_access(uuid,uuid,uuid,boolean) OWNER TO eic_billing_artifact_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_artifact_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_attachment_access(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_attachment_access(uuid,uuid,uuid,boolean) TO authenticated;
CREATE POLICY authorization_billing_attachment_read ON public.fattura_allegati AS RESTRICTIVE FOR SELECT TO authenticated
 USING(coalesce(public.authorization_billing_attachment_access(company_id,documento_fiscale_id,invoice_id,false),true));
CREATE POLICY authorization_billing_attachment_positive_read ON public.fattura_allegati FOR SELECT TO authenticated
 USING(public.authorization_billing_attachment_access(company_id,documento_fiscale_id,invoice_id,false) IS TRUE);
CREATE POLICY authorization_billing_attachment_add ON public.fattura_allegati FOR INSERT TO authenticated
 WITH CHECK(created_by=(SELECT auth.uid()) AND public.authorization_billing_attachment_access(company_id,documento_fiscale_id,invoice_id,true) IS TRUE);
CREATE POLICY authorization_billing_attachment_edit ON public.fattura_allegati FOR UPDATE TO authenticated
 USING(public.authorization_billing_attachment_access(company_id,documento_fiscale_id,invoice_id,true) IS TRUE)
 WITH CHECK(public.authorization_billing_attachment_access(company_id,documento_fiscale_id,invoice_id,true) IS TRUE);
CREATE POLICY authorization_billing_attachment_remove ON public.fattura_allegati FOR DELETE TO authenticated
 USING(public.authorization_billing_attachment_access(company_id,documento_fiscale_id,invoice_id,true) IS TRUE);
CREATE FUNCTION private.authorization_billing_attachment_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF auth.uid() IS NOT NULL THEN
  IF TG_OP<>'INSERT' THEN
   IF public.authorization_billing_attachment_access(OLD.company_id,OLD.documento_fiscale_id,OLD.invoice_id,true) IS FALSE THEN RAISE EXCEPTION 'Fiscal attachment source denied' USING ERRCODE='42501';END IF;
  END IF;
  IF TG_OP<>'DELETE' THEN
   IF public.authorization_billing_attachment_access(NEW.company_id,NEW.documento_fiscale_id,NEW.invoice_id,true) IS FALSE THEN RAISE EXCEPTION 'Fiscal attachment source denied' USING ERRCODE='42501';END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_attachment_row() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_billing_attachment BEFORE INSERT OR UPDATE OR DELETE ON public.fattura_allegati FOR EACH ROW EXECUTE FUNCTION private.authorization_billing_attachment_row();
-- Extend only the finite opaque artifact graph, preserving the original
-- supplier/cost/F24 domains. Encoded paths and every persisted reference count.
DO $attachment_files$
DECLARE definition text;old text:=' ELSE RETURN NULL;END IF;';
 replacement text:=$replacement$ ELSIF _bucket='fatture-allegati' THEN
  SELECT coalesce(jsonb_agg(r),'[]') INTO refs FROM(
   SELECT 'fiscal'::text kind,documento_fiscale_id id,company_id FROM public.fattura_allegati WHERE storage_path=_name AND documento_fiscale_id IS NOT NULL
   UNION SELECT 'invoice',invoice_id,company_id FROM public.fattura_allegati WHERE storage_path=_name AND invoice_id IS NOT NULL
   UNION SELECT CASE split_part(_name,'/',2) WHEN 'documento_fiscale' THEN 'fiscal' ELSE 'invoice' END,CASE WHEN split_part(_name,'/',3)~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN split_part(_name,'/',3)::uuid END,split_part(_name,'/',1)::uuid
    WHERE split_part(_name,'/',2) IN('documento_fiscale','invoice') AND split_part(_name,'/',3)~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  )r;
  IF jsonb_array_length(refs)=0 THEN RETURN NULL;END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(refs) r WHERE private.authorization_billing_attachment_kind((r->>'company_id')::uuid,CASE WHEN r->>'kind'='fiscal' THEN(r->>'id')::uuid END,CASE WHEN r->>'kind'='invoice' THEN(r->>'id')::uuid END) IS NOT NULL) THEN RETURN NULL;END IF;
  IF EXISTS(SELECT 1 FROM public.fattura_allegati a WHERE a.storage_path=_name AND(
   num_nonnulls(a.documento_fiscale_id,a.invoice_id)<>1 OR private.commercial_ancestor_allowed(auth.uid(),a.company_id,to_jsonb(a),'view') IS NOT TRUE
   OR private.commercial_ancestor_allowed(auth.uid(),a.company_id,to_jsonb(a),'view_values') IS NOT TRUE)) THEN valid:=false;END IF;
 ELSE RETURN NULL;END IF;$replacement$;
BEGIN
 definition:=pg_get_functiondef('private.authorization_billing_file_sources(text,text)'::regprocedure);
 IF strpos(definition,old)=0 OR cardinality(string_to_array(definition,old))<>2 THEN RAISE EXCEPTION 'Fiscal file source drift' USING ERRCODE='55000';END IF;
 EXECUTE replace(definition,old,replacement);
 definition:=pg_get_functiondef('public.authorization_billing_file_decision(text,text)'::regprocedure);
 IF strpos(definition,'ARRAY[''fatture-xml'',''documenti-fiscali'']')=0 THEN RAISE EXCEPTION 'Fiscal file reader drift' USING ERRCODE='55000';END IF;
 EXECUTE replace(definition,'ARRAY[''fatture-xml'',''documenti-fiscali'']','ARRAY[''fatture-xml'',''documenti-fiscali'',''fatture-allegati'']');
END $attachment_files$;
CREATE FUNCTION public.authorization_billing_file_write(_bucket text,_name text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE context jsonb:=public.authorization_billing_context();company uuid;sources jsonb;ref jsonb;
BEGIN
 IF _bucket<>ALL(ARRAY['documenti-fiscali','fatture-allegati']) OR split_part(_name,'/',1)!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL;END IF;
 company:=split_part(_name,'/',1)::uuid;
 IF NOT(context?company::text) THEN RETURN NULL;END IF;
 sources:=private.authorization_billing_file_sources(_bucket,_name);
 IF sources IS NULL THEN RETURN NULL;END IF;
 IF auth.uid() IS NULL OR company IS DISTINCT FROM public.get_my_company_id() OR(sources->>'valid')::boolean IS NOT TRUE
  OR _name~'(^|/)[.]{1,2}(/|$)|//|/$|[?#%]' OR position(chr(92) IN _name)>0 THEN RAISE EXCEPTION 'Fiscal file source denied' USING ERRCODE='42501';END IF;
 FOR ref IN SELECT value FROM jsonb_array_elements(sources->'refs') LOOP
  IF(ref->>'company_id')::uuid IS DISTINCT FROM company OR public.authorization_billing_attachment_access(company,
   CASE WHEN ref->>'kind'='fiscal' THEN(ref->>'id')::uuid END,CASE WHEN ref->>'kind'='invoice' THEN(ref->>'id')::uuid END,true) IS NOT TRUE THEN RAISE EXCEPTION 'Fiscal file source denied' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN jsonb_array_length(sources->'refs')>0;
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_artifact_executor;
ALTER FUNCTION public.authorization_billing_file_write(text,text) OWNER TO eic_billing_artifact_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_artifact_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_file_write(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_file_write(text,text) TO authenticated;
CREATE POLICY authorization_billing_attachment_file_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='fatture-allegati' AND public.authorization_billing_file_decision(bucket_id,name) IS TRUE);
CREATE POLICY authorization_billing_file_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(coalesce(public.authorization_billing_file_write(bucket_id,name),true));
CREATE POLICY authorization_billing_file_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(coalesce(public.authorization_billing_file_write(bucket_id,name),true)) WITH CHECK(coalesce(public.authorization_billing_file_write(bucket_id,name),true));
CREATE POLICY authorization_billing_file_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(coalesce(public.authorization_billing_file_write(bucket_id,name),true));
CREATE POLICY authorization_billing_file_positive_insert ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(public.authorization_billing_file_write(bucket_id,name) IS TRUE);
CREATE POLICY authorization_billing_file_positive_update ON storage.objects FOR UPDATE TO authenticated
 USING(public.authorization_billing_file_write(bucket_id,name) IS TRUE) WITH CHECK(public.authorization_billing_file_write(bucket_id,name) IS TRUE);
CREATE POLICY authorization_billing_file_positive_delete ON storage.objects FOR DELETE TO authenticated
 USING(public.authorization_billing_file_write(bucket_id,name) IS TRUE);
-- Send5 owns its source preflight. Export9 never authorizes or blocks the
-- native SDI callback. Every chosen attachment must have its complete source.
CREATE FUNCTION private.authorization_billing_delivery_files(c uuid,d uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT coalesce(jsonb_agg(jsonb_build_object('path',a.storage_path,'valid',a.company_id=c
  AND private.commercial_ancestor_allowed(auth.uid(),c,to_jsonb(a),'view')
  AND private.commercial_ancestor_allowed(auth.uid(),c,to_jsonb(a),'view_values'))),'[]')
 FROM public.fattura_allegati a WHERE a.documento_fiscale_id=d AND a.includi_nell_invio;
$fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_delivery_files(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_delivery_files(uuid,uuid) TO eic_billing_artifact_executor;
CREATE FUNCTION public.authorization_billing_delivery_check(c uuid,d uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE files jsonb;file jsonb;sources jsonb;ref jsonb;
BEGIN
 IF auth.uid() IS NULL OR private.authorization_billing_actor_source(auth.uid(),c,'fiscal',d) IS NOT TRUE THEN RETURN false;END IF;
 PERFORM 1 FROM public.documenti_fiscali WHERE id=d AND company_id=c AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN false;END IF;
 files:=private.authorization_billing_delivery_files(c,d);
 FOR file IN SELECT value FROM jsonb_array_elements(files) LOOP
  IF(file->>'valid')::boolean IS NOT TRUE THEN RETURN false;END IF;
  sources:=private.authorization_billing_file_sources('fatture-allegati',file->>'path');
  IF sources IS NULL OR(sources->>'valid')::boolean IS NOT TRUE THEN RETURN false;END IF;
  FOR ref IN SELECT value FROM jsonb_array_elements(sources->'refs') LOOP
   IF(ref->>'company_id')::uuid IS DISTINCT FROM c OR private.authorization_billing_actor_source(auth.uid(),c,ref->>'kind',(ref->>'id')::uuid) IS NOT TRUE THEN RETURN false;END IF;
  END LOOP;
 END LOOP;
 RETURN true;
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_artifact_executor;
ALTER FUNCTION public.authorization_billing_delivery_check(uuid,uuid) OWNER TO eic_billing_artifact_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_artifact_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_delivery_check(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_delivery_check(uuid,uuid) TO authenticated;
DO $send_source$
DECLARE definition text;old text:=' RETURN(decision->>''allowed'')::boolean IS TRUE;';
BEGIN
 definition:=pg_get_functiondef('public.authorization_billing_document_check(uuid,uuid,text)'::regprocedure);
 IF strpos(definition,old)=0 THEN RAISE EXCEPTION 'Fiscal endpoint permission source drift' USING ERRCODE='55000';END IF;
 definition:=replace(definition,old,' IF _action=''can_view_billing.5'' AND(decision->>''allowed'')::boolean IS TRUE THEN RETURN public.authorization_billing_delivery_check(_company,_document);END IF;'||E'\n'||old);
 EXECUTE definition;
END $send_source$;
COMMIT;
