-- Preserve every native company/document/ownership predicate and original ACL.
-- Both commercial factory paths need the same additional action filter.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Forma verificata dei rami nativi dopo 20290823151000_ristretti_ufficio_passaggi_interni (main,
-- in produzione dal 07/12/2026): nei rami ristretti le chiamate agli aiuti chiusi sono diventate
-- private.<aiuto>( e, per le funzioni senza dati di vendita, l'ingresso manda i ristretti al corpo
-- ufficiale. Queste funzioni riportano un sorgente alla forma già verificata: le impronte restano
-- quelle riviste e un cambiamento vero ferma ancora la migrazione. Solo proprietario, nessun GRANT;
-- identiche in ogni migrazione che le usa (CREATE OR REPLACE).
-- Corpo: le chiamate senza prefisso di schema (public.x( / private.x( / x( sono la stessa forma).
CREATE OR REPLACE FUNCTION private.authorization_native_unqualified(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(_source,'(public|private)\.([a-z_][a-z0-9_]*)\(','\2(','g')
$function$;
-- Un ramo della funzione _entry vale come verificato se ha una delle impronte riviste, oppure
-- se è il ramo ristretto e coincide, a meno del prefisso delle chiamate, con il corpo ufficiale
-- della stessa funzione che ha una delle impronte riviste. Nient'altro passa.
CREATE OR REPLACE FUNCTION private.authorization_native_branch_reviewed(_routine oid,_entry oid,_hashes text[])
RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path=''
AS $function$
 SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc r WHERE r.oid=_routine AND md5(r.prosrc)=ANY(_hashes))
  OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc i
   JOIN pg_catalog.pg_proc w ON w.pronamespace='private'::regnamespace AND w.proname='commercial_raw_rpc_'||_entry::text
    AND w.proargtypes=i.proargtypes AND w.prosecdef AND md5(w.prosrc)=ANY(_hashes)
   WHERE i.oid=_routine AND i.pronamespace='private'::regnamespace AND i.proname='commercial_rls_rpc_'||_entry::text AND NOT i.prosecdef
    AND private.authorization_native_unqualified(i.prosrc)=private.authorization_native_unqualified(w.prosrc))
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_unqualified(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_branch_reviewed(oid,oid,text[]) FROM PUBLIC,anon,authenticated,service_role;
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
  ('scheda_email_inviate',3,'30c49125aec5682a8ee4164bb41933e9,525e167fad9f74eddc08894d2e556ba2','document',NULL),
  ('email_scadenza_conferma',1,'d6c671ab37cfc888072cd44eef2e7b3c,3cf81ffdcc9148de7306239bf0f9c639','command',
   'PERFORM public.authorization_email_resource_guard($1,''deadline'',''email_operativa.10'');'),
  ('conferma_carico_ddt',2,'ba459c34d7448826a7292446290abfdc','command',
   'PERFORM public.authorization_email_resource_guard($1,''load'',''email_operativa.10'');'),
  ('registra_correzione_email',5,'b2918e4e08174e510bc66a75f100eae3,c5a2f0e1e6293edd3158e7c68006fa94','command',
   'PERFORM public.authorization_email_resource_guard($1,''message'',''email_operativa.11'');'),
  ('reclassify_email_manuale',4,'fba33691ca242473356c68a6a6496d75,61a92745e321fa41049c231df3edb61a','command',
   'PERFORM public.authorization_email_resource_guard($1,''message'',''email_operativa.11'');'),
  ('sequenza_approva_attiva',2,'1e8faae3b39ed6ac24ac58bc52dc7155','command','PERFORM public.authorization_email_resource_guard($1,''sequence'',''email_operativa.11'');'),
  ('sequenza_enroll',9,'a0b023450c59f84dd62aab9cea62c66b,5cdb0e28979f6519512562d63f635d23','command','PERFORM public.authorization_email_resource_guard($1,''sequence'',''email_operativa.11'');'),
  ('sequenza_invio_conferma',2,'915bdbdf19baffa2786f34c87ffd88e1,5bf4aaae34d2b9d2d467dbd5e47a83b1','command','PERFORM public.authorization_email_resource_guard($1,''sequence_send'',''email_operativa.11'');'),
  ('sequenza_esecuzione_stato',2,'42ff64c95bb6be57bc74b5210626cf24,460c5c355f95bcbfe4ecbc248528f296','command','PERFORM public.authorization_email_resource_guard($1,''sequence_run'',''email_operativa.11'');'),
  ('bonifica_archivia_categoria',1,'6e6b9d67b3983a1a1e8ced3ed2411a2d,97b4251141feafddc6cc1b219f1dbd09','command','PERFORM public.authorization_email_resource_guard(NULL,''company'',''email_operativa.8'');'),
  ('bonifica_annulla',1,'34a26700132fc4a89e20ab62f3fee6d8','command','PERFORM public.authorization_email_resource_guard($1,''cleanup'',''email_operativa.8'');'),
  ('bonifica_overview',0,'cdb67ab89f9800c2b1c8890fd0f4c085','command','PERFORM public.authorization_email_resource_guard(NULL,''company'',''email_operativa.11'');'),
  ('email_learning_dashboard',1,'b27a3c5d54febd649a4d606e16ecb6fe,b6227bc7eb1f3ef775eadf85c87edc92','command','PERFORM public.authorization_email_resource_guard(NULL,''company'',''email_operativa.11'');'),
  ('email_ai_cascade_stats',1,'d2aed92a3c1e28da241d72fbc66e2838','command','PERFORM public.authorization_email_resource_guard(NULL,''company'',''email_operativa.11'');')
 )t(name,argc,hash,mode,prefix) LOOP
  SELECT min(p.oid::bigint)::oid,count(*) INTO entry,found FROM pg_proc p
   WHERE p.pronamespace='public'::regnamespace AND p.proname=target.name AND p.pronargs=target.argc;
  IF found<>1 THEN RAISE EXCEPTION 'Native email dependency missing/ambiguous: %',target.name USING ERRCODE='55000';END IF;
  found:=0;
  -- Due impronte = il corpo nei file e quello in produzione (stesso codice, spazi e commenti diversi; letto il 26/12/2026).
  -- The factory copies prosrc byte for byte. Also accept the still-native
  -- public body when a function was created after the factory in fresh replay.
  FOR native IN SELECT p.oid,p.prosrc,p.prosecdef,p.proacl,pg_get_functiondef(p.oid) AS definition
   FROM pg_proc p WHERE(p.oid=entry AND md5(p.prosrc)=ANY(string_to_array(target.hash,',')))
    OR(p.pronamespace='private'::regnamespace AND p.proname IN('commercial_raw_rpc_'||entry::text,'commercial_rls_rpc_'||entry::text))
   ORDER BY p.proname DESC LOOP -- prima il ramo ristretto, confrontato col corpo ufficiale intatto
   IF NOT private.authorization_native_branch_reviewed(native.oid,entry,string_to_array(target.hash,',')) THEN RAISE EXCEPTION 'Native email dependency drift: % (%)',target.name,md5(native.prosrc) USING ERRCODE='55000';END IF;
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
  IF found NOT IN(1,2) OR found<>(SELECT CASE WHEN count(*)=2 THEN 2 ELSE 1 END FROM pg_proc x WHERE x.pronamespace='private'::regnamespace AND x.proname IN('commercial_raw_rpc_'||entry::text,'commercial_rls_rpc_'||entry::text)) THEN RAISE EXCEPTION 'Native email dependency route missing: %',target.name USING ERRCODE='55000';END IF;
 END LOOP;
END $native$;
COMMIT;
