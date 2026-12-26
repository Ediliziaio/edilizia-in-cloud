-- One operational list, with the old RLS alternatives kept as invoker. An
-- explicit assigned grant projects only operational headers, never CRM rows.
-- No binding activation, backfill, account or legacy source-policy changes.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Reuse the reviewed source query for discovery and bounded batches. NULL in
-- the existing batch API must still mean no orders, never company-wide access.
DO $sources$
DECLARE original record;body text;boundary constant text:='WHERE o.id=ANY(_orders) AND o.company_id=_company';
BEGIN
 SELECT p.* INTO STRICT original FROM pg_proc p WHERE p.oid='private.authorization_field_assignments(uuid,uuid,uuid[],date)'::regprocedure;
 IF md5(original.prosrc)<>'82d0ce53f899602a6077f8edb7b05102' OR NOT original.prosecdef
 OR cardinality(string_to_array(original.prosrc,boundary))<>2 THEN
  RAISE EXCEPTION 'Unreviewed assignment sources; operational site binding stopped.';END IF;
 body:=replace(original.prosrc,boundary,'WHERE (o.id=ANY(_orders) OR(_discover AND _orders IS NULL)) AND o.company_id=_company');
 EXECUTE format('CREATE FUNCTION private.authorization_field_assignment_rows(_company uuid,_actor uuid,_orders uuid[],_day date,_discover boolean)
 RETURNS TABLE(order_id uuid,context jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='''' AS %L',body);
 EXECUTE format('ALTER FUNCTION private.authorization_field_assignment_rows(uuid,uuid,uuid[],date,boolean) OWNER TO %I',pg_get_userbyid(original.proowner));
 REVOKE ALL ON FUNCTION private.authorization_field_assignment_rows(uuid,uuid,uuid[],date,boolean) FROM PUBLIC,anon,authenticated,service_role;
END $sources$;

CREATE FUNCTION public.authorization_field_sites_override(_company uuid,_order uuid,_after uuid,_limit integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();rule jsonb;snapshot jsonb;rows jsonb;has_more boolean;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF _company IS NULL OR _limit IS NULL OR _limit<1 OR _limit>1000 THEN RAISE EXCEPTION 'Pagina dei cantieri non valida.' USING ERRCODE='22023';END IF;
 IF private.authorization_target_is_administrator(_company,actor) THEN RETURN NULL;END IF;
 SELECT s.action_permissions->'actions'->'trasversale.5.1' INTO rule FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company;
 IF rule IS NULL OR rule->>'decision'='inherit' THEN RETURN NULL;END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 IF NOT public.authorization_allowed(snapshot,'trasversale.5.1',_company,false,
  private.authorization_field_entry_eligible(_company,actor,rule->>'scope'),false,NULL,ARRAY[actor]) THEN
  RAISE EXCEPTION 'Non puoi consultare questi cantieri operativi.' USING ERRCODE='42501';END IF;
 WITH candidates AS MATERIALIZED(
  SELECT o.id,o.company_id,o.deleted_at,o.order_code,o.description,o.status,o.indirizzo_lavori,o.percentuale_avanzamento,
   o.work_start_date,o.work_end_date,o.work_start_time,o.work_end_time,o.work_address,o.work_lat,o.work_lng,a.context
  FROM private.authorization_field_assignment_rows(_company,actor,CASE WHEN _order IS NOT NULL THEN ARRAY[_order] END,
    (now() AT TIME ZONE 'Europe/Rome')::date,_order IS NULL) a
  JOIN public.orders o ON o.id=a.order_id AND o.company_id=_company AND o.deleted_at IS NULL
  WHERE coalesce((a.context->>'assigned')::boolean,false) AND(_after IS NULL OR o.id>_after)
  ORDER BY o.id LIMIT _limit+1
 ), page AS(SELECT * FROM candidates ORDER BY id LIMIT _limit)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'order_id',p.id,
  'is_capocantiere',coalesce((p.context->>'coordinator')::boolean,false),
  'sources',jsonb_build_array(jsonb_build_object('kind','operational','id',p.id)),
  'order',jsonb_build_object('id',p.id,'company_id',p.company_id,'deleted_at',p.deleted_at,'order_code',p.order_code,
   'description',p.description,'status',p.status,'indirizzo_lavori',p.indirizzo_lavori,'percentuale_avanzamento',p.percentuale_avanzamento,
   'work_start_date',p.work_start_date,'work_end_date',p.work_end_date,'work_start_time',p.work_start_time,'work_end_time',p.work_end_time,
   'work_address',p.work_address,'work_lat',p.work_lat,'work_lng',p.work_lng)) ORDER BY p.id),'[]'::jsonb),
   (SELECT count(*)>_limit FROM candidates) INTO rows,has_more FROM page p;
 RETURN jsonb_build_object('mode','assigned','actor',actor,'company',_company,'rows',rows,
  'next',CASE WHEN has_more THEN rows->(jsonb_array_length(rows)-1)->>'id' END);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_sites_override(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_sites_override(uuid,uuid,uuid,integer) TO authenticated;

CREATE FUNCTION public.authorization_field_sites(_company uuid,_order uuid DEFAULT NULL,_after uuid DEFAULT NULL,_limit integer DEFAULT 200)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();overridden jsonb;rows jsonb;has_more boolean;ongoing jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF _company IS NULL OR _limit IS NULL OR _limit<1 OR _limit>1000 THEN RAISE EXCEPTION 'Pagina dei cantieri non valida.' USING ERRCODE='22023';END IF;
 overridden:=public.authorization_field_sites_override(_company,_order,_after,_limit);
 IF overridden IS NOT NULL THEN RETURN overridden;END IF;
 -- Exactly the former client sources. Every table below executes as the real
 -- caller, including the original company/source/privacy RLS. No owned fallback.
 ongoing:=public.programmazione_miei_cantieri();
 IF jsonb_typeof(ongoing) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Elenco incarichi non valido.' USING ERRCODE='22023';END IF;
 WITH source_rows AS(
  SELECT a.order_id,'direct'::text AS kind,a.id::text AS source_id,coalesce(a.is_capocantiere,false) AS chief
   FROM public.order_campo_assignments a WHERE a.company_id=_company AND a.user_id=actor
  UNION ALL
  SELECT a.order_id,'employee',a.id::text,false FROM public.order_employees_visibili a JOIN public.employees_visibili e ON e.id=a.employee_id
   WHERE e.company_id=_company AND e.user_id=actor
  UNION ALL
  SELECT c.order_id,'contract',c.id::text,false FROM public.contratti_subappalto c
   JOIN public.subappaltatori_sicurezza ss ON ss.id=c.subappaltatore_id AND ss.company_id=_company
   JOIN public.subappaltatori s ON s.id=ss.campo_subappaltatore_id AND s.company_id=_company
   WHERE c.company_id=_company AND c.stato='attivo' AND s.user_id=actor
  UNION ALL
  SELECT a.order_id,'subcontractor_team',a.id::text,false FROM public.order_external_teams a
   JOIN public.external_teams t ON t.id=a.external_team_id AND t.company_id=_company
   JOIN public.subappaltatori s ON s.id=t.subappaltatore_id AND s.company_id=_company WHERE s.user_id=actor
 ), native_rows AS(
  SELECT o.id,o.company_id,o.deleted_at,o.order_code,o.description,o.status,o.indirizzo_lavori,o.percentuale_avanzamento,
   o.work_start_date,o.work_end_date,o.work_start_time,o.work_end_time,o.work_address,o.work_lat,o.work_lng,
   s.kind,s.source_id,s.chief
  FROM source_rows s JOIN public.orders_visibili o ON o.id=s.order_id WHERE o.company_id=_company AND o.deleted_at IS NULL
  UNION ALL
  -- The native scheduling endpoint is already source-aware/owner-protected;
  -- preserve its projection even when the ordinary orders row is not readable.
  SELECT r.id,r.company_id,NULL::timestamptz,r.order_code,r.description,r.status,r.indirizzo_lavori,r.percentuale_avanzamento,
   r.work_start_date,r.work_end_date,r.work_start_time,r.work_end_time,r.work_address,r.work_lat,r.work_lng,
   'incarico','incarico:'||r.id::text,coalesce(r.is_capocantiere,false)
  FROM jsonb_to_recordset(ongoing) AS r(id uuid,company_id uuid,user_id uuid,order_code text,description text,status text,
   indirizzo_lavori text,percentuale_avanzamento integer,work_start_date date,work_end_date date,work_start_time time,work_end_time time,
   work_address text,work_lat double precision,work_lng double precision,is_capocantiere boolean)
  WHERE r.user_id=actor AND r.company_id=_company
 ), grouped AS(
  SELECT n.id,bool_or(n.chief) AS chief,jsonb_agg(DISTINCT jsonb_build_object('kind',n.kind,'id',n.source_id)) AS sources,
   -- Direct sources had precedence in the client. Keep it when a scheduling
   -- projection and an ordinary readable row both describe the same site.
   (array_agg(to_jsonb(n)-ARRAY['kind','source_id','chief'] ORDER BY CASE n.kind WHEN 'direct' THEN 0 WHEN 'incarico' THEN 1 ELSE 2 END,n.source_id))[1] AS header
  FROM native_rows n WHERE(_order IS NULL OR n.id=_order) AND(_after IS NULL OR n.id>_after)
  GROUP BY n.id ORDER BY n.id LIMIT _limit+1
 ), page AS(SELECT * FROM grouped ORDER BY id LIMIT _limit)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'order_id',p.id,'is_capocantiere',p.chief,'sources',p.sources,'order',p.header) ORDER BY p.id),'[]'::jsonb),
  (SELECT count(*)>_limit FROM grouped) INTO rows,has_more FROM page p;
 RETURN jsonb_build_object('mode','inherit','actor',actor,'company',_company,'rows',rows,
  'next',CASE WHEN has_more THEN rows->(jsonb_array_length(rows)-1)->>'id' END);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_sites(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_sites(uuid,uuid,uuid,integer) TO authenticated;
COMMIT;
