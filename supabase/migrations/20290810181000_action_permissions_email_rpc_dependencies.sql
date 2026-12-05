-- Preserve every native company/document/ownership predicate and original ACL.
-- Both commercial factory paths need the same additional action filter.
BEGIN;
CREATE VIEW private.authorization_email_search WITH(security_invoker=true,security_barrier=true) AS
 SELECT * FROM private.authorization_email_inbox WHERE
 public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.3');
CREATE VIEW private.authorization_document_email_delivery WITH(security_invoker=true,security_barrier=true) AS
 SELECT * FROM public.email_delivery_log WHERE
 public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_documenti.3');
REVOKE ALL ON private.authorization_email_search,private.authorization_document_email_delivery FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.authorization_email_search,private.authorization_document_email_delivery TO authenticated,service_role;

CREATE FUNCTION public.authorization_email_resource_guard(_id uuid,_kind text,_action text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();company uuid;context jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=actor AND r.key LIKE 'email_operativa.%' AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN;END IF;
 IF _kind='message' THEN SELECT company_id INTO company FROM public.email_inbox WHERE id=_id;
 ELSIF _kind='load' THEN SELECT company_id INTO company FROM public.email_ddt_carico WHERE id=_id;
 ELSIF _kind='deadline' THEN SELECT company_id INTO company FROM public.email_scadenza_bozza WHERE id=_id;
 ELSIF _kind='sequence' THEN SELECT company_id INTO company FROM public.sequenze WHERE id=_id;
 ELSIF _kind='sequence_run' THEN SELECT company_id INTO company FROM public.sequenze_esecuzioni WHERE id=_id;
 ELSIF _kind='sequence_send' THEN SELECT company_id INTO company FROM public.sequenze_invii WHERE id=_id;
 ELSIF _kind='cleanup' THEN SELECT company_id INTO company FROM public.bonifica_azioni WHERE id=_id;
 ELSIF _kind='company' THEN company:=public.get_effective_company_id();
 ELSE RAISE EXCEPTION 'Unknown email resource' USING ERRCODE='22023';END IF;
 IF company IS NULL THEN RAISE EXCEPTION 'Email resource unavailable' USING ERRCODE='42501';END IF;
 context:=private.authorization_email_write_context(company);
 IF _action<>ALL(ARRAY['email_operativa.8','email_operativa.10','email_operativa.11'])
  OR NOT public.authorization_email_overlay(context,company,'email_operativa.1')
  OR NOT public.authorization_email_overlay(context,company,'email_operativa.2')
  OR NOT public.authorization_email_overlay(context,company,_action) THEN
  RAISE EXCEPTION 'Email operation denied' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_resource_guard(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_resource_guard(uuid,text,text) TO authenticated,service_role;

DO $native$
DECLARE target record;entry oid;native record;body text;found integer;kind text;
BEGIN
 FOR target IN SELECT * FROM(VALUES
  ('email_structured_search',5,'7d69ab297ebdc5406ba1dd6b0ed53fd9','search',NULL),
  ('email_semantic_search',2,'f90ad146d9dcbc17d67f0e7baec96f9f','search',NULL),
  ('documento_email_storico',1,'51f40073dde32c9d52dfb6eb1e8c4159','document',NULL),
  ('fattura_importata_email_storico',1,'909d3e71f24aaa760470f6017a6a6320','document',NULL),
  ('documenti_email_ultimo_invio',1,'ea72e76fe190cc0b1f1ff5e914a40172','document',NULL),
  ('fatture_email_ultimo_invio',1,'90c43c0358216ab3714a277734b4c888','document',NULL),
  ('cliente_email_storico',2,'2b7994c4f7c2dafeddc1dfd6166fadbf','document',NULL),
  ('scheda_email_inviate',3,'30c49125aec5682a8ee4164bb41933e9','document',NULL),
  ('email_scadenza_conferma',1,'6212514a28c3cc659f8b18b7b2f6b5a3','command',
   'PERFORM public.authorization_email_resource_guard($1,''deadline'',''email_operativa.10'');'),
  ('conferma_carico_ddt',2,'7602ae12dbcd4ac0aac8b7f22c430c99','command',
   'PERFORM public.authorization_email_resource_guard($1,''load'',''email_operativa.10'');'),
  ('registra_correzione_email',5,'b2918e4e08174e510bc66a75f100eae3','command',
   'PERFORM public.authorization_email_resource_guard($1,''message'',''email_operativa.11'');'),
  ('reclassify_email_manuale',4,'fba33691ca242473356c68a6a6496d75','command',
   'PERFORM public.authorization_email_resource_guard($1,''message'',''email_operativa.11'');'),
  ('sequenza_approva_attiva',2,'91e273aa997e0dd797ab86f989d587f1','command','PERFORM public.authorization_email_resource_guard($1,''sequence'',''email_operativa.11'');'),
  ('sequenza_enroll',9,'17dfb11ce206f6f3546405c346f43741','command','PERFORM public.authorization_email_resource_guard($1,''sequence'',''email_operativa.11'');'),
  ('sequenza_invio_conferma',2,'d6596c599b2a31ceeda1d7b27975b564','command','PERFORM public.authorization_email_resource_guard($1,''sequence_send'',''email_operativa.11'');'),
  ('sequenza_esecuzione_stato',2,'2eb285536e9e153d7a1f4b01a9c9563f','command','PERFORM public.authorization_email_resource_guard($1,''sequence_run'',''email_operativa.11'');'),
  ('bonifica_archivia_categoria',1,'6e6b9d67b3983a1a1e8ced3ed2411a2d','command','PERFORM public.authorization_email_resource_guard(NULL,''company'',''email_operativa.8'');'),
  ('bonifica_annulla',1,'34a26700132fc4a89e20ab62f3fee6d8','command','PERFORM public.authorization_email_resource_guard($1,''cleanup'',''email_operativa.8'');'),
  ('bonifica_overview',0,'cdb67ab89f9800c2b1c8890fd0f4c085','command','PERFORM public.authorization_email_resource_guard(NULL,''company'',''email_operativa.11'');'),
  ('email_learning_dashboard',1,'b27a3c5d54febd649a4d606e16ecb6fe','command','PERFORM public.authorization_email_resource_guard(NULL,''company'',''email_operativa.11'');'),
  ('email_ai_cascade_stats',1,'d2aed92a3c1e28da241d72fbc66e2838','command','PERFORM public.authorization_email_resource_guard(NULL,''company'',''email_operativa.11'');')
 )t(name,argc,hash,mode,prefix) LOOP
  SELECT min(p.oid::bigint)::oid,count(*) INTO entry,found FROM pg_proc p
   WHERE p.pronamespace='public'::regnamespace AND p.proname=target.name AND p.pronargs=target.argc;
  IF found<>1 THEN RAISE EXCEPTION 'Native email dependency missing/ambiguous: %',target.name USING ERRCODE='55000';END IF;
  found:=0;
  -- The factory copies prosrc byte for byte. Also accept the still-native
  -- public body when a function was created after the factory in fresh replay.
  FOR native IN SELECT p.oid,p.prosrc,p.prosecdef,p.proacl,pg_get_functiondef(p.oid) AS definition
   FROM pg_proc p WHERE(p.oid=entry AND md5(p.prosrc)=target.hash)
    OR(p.pronamespace='private'::regnamespace AND p.proname IN('commercial_raw_rpc_'||entry::text,'commercial_rls_rpc_'||entry::text)) LOOP
   IF md5(native.prosrc)<>target.hash THEN RAISE EXCEPTION 'Native email dependency drift: % (%)',target.name,md5(native.prosrc) USING ERRCODE='55000';END IF;
   IF target.mode='search' THEN
    body:=replace(native.prosrc,'public.email_inbox','private.authorization_email_search');
   ELSIF target.mode='document' THEN
    body:=replace(native.prosrc,'public.email_delivery_log','private.authorization_document_email_delivery');
   ELSE
    body:=regexp_replace(native.prosrc,'(^|\n)([ \t]*)BEGIN([ \t\r\n])',E'\\1\\2BEGIN '||target.prefix||E'\\3','i');
   END IF;
   IF body=native.prosrc THEN RAISE EXCEPTION 'Native email dependency patch absent: %',target.name USING ERRCODE='55000';END IF;
   EXECUTE replace(native.definition,native.prosrc,body);
   IF(SELECT proacl FROM pg_proc WHERE oid=native.oid) IS DISTINCT FROM native.proacl
    OR(SELECT prosecdef FROM pg_proc WHERE oid=native.oid) IS DISTINCT FROM native.prosecdef THEN
    RAISE EXCEPTION 'Native email dependency privileges changed: %',target.name USING ERRCODE='55000';END IF;
   found:=found+1;
  END LOOP;
  IF found NOT IN(1,2) THEN RAISE EXCEPTION 'Native email dependency route missing: %',target.name USING ERRCODE='55000';END IF;
 END LOOP;
END $native$;
COMMIT;
