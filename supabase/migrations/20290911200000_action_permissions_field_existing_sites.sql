-- Close the old source-aware scheduling reader and physical order reads for
-- explicit operational site rules. Keep independent office/native RLS paths.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_field_site_table_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();entry record;rule jsonb;snapshot jsonb;ids jsonb;result jsonb:='{}'::jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=actor
  AND s.action_permissions->'actions' ? 'trasversale.5.1') THEN RETURN result;END IF;
 FOR entry IN SELECT s.company_id,s.action_permissions FROM public.staff_permissions s WHERE s.user_id=actor
  AND s.action_permissions->'actions' ? 'trasversale.5.1' LOOP
  rule:=entry.action_permissions->'actions'->'trasversale.5.1';
  IF rule IS NULL OR rule->>'decision'='inherit' OR private.authorization_field_office_reader(entry.company_id,actor)
  OR NOT private.authorization_field_entry_eligible(entry.company_id,actor,'assigned') THEN CONTINUE;END IF;
  IF snapshot IS NULL THEN snapshot:=private.authorization_build_snapshot(actor,NULL);END IF;
  ids:='{}'::jsonb;
  IF public.authorization_allowed(snapshot,'trasversale.5.1',entry.company_id,false,
   private.authorization_field_entry_eligible(entry.company_id,actor,rule->>'scope'),false,NULL,ARRAY[actor]) THEN
   SELECT coalesce(jsonb_object_agg(a.order_id::text,true),'{}'::jsonb) INTO ids
   FROM private.authorization_field_assignment_rows(entry.company_id,actor,NULL,(now() AT TIME ZONE 'Europe/Rome')::date,true)a
   WHERE coalesce((a.context->>'assigned')::boolean,false);
  END IF;
  result:=result||jsonb_build_object(entry.company_id::text,ids);
 END LOOP;
 RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_site_table_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_site_table_context() TO authenticated;
CREATE FUNCTION public.authorization_field_site_table_overlay(_context jsonb,_company uuid,_order uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $function$ SELECT _context->_company::text IS NULL OR coalesce(_context->_company::text ? _order::text,false) $function$;
REVOKE ALL ON FUNCTION public.authorization_field_site_table_overlay(jsonb,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_site_table_overlay(jsonb,uuid,uuid) TO authenticated;
CREATE POLICY authorization_field_site_read ON public.orders AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_field_site_table_overlay((SELECT public.authorization_field_site_table_context()),company_id,id));

-- A positive operational projection is never a grant on raw financial columns.
-- This adapter is only for the existing header-only scheduling entry point.
CREATE FUNCTION private.authorization_field_existing_sites_override(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE page jsonb;cursor uuid;result jsonb:='[]'::jsonb;batch jsonb;
BEGIN
 LOOP
  page:=public.authorization_field_sites_override(_company,NULL,cursor,1000);
  IF page IS NULL THEN RETURN NULL;END IF;
  SELECT coalesce(jsonb_agg(r->'order'||jsonb_build_object('user_id',auth.uid(),'codice',r->'order'->'order_code',
   'descrizione',r->'order'->'description','indirizzo',coalesce(r->'order'->>'work_address',r->'order'->>'indirizzo_lavori'),
   'is_capocantiere',r->'is_capocantiere','ruoli',NULL) ORDER BY r->>'id'),'[]'::jsonb) INTO batch FROM jsonb_array_elements(page->'rows')r;
  result:=result||batch;
  IF page->>'next' IS NULL THEN RETURN result;END IF;
  IF cursor IS NOT NULL AND(page->>'next')::uuid<=cursor THEN RAISE EXCEPTION 'Continuazione cantieri non valida.' USING ERRCODE='22023';END IF;
  cursor:=(page->>'next')::uuid;
 END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_existing_sites_override(uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $reader$
DECLARE reader record;definition text;body text;boundary constant text:=chr(10)||'begin'||chr(10);
BEGIN
 SELECT p.* INTO STRICT reader FROM pg_proc p WHERE p.oid='public.programmazione_miei_cantieri(date)'::regprocedure;
 IF md5(reader.prosrc)<>'a1e14f03cb06d1bc0fbedf077a861fe0' OR NOT reader.prosecdef OR reader.prorettype<>'jsonb'::regtype
 OR reader.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql') OR cardinality(string_to_array(reader.prosrc,boundary))<>2 THEN
  RAISE EXCEPTION 'Unreviewed native scheduling site reader; finite adapter stopped.';END IF;
 body:=replace(reader.prosrc,boundary,chr(10)||'v_authorized_site_list jsonb;'||boundary||
  ' IF coalesce(current_setting(''role'',true),'''')=''authenticated'' AND auth.uid() IS NOT NULL THEN'||chr(10)||
  '  v_authorized_site_list:=private.authorization_field_existing_sites_override(v_company);'||chr(10)||
  '  IF v_authorized_site_list IS NOT NULL THEN RETURN v_authorized_site_list;END IF;'||chr(10)||' END IF;'||chr(10));
 definition:=pg_get_functiondef(reader.oid);EXECUTE replace(definition,reader.prosrc,body);
 IF(SELECT p.prosecdef IS DISTINCT FROM reader.prosecdef OR p.proacl IS DISTINCT FROM reader.proacl OR p.proowner<>reader.proowner
  FROM pg_proc p WHERE p.oid=reader.oid) THEN RAISE EXCEPTION 'Native scheduling reader attributes changed.';END IF;
END $reader$;
COMMIT;
