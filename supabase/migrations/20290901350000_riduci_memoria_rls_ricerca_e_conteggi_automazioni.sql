-- Prepared joint rollout; requires approval. Pool and compute remain unchanged.
BEGIN;

SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=public,extensions;
DO $precondition$ BEGIN
IF (SELECT md5(pg_get_expr(polqual,polrelid)) FROM pg_policy WHERE polrelid='search_private.invoice_postings'::regclass AND polname='source_visibility') IS NULL OR (SELECT md5(pg_get_expr(polqual,polrelid)) FROM pg_policy WHERE polrelid='search_private.invoice_postings'::regclass AND polname='source_visibility') NOT IN ('f5dc0700e9ff6a068a27ce59013db83e','c45445231b2f97ea2feaf5e6d0aa7416') THEN RAISE EXCEPTION 'Policy invoice_postings changed; abort for review'; END IF;
IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='search_private.invoice_postings'::regclass) THEN RAISE EXCEPTION 'RLS unexpectedly disabled on invoice_postings'; END IF;
IF (SELECT md5(pg_get_expr(polqual,polrelid)) FROM pg_policy WHERE polrelid='search_private.invoice_units'::regclass AND polname='source_visibility') IS NULL OR (SELECT md5(pg_get_expr(polqual,polrelid)) FROM pg_policy WHERE polrelid='search_private.invoice_units'::regclass AND polname='source_visibility') NOT IN ('bc19a9a43b0979e0b3854c82b66fc872','307d0020fba80911575ca236ad35d207') THEN RAISE EXCEPTION 'Policy invoice_units changed; abort for review'; END IF;
IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='search_private.invoice_units'::regclass) THEN RAISE EXCEPTION 'RLS unexpectedly disabled on invoice_units'; END IF;
IF to_regprocedure('search_private.invoice_acl_native()') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('search_private.invoice_acl_native()') AND (md5(prosrc)<>'9109c36cf8327aa84533bacbeeae2502' OR prosecdef OR provolatile<>'s' OR proconfig IS DISTINCT FROM ARRAY['search_path=""'])) THEN RAISE EXCEPTION 'Helper invoice_acl_native changed; abort for review'; END IF;
IF to_regprocedure('search_private.invoice_acl_imported()') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('search_private.invoice_acl_imported()') AND (md5(prosrc)<>'4f3c0559dc51b9de12d791ae0e92ba9c' OR prosecdef OR provolatile<>'s' OR proconfig IS DISTINCT FROM ARRAY['search_path=""'])) THEN RAISE EXCEPTION 'Helper invoice_acl_imported changed; abort for review'; END IF;
IF to_regprocedure('search_private.invoice_acl_receipts()') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('search_private.invoice_acl_receipts()') AND (md5(prosrc)<>'c918e7e4b8afde5502eba3a5807dc6ae' OR prosecdef OR provolatile<>'s' OR proconfig IS DISTINCT FROM ARRAY['search_path=""'])) THEN RAISE EXCEPTION 'Helper invoice_acl_receipts changed; abort for review'; END IF;
IF to_regprocedure('search_private.invoice_acl_ddt_lines()') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('search_private.invoice_acl_ddt_lines()') AND (md5(prosrc)<>'63c5cbf602fcec3294831938c9b7f327' OR prosecdef OR provolatile<>'s' OR proconfig IS DISTINCT FROM ARRAY['search_path=""'])) THEN RAISE EXCEPTION 'Helper invoice_acl_ddt_lines changed; abort for review'; END IF;
IF to_regprocedure('search_private.invoice_acl_native_ddt()') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('search_private.invoice_acl_native_ddt()') AND (md5(prosrc)<>'794497ced48abad2583943e6f8cad497' OR prosecdef OR provolatile<>'s' OR proconfig IS DISTINCT FROM ARRAY['search_path=""'])) THEN RAISE EXCEPTION 'Helper invoice_acl_native_ddt changed; abort for review'; END IF;
IF to_regprocedure('search_private.invoice_acl_attachments()') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('search_private.invoice_acl_attachments()') AND (md5(prosrc)<>'5933e9ec99f5058b4a5df97473678e9d' OR prosecdef OR provolatile<>'s' OR proconfig IS DISTINCT FROM ARRAY['search_path=""'])) THEN RAISE EXCEPTION 'Helper invoice_acl_attachments changed; abort for review'; END IF;
IF to_regprocedure('search_private.invoice_acl_order_lines()') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('search_private.invoice_acl_order_lines()') AND (md5(prosrc)<>'5c1af5fcdf534b4fc5c3488298b14deb' OR prosecdef OR provolatile<>'s' OR proconfig IS DISTINCT FROM ARRAY['search_path=""'])) THEN RAISE EXCEPTION 'Helper invoice_acl_order_lines changed; abort for review'; END IF;
END $precondition$;
-- Original subqueries copied exactly into invoker functions; source-table RLS remains active.
CREATE OR REPLACE FUNCTION search_private.invoice_acl_receipts() RETURNS TABLE (document_id uuid, company_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $acl$
SELECT f.id, f.company_id FROM public.fatture_ricevute f WHERE f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
         UNION ALL SELECT f.id, f.company_id FROM public.fatture_ricevute f WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL;
$acl$;
REVOKE ALL ON FUNCTION search_private.invoice_acl_receipts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION search_private.invoice_acl_receipts() TO authenticated;

CREATE OR REPLACE FUNCTION search_private.invoice_acl_native() RETURNS TABLE (document_id uuid, company_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $acl$
SELECT f.id, f.company_id FROM public.documenti_fiscali f WHERE f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND f.deleted_at IS NULL
         UNION ALL SELECT f.id, f.company_id FROM public.documenti_fiscali f WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND f.deleted_at IS NULL;
$acl$;
REVOKE ALL ON FUNCTION search_private.invoice_acl_native() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION search_private.invoice_acl_native() TO authenticated;

CREATE OR REPLACE FUNCTION search_private.invoice_acl_imported() RETURNS TABLE (document_id uuid, company_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $acl$
SELECT f.id, f.company_id FROM public.invoices f WHERE f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND f.deleted_at IS NULL
         UNION ALL SELECT f.id, f.company_id FROM public.invoices f WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND f.deleted_at IS NULL;
$acl$;
REVOKE ALL ON FUNCTION search_private.invoice_acl_imported() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION search_private.invoice_acl_imported() TO authenticated;

CREATE OR REPLACE FUNCTION search_private.invoice_acl_order_lines() RETURNS TABLE (company_id uuid, document_id uuid, order_id uuid, item_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $acl$
SELECT p.company_id, x.doc, p.id, i.id FROM public.purchase_orders p
         JOIN public.purchase_order_items i ON i.purchase_order_id = p.id AND i.company_id = p.company_id
         JOIN (SELECT f.id AS doc, f.company_id, f.purchase_order_id AS po FROM public.fatture_ricevute f WHERE f.purchase_order_id IS NOT NULL
               UNION SELECT l.fattura_id, l.company_id, l.purchase_order_id FROM public.fattura_ricevuta_ordini l) x
           ON x.po = p.id AND x.company_id = p.company_id
        WHERE p.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
       UNION ALL
       SELECT p.company_id, x.doc, p.id, i.id FROM public.purchase_orders p
         JOIN public.purchase_order_items i ON i.purchase_order_id = p.id AND i.company_id = p.company_id
         JOIN (SELECT f.id AS doc, f.company_id, f.purchase_order_id AS po FROM public.fatture_ricevute f WHERE f.purchase_order_id IS NOT NULL
               UNION SELECT l.fattura_id, l.company_id, l.purchase_order_id FROM public.fattura_ricevuta_ordini l) x
           ON x.po = p.id AND x.company_id = p.company_id
        WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL;
$acl$;
REVOKE ALL ON FUNCTION search_private.invoice_acl_order_lines() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION search_private.invoice_acl_order_lines() TO authenticated;

CREATE OR REPLACE FUNCTION search_private.invoice_acl_ddt_lines() RETURNS TABLE (company_id uuid, document_id uuid, ddt_id uuid, line_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $acl$
SELECT l.company_id, l.fattura_ricevuta_id, l.ddt_ricezione_id, r.id FROM public.fattura_ddt l
         JOIN public.ddt_ricezione d ON d.id = l.ddt_ricezione_id AND d.company_id = l.company_id
         JOIN public.ddt_righe r ON r.ddt_ricezione_id = d.id AND r.company_id = d.company_id
        WHERE l.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
       UNION ALL
       SELECT l.company_id, l.fattura_ricevuta_id, l.ddt_ricezione_id, r.id FROM public.fattura_ddt l
         JOIN public.ddt_ricezione d ON d.id = l.ddt_ricezione_id AND d.company_id = l.company_id
         JOIN public.ddt_righe r ON r.ddt_ricezione_id = d.id AND r.company_id = d.company_id
        WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL;
$acl$;
REVOKE ALL ON FUNCTION search_private.invoice_acl_ddt_lines() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION search_private.invoice_acl_ddt_lines() TO authenticated;

CREATE OR REPLACE FUNCTION search_private.invoice_acl_native_ddt() RETURNS TABLE (company_id uuid, document_id uuid, ddt_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $acl$
SELECT d.company_id, d.ddt_fattura_id, d.id FROM public.documenti_fiscali d WHERE d.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND d.tipo = 'ddt' AND d.deleted_at IS NULL
         UNION ALL SELECT d.company_id, d.ddt_fattura_id, d.id FROM public.documenti_fiscali d WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND d.tipo = 'ddt' AND d.deleted_at IS NULL;
$acl$;
REVOKE ALL ON FUNCTION search_private.invoice_acl_native_ddt() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION search_private.invoice_acl_native_ddt() TO authenticated;

CREATE OR REPLACE FUNCTION search_private.invoice_acl_attachments() RETURNS TABLE (source text, company_id uuid, document_id uuid, attachment_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $acl$
SELECT 'ricevute'::text, a.company_id, a.fattura_ricevuta_id, a.id FROM public.fattura_allegati a WHERE a.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND a.fattura_ricevuta_id IS NOT NULL
         UNION ALL SELECT 'ricevute'::text, a.company_id, a.fattura_ricevuta_id, a.id FROM public.fattura_allegati a WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND a.fattura_ricevuta_id IS NOT NULL
       UNION ALL SELECT 'native'::text, a.company_id, a.documento_fiscale_id, a.id FROM public.fattura_allegati a WHERE a.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND a.documento_fiscale_id IS NOT NULL
         UNION ALL SELECT 'native'::text, a.company_id, a.documento_fiscale_id, a.id FROM public.fattura_allegati a WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND a.documento_fiscale_id IS NOT NULL
       UNION ALL SELECT 'importate'::text, a.company_id, a.invoice_id, a.id FROM public.fattura_allegati a WHERE a.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND a.invoice_id IS NOT NULL
         UNION ALL SELECT 'importate'::text, a.company_id, a.invoice_id, a.id FROM public.fattura_allegati a WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND a.invoice_id IS NOT NULL;
$acl$;
REVOKE ALL ON FUNCTION search_private.invoice_acl_attachments() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION search_private.invoice_acl_attachments() TO authenticated;

ALTER POLICY source_visibility ON search_private.invoice_postings USING (
(CASE invoice_postings.source
   WHEN 'ricevute' THEN (invoice_postings.document_id, invoice_postings.company_id) IN (SELECT * FROM search_private.invoice_acl_receipts())
   WHEN 'native' THEN (invoice_postings.document_id, invoice_postings.company_id) IN (SELECT * FROM search_private.invoice_acl_native())
   WHEN 'importate' THEN (invoice_postings.document_id, invoice_postings.company_id) IN (SELECT * FROM search_private.invoice_acl_imported())
     AND (invoice_postings.unit_key !~~ 'import-line:%' OR EXISTS (SELECT 1 FROM public.invoice_lines l
           WHERE l.id = search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2)) AND l.invoice_id = invoice_postings.document_id))
   ELSE false END)
AND (CASE
   WHEN invoice_postings.unit_key !~ '^(attachment:|attachment_ocr:|related_ddt:|related_oda:|related_native_ddt:)' THEN true
   WHEN invoice_postings.unit_key ~~ 'related_oda:%' THEN invoice_postings.source = 'ricevute'
     AND (invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 3))) IN (SELECT * FROM search_private.invoice_acl_order_lines())
   WHEN invoice_postings.unit_key ~~ 'related_ddt:%' THEN invoice_postings.source = 'ricevute'
     AND (invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 3))) IN (SELECT * FROM search_private.invoice_acl_ddt_lines())
   WHEN invoice_postings.unit_key ~~ 'related_native_ddt:%' THEN invoice_postings.source = 'native'
     AND (invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2))) IN (SELECT * FROM search_private.invoice_acl_native_ddt())
   WHEN invoice_postings.unit_key ~~ 'attachment:%' THEN
     (invoice_postings.source, invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2))) IN (SELECT * FROM search_private.invoice_acl_attachments())
   ELSE search_private.extra_visible(invoice_postings.source, invoice_postings.document_id, invoice_postings.company_id, invoice_postings.unit_key) END)
);

