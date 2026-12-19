-- Compute company membership once per statement for contacts without resource links.
-- Keep resource-linked rows, WITH CHECK, DELETE and every other RLS policy unchanged.
BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='5s';
DO $check$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid='public.marketing_contacts'::regclass AND polname='commercial_child_scope'
   AND NOT polpermissive AND polcmd='*' AND polroles=ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='authenticated')]
   AND md5(pg_get_expr(polqual,polrelid)) IN ('a5b5597687fca16e1af90bf4abaa0936','3daec3e2f4d6115407701c850f4e66a2')
   AND md5(pg_get_expr(polwithcheck,polrelid))='a5b5597687fca16e1af90bf4abaa0936')
   OR NOT(SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.marketing_contacts'::regclass) THEN
  RAISE EXCEPTION 'Unexpected marketing_contacts scope policy';
 END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_attribute WHERE attrelid='public.marketing_contacts'::regclass AND attnum>0 AND NOT attisdropped
   AND attname IN ('company_id','commercial_pipeline_id','commercial_calendar_id','commercial_opportunity_id') AND atttypid='uuid'::regtype)<>4
   OR NOT(SELECT attnotnull FROM pg_catalog.pg_attribute WHERE attrelid='public.marketing_contacts'::regclass AND attname='company_id') THEN
  RAISE EXCEPTION 'Unexpected contact scope columns';
 END IF;
 IF to_regprocedure('private.commercial_contact_member_companies()') IS NOT NULL AND NOT EXISTS
   (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=to_regprocedure('private.commercial_contact_member_companies()') AND md5(prosrc)='ab7f9aa3f72ea1f2361c2c3fb9e9dfc6') THEN
  RAISE EXCEPTION 'Contact membership helper already has another definition';
 END IF;
END $check$;

CREATE OR REPLACE FUNCTION private.commercial_contact_member_companies()
RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $body$
BEGIN
  -- The shortcut is valid only for the reviewed scope resolver and for contacts
  -- with no other columns that this resolver interprets as resource references.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid='public.commercial_row_access(uuid,jsonb,text)'::regprocedure
      AND md5(prosrc)='f8a56b63d93f0dd66a8dc634a4a656c4' AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND pg_get_userbyid(proowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid='private.commercial_actor_scope_allowed(uuid,uuid,uuid,uuid,uuid,text)'::regprocedure
      AND md5(prosrc)='c5a81b5ef51445cc82554bf631bb1cc7' AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND pg_get_userbyid(proowner)=current_user)
    OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid='public.marketing_contacts'::regclass AND attnum>0 AND NOT attisdropped
      AND attname IN ('metadata','payload','context_json','input_json','trigger_data','calendar_id','opportunity_id','appointment_id','entity_type','entity_id')) THEN
    RAISE EXCEPTION 'Contact scope contract changed; review the optimized membership policy' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT c.id FROM public.companies c
  WHERE private.commercial_member((SELECT auth.uid()),c.id);
END
$body$;
DO $owner$ DECLARE owner_name text; BEGIN
 SELECT pg_get_userbyid(proowner) INTO owner_name FROM pg_proc WHERE oid='private.commercial_member(uuid,uuid)'::regprocedure;
 EXECUTE format('ALTER FUNCTION private.commercial_contact_member_companies() OWNER TO %I',owner_name);
END $owner$;
REVOKE ALL ON FUNCTION private.commercial_contact_member_companies() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.commercial_contact_member_companies() TO authenticated;
ALTER POLICY commercial_child_scope ON public.marketing_contacts
USING (CASE WHEN commercial_pipeline_id IS NULL AND commercial_calendar_id IS NULL AND commercial_opportunity_id IS NULL
 THEN company_id IN (SELECT private.commercial_contact_member_companies())
 ELSE public.commercial_row_access(company_id,to_jsonb(marketing_contacts.*)) END);
DO $check$ BEGIN
 PERFORM private.commercial_contact_member_companies();
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid='public.marketing_contacts'::regclass AND polname='commercial_child_scope'
   AND md5(pg_get_expr(polqual,polrelid))='3daec3e2f4d6115407701c850f4e66a2'
   AND md5(pg_get_expr(polwithcheck,polrelid))='a5b5597687fca16e1af90bf4abaa0936') THEN RAISE EXCEPTION 'Contact policy postcondition failed';END IF;
 IF has_function_privilege('anon','private.commercial_contact_member_companies()','EXECUTE')
 OR has_function_privilege('service_role','private.commercial_contact_member_companies()','EXECUTE')
 OR NOT has_function_privilege('authenticated','private.commercial_contact_member_companies()','EXECUTE') THEN RAISE EXCEPTION 'Unexpected contact membership ACL';END IF;
END $check$;
COMMIT;
