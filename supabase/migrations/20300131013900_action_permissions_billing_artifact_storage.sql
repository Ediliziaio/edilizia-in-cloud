-- Positive export reads complete actual fiscal artifacts. Native source and
-- shared-XML functions and their ACLs stay untouched; the finite role alone
-- receives the opaque full ID set and cannot bypass ordinary row RLS.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
CREATE ROLE eic_billing_artifact_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_billing_artifact_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_billing_artifact_executor;
GRANT USAGE ON SCHEMA public,private TO eic_billing_artifact_executor;
GRANT EXECUTE ON FUNCTION private.authorization_billing_actor_source(uuid,uuid,text,uuid,integer) TO eic_billing_artifact_executor;
CREATE FUNCTION private.authorization_billing_file_sources(_bucket text,_name text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE refs jsonb;doc record;document uuid;valid boolean:=true;
BEGIN
 IF _bucket='fatture-xml' THEN
  SELECT coalesce(jsonb_agg(r),'[]') INTO refs FROM(
   SELECT 'fiscal'::text kind,id,company_id FROM public.documenti_fiscali WHERE sdi_file_xml_url IN(_name,'fatture-xml/'||_name)
   UNION ALL SELECT 'invoice',id,company_id FROM public.invoices WHERE external_xml_url IN(_name,'fatture-xml/'||_name)
  )r;
  IF jsonb_array_length(refs)=0 THEN RETURN NULL;END IF;
  IF EXISTS(SELECT 1 FROM public.fatture_ricevute WHERE xml_url IN(_name,'fatture-xml/'||_name)) THEN valid:=false;END IF;
  IF _name~'^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}/emesse-importate/'
   AND EXISTS(SELECT 1 FROM jsonb_array_elements(refs) r WHERE r->>'kind'<>'invoice') THEN valid:=false;END IF;
 ELSIF _bucket='documenti-fiscali' THEN
  IF split_part(_name,'/',2)!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN jsonb_build_object('valid',false,'refs','[]'::jsonb);END IF;
  document:=split_part(_name,'/',2)::uuid;
  SELECT id,company_id,tipo INTO doc FROM public.documenti_fiscali WHERE id=document;
  IF FOUND AND doc.tipo='ddt' THEN RETURN NULL;END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('valid',false,'refs','[]'::jsonb);END IF;
  refs:=jsonb_build_array(jsonb_build_object('kind','fiscal','id',doc.id,'company_id',doc.company_id));
 ELSE RETURN NULL;END IF;
 RETURN jsonb_build_object('valid',valid,'refs',refs);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_file_sources(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_file_sources(text,text) TO eic_billing_artifact_executor;
CREATE FUNCTION public.authorization_billing_file_decision(_bucket text,_name text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE context jsonb:=public.authorization_billing_context();company uuid;sources jsonb;ref jsonb;decision jsonb;document uuid;visible boolean;
BEGIN
 IF _bucket<>ALL(ARRAY['fatture-xml','documenti-fiscali']) THEN RETURN NULL;END IF;
 IF split_part(_name,'/',1)!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL;END IF;
 company:=split_part(_name,'/',1)::uuid;
 IF NOT(context?company::text) OR NOT EXISTS(SELECT 1 FROM jsonb_each(context->company::text) r
  WHERE r.key IN('can_view_billing.1','can_view_billing.9') AND(r.value->>'overridden')::boolean IS TRUE) THEN RETURN NULL;END IF;
 sources:=private.authorization_billing_file_sources(_bucket,_name);
 -- Incoming XML and other native source domains retain all original policies.
 IF sources IS NULL THEN RETURN NULL;END IF;
 IF auth.uid() IS NULL OR public.utente_bloccato() OR company IS DISTINCT FROM public.get_my_company_id()
  OR _name~'(^|/)[.]{1,2}(/|$)|//|/$|[?#%]' OR position(chr(92) IN _name)>0
  OR(sources->>'valid')::boolean IS NOT TRUE THEN RETURN false;END IF;
 decision:=context->company::text->'can_view_billing.9';
 IF(decision->>'overridden')::boolean IS TRUE AND(decision->>'allowed')::boolean IS NOT TRUE THEN RETURN false;END IF;
 FOR ref IN SELECT value FROM jsonb_array_elements(sources->'refs') LOOP
  document:=(ref->>'id')::uuid;
  IF(ref->>'company_id')::uuid IS DISTINCT FROM company THEN RETURN false;END IF;
  IF coalesce((decision->>'granted')::boolean,false) THEN
   IF private.authorization_billing_actor_source(auth.uid(),company,ref->>'kind',document) IS NOT TRUE THEN RETURN false;END IF;
  ELSE
   -- Inherited export follows actual caller-visible rows after a billing deny,
   -- including independent PN/source reads. There is no positive role policy.
   IF ref->>'kind'='fiscal' THEN SELECT EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=document AND company_id=company AND deleted_at IS NULL) INTO visible;
   ELSE SELECT EXISTS(SELECT 1 FROM public.invoices WHERE id=document AND company_id=company AND deleted_at IS NULL) INTO visible;END IF;
   IF NOT visible OR private.authorization_billing_actor_source(auth.uid(),company,ref->>'kind',document) IS NOT TRUE THEN RETURN false;END IF;
  END IF;
 END LOOP;
 RETURN jsonb_array_length(sources->'refs')>0;
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_artifact_executor;
ALTER FUNCTION public.authorization_billing_file_decision(text,text) OWNER TO eic_billing_artifact_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_artifact_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_file_decision(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_file_decision(text,text) TO authenticated;
CREATE POLICY authorization_billing_artifact_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING(coalesce(public.authorization_billing_file_decision(bucket_id,name),true));
-- Only these exact native finance/original clauses accept the finite
-- alternative; permissive tenant rules and every unrelated bucket stay.
DO $policies$
DECLARE spec record;policy record;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('permessi_file_uffici',$nativepolicy$
CASE bucket_id
    WHEN 'fatture-xml'::text THEN (( SELECT utente_super_admin() AS utente_super_admin) OR (azienda_del_percorso(name) = ANY (( SELECT aziende_area(ARRAY['can_view_controllo_gestione'::text, 'can_view_cruscotto'::text, 'can_view_billing'::text, 'can_view_costs'::text, 'can_view_financial_reports'::text, 'can_view_prima_nota'::text, 'can_view_tesoreria'::text, 'can_view_scadenzario'::text, 'can_manage_payments'::text, 'can_view_forecast'::text]) AS aziende_area)::uuid[])))
    WHEN 'documenti-fiscali'::text THEN (( SELECT utente_super_admin() AS utente_super_admin) OR (azienda_del_percorso(name) = ANY (( SELECT aziende_area(ARRAY['can_view_billing'::text, 'can_view_costs'::text, 'can_view_prima_nota'::text, 'can_view_tesoreria'::text, 'can_view_scadenzario'::text, 'can_manage_payments'::text, 'can_view_warehouse'::text, 'can_edit_orders'::text]) AS aziende_area)::uuid[])))
    WHEN 'computi'::text THEN (NOT ( SELECT utente_e_cliente_esterno() AS utente_e_cliente_esterno))
    WHEN 'ddt_attachments'::text THEN (NOT ( SELECT utente_e_cliente_esterno() AS utente_e_cliente_esterno))
    WHEN 'order-attachments'::text THEN ((NOT ( SELECT e_solo_campo() AS e_solo_campo)) OR file_ordine_di_mia_commessa(name))
    ELSE true
END$nativepolicy$),
  ('originale_xml_emessa_visibile',$nativepolicy$
CASE
    WHEN ((bucket_id = 'fatture-xml'::text) AND (name ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}/emesse-importate/'::text)) THEN private.originale_xml_emessa_visibile(name)
    ELSE true
END$nativepolicy$)
 )x(name,expected) LOOP
  SELECT p.oid,p.polcmd,p.polpermissive,pg_get_expr(p.polqual,p.polrelid) qual INTO policy FROM pg_policy p WHERE p.polrelid='storage.objects'::regclass AND p.polname=spec.name;
  IF policy.oid IS NULL OR policy.polcmd<>'r' OR policy.polpermissive OR policy.qual IS DISTINCT FROM spec.expected THEN
   RAISE EXCEPTION 'Fiscal storage policy drift: %',spec.name USING ERRCODE='55000';END IF;
  EXECUTE format('ALTER POLICY %I ON storage.objects USING(coalesce(public.authorization_billing_file_decision(bucket_id,name),(%s)))',spec.name,policy.qual);
 END LOOP;
END $policies$;
COMMIT;
