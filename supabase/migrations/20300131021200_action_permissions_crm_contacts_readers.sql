BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_crm_contact_visible(_context jsonb,_id uuid)RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''AS $fn$
DECLARE doc jsonb;
BEGIN
 IF _context='{}'::jsonb THEN RETURN true;END IF;
 SELECT to_jsonb(c)INTO doc FROM public.marketing_contacts c WHERE c.id=_id;
 RETURN doc IS NOT NULL AND public.authorization_crm_overlay(_context,(doc->>'company_id')::uuid,'contacts',1,doc);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_crm_contact_visible(jsonb,uuid)FROM PUBLIC,anon,authenticated,service_role;
-- Only the factory reader runs as owner. marketing_contatti_dei_gruppi and
-- contatti_per_email are native SECURITY INVOKER readers (not in the
-- commercial registry): the restrictive marketing_contacts policy already
-- narrows them, and they must not be rebuilt. If either ever becomes a
-- definer, stop here instead of leaving an unfiltered path.
DO $invoker_readers$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc WHERE oid IN('public.marketing_contatti_dei_gruppi(uuid,jsonb)'::regprocedure,'public.contatti_per_email(uuid,text[])'::regprocedure)AND prosecdef)
 OR EXISTS(SELECT 1 FROM private.commercial_rpc_versions WHERE to_regprocedure(signature)IN('public.marketing_contatti_dei_gruppi(uuid,jsonb)'::regprocedure,'public.contatti_per_email(uuid,text[])'::regprocedure))
 THEN RAISE EXCEPTION'CRM invoker reader class changed'USING ERRCODE='55000';END IF;
END $invoker_readers$;
-- Bound factory reader only. Registry source proves the native body before it
-- is copied verbatim to an owner-only function. Raw ACL/public dispatch/RLS
-- clones stay intact. The added filter only narrows already-authorized output.
DO $wrap$
DECLARE signature text;entry regprocedure;raw regprocedure;source text;original text;definition text;args text;f record;calls text;alias text;acl aclitem[];source_start text;
BEGIN
 FOREACH signature IN ARRAY ARRAY['public.marketing_contacts_cerca(text,uuid,integer,integer)']LOOP
  entry:=to_regprocedure(signature);
  SELECT v.original_definition INTO original FROM private.commercial_rpc_versions v WHERE to_regprocedure(v.signature)=entry;
  IF original IS NULL THEN RAISE EXCEPTION'CRM native reader registry changed: %',signature USING ERRCODE='55000';END IF;
  SELECT p.* INTO f FROM pg_proc p WHERE p.pronamespace='private'::regnamespace AND p.proname='commercial_raw_rpc_'||entry::oid::text;
  IF NOT FOUND OR NOT f.prosecdef OR NOT f.proretset OR f.proowner<>(SELECT proowner FROM pg_proc WHERE oid=entry)THEN RAISE EXCEPTION'CRM native reader class changed: %',signature USING ERRCODE='55000';END IF;
  raw:=f.oid::regprocedure;source:=f.prosrc;acl:=f.proacl;
  source_start:=substring(original FROM E'AS (\\$[A-Za-z_]*\\$)');
  IF source_start IS NULL OR split_part(original,source_start,2)IS DISTINCT FROM source THEN RAISE EXCEPTION'CRM native reader source changed: %',signature USING ERRCODE='55000';END IF;
  alias:='authorization_crm_native_reader_'||entry::oid::text;
  definition:=regexp_replace(pg_get_functiondef(raw),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||alias);EXECUTE definition;
  args:=pg_get_function_identity_arguments(raw);
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s)FROM PUBLIC,anon,authenticated,service_role',alias,args);
  SELECT string_agg('$'||n,',' ORDER BY n)INTO calls FROM generate_series(1,f.pronargs)n;
  definition:=pg_get_functiondef(raw);
  definition:=replace(definition,source_start||source||source_start,source_start||format('BEGIN RETURN QUERY WITH context AS MATERIALIZED(SELECT public.authorization_crm_read_context()value)SELECT r.* FROM private.%I(%s)r CROSS JOIN context WHERE private.authorization_crm_contact_visible(context.value,r.id);END',alias,calls)||source_start);
  IF definition=pg_get_functiondef(raw)THEN RAISE EXCEPTION'CRM reader wrapper unavailable: %',signature USING ERRCODE='55000';END IF;
  EXECUTE definition;
  IF(SELECT proacl FROM pg_proc WHERE oid=raw)IS DISTINCT FROM acl THEN RAISE EXCEPTION'CRM reader ACL changed'USING ERRCODE='55000';END IF;
 END LOOP;
END $wrap$;
-- Reuse the real advanced-filter compiler with a finite contact source. Its
-- opportunity/custom-field subqueries run as the actual caller under native
-- RLS, so consulting a contact never grants those child readers or values.
DO $groups$
DECLARE native text;source text;body text;marker text;
BEGIN
 -- Live native body, pinned to the production fingerprint (not registered).
 IF(SELECT md5(prosrc)FROM pg_proc WHERE oid='public.marketing_contatti_dei_gruppi(uuid,jsonb)'::regprocedure)IS DISTINCT FROM'2ab7979af2032b00dcfda9fbbf5c7681'
 THEN RAISE EXCEPTION'CRM group source compiler changed'USING ERRCODE='55000';END IF;
 native:=pg_get_functiondef('public.marketing_contatti_dei_gruppi(uuid,jsonb)'::regprocedure);
 marker:=substring(native FROM E'AS (\\$[A-Za-z_]*\\$)');body:=split_part(native,marker,2);
 source:=$expected$v_sql := format('select c.* from marketing_contacts c where c.company_id = %L%s',
    p_company,$expected$;
 IF body IS NULL OR length(body)-length(replace(body,source,''))<>length(source)THEN RAISE EXCEPTION'CRM group source compiler changed'USING ERRCODE='55000';END IF;
 body:=replace(body,source,$patched$v_sql := format('select c.* from public.authorization_crm_contacts(%L::uuid,%L) c where c.company_id = %L%s',
    p_company,p_intent,p_company,$patched$);
 EXECUTE 'CREATE FUNCTION public.authorization_crm_contacts_groups(p_company uuid,p_gruppi jsonb,p_intent text DEFAULT ''read'')RETURNS SETOF public.marketing_contacts LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public AS '||quote_literal(body);
END $groups$;
REVOKE ALL ON FUNCTION public.authorization_crm_contacts_groups(uuid,jsonb,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_contacts_groups(uuid,jsonb,text)TO authenticated;
COMMIT;