ALTER POLICY source_visibility ON search_private.invoice_units USING (
(CASE invoice_units.source
   WHEN 'ricevute' THEN (invoice_units.document_id, invoice_units.company_id) IN (SELECT * FROM search_private.invoice_acl_receipts())
   WHEN 'native' THEN (invoice_units.document_id, invoice_units.company_id) IN (SELECT * FROM search_private.invoice_acl_native())
   WHEN 'importate' THEN (invoice_units.document_id, invoice_units.company_id) IN (SELECT * FROM search_private.invoice_acl_imported())
     AND (invoice_units.unit_key !~~ 'import-line:%' OR EXISTS (SELECT 1 FROM public.invoice_lines l
           WHERE l.id = search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2)) AND l.invoice_id = invoice_units.document_id))
   ELSE false END)
AND (CASE
   WHEN invoice_units.unit_key !~ '^(attachment:|attachment_ocr:|related_ddt:|related_oda:|related_native_ddt:)' THEN true
   WHEN invoice_units.unit_key ~~ 'related_oda:%' THEN invoice_units.source = 'ricevute'
     AND (invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 3))) IN (SELECT * FROM search_private.invoice_acl_order_lines())
   WHEN invoice_units.unit_key ~~ 'related_ddt:%' THEN invoice_units.source = 'ricevute'
     AND (invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 3))) IN (SELECT * FROM search_private.invoice_acl_ddt_lines())
   WHEN invoice_units.unit_key ~~ 'related_native_ddt:%' THEN invoice_units.source = 'native'
     AND (invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2))) IN (SELECT * FROM search_private.invoice_acl_native_ddt())
   WHEN invoice_units.unit_key ~~ 'attachment:%' THEN
     (invoice_units.source, invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2))) IN (SELECT * FROM search_private.invoice_acl_attachments())
   ELSE search_private.extra_visible(invoice_units.source, invoice_units.document_id, invoice_units.company_id, invoice_units.unit_key) END)
);
DO $postcondition$ BEGIN
IF (SELECT md5(pg_get_expr(polqual,polrelid)) FROM pg_policy WHERE polrelid='search_private.invoice_postings'::regclass AND polname='source_visibility') IS DISTINCT FROM 'c45445231b2f97ea2feaf5e6d0aa7416' THEN RAISE EXCEPTION 'Unexpected policy fingerprint: invoice_postings'; END IF;
IF (SELECT md5(pg_get_expr(polqual,polrelid)) FROM pg_policy WHERE polrelid='search_private.invoice_units'::regclass AND polname='source_visibility') IS DISTINCT FROM '307d0020fba80911575ca236ad35d207' THEN RAISE EXCEPTION 'Unexpected policy fingerprint: invoice_units'; END IF;
IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='search_private.invoice_acl_native()'::regprocedure AND md5(prosrc)='9109c36cf8327aa84533bacbeeae2502' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Helper verification failed: invoice_acl_native'; END IF;
IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='search_private.invoice_acl_imported()'::regprocedure AND md5(prosrc)='4f3c0559dc51b9de12d791ae0e92ba9c' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Helper verification failed: invoice_acl_imported'; END IF;
IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='search_private.invoice_acl_receipts()'::regprocedure AND md5(prosrc)='c918e7e4b8afde5502eba3a5807dc6ae' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Helper verification failed: invoice_acl_receipts'; END IF;
IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='search_private.invoice_acl_ddt_lines()'::regprocedure AND md5(prosrc)='63c5cbf602fcec3294831938c9b7f327' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Helper verification failed: invoice_acl_ddt_lines'; END IF;
IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='search_private.invoice_acl_native_ddt()'::regprocedure AND md5(prosrc)='794497ced48abad2583943e6f8cad497' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Helper verification failed: invoice_acl_native_ddt'; END IF;
IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='search_private.invoice_acl_attachments()'::regprocedure AND md5(prosrc)='5933e9ec99f5058b4a5df97473678e9d' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Helper verification failed: invoice_acl_attachments'; END IF;
IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='search_private.invoice_acl_order_lines()'::regprocedure AND md5(prosrc)='5c1af5fcdf534b4fc5c3488298b14deb' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Helper verification failed: invoice_acl_order_lines'; END IF;
END $postcondition$;

SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=public,extensions;
DO $commercial_pre$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)'::regprocedure
 AND md5(prosrc) IN('1a61c39c298ff4a59b630ff367902a63','51bfbc56216a4e47e919c0810d78b86a') AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=""']
 AND has_function_privilege('service_role',oid,'EXECUTE') AND NOT has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'Commercial database function or privileges changed; abort for review'; END IF;
END $commercial_pre$;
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
END $function$
;

DO $commercial_post$ BEGIN IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)'::regprocedure) IS DISTINCT FROM '51bfbc56216a4e47e919c0810d78b86a' THEN RAISE EXCEPTION 'Unexpected commercial database function fingerprint'; END IF;END $commercial_post$;
COMMIT;
