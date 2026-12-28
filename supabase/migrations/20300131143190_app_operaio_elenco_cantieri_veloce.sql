-- L'elenco cantieri dell'app operaio andava in timeout (57014 dopo 8 secondi).
--
-- authorization_field_sites univa order_employees_visibili alle schede di chi chiama.
-- La vista e' security_barrier: la join non ci entra, quindi office_visible_order e
-- commercial_ancestor_access giravano su tutte le 2.485 righe prima di scartarle.
-- Misurato il 28/12/2026: 12,8 e 25 secondi su due operai, ora 0,1-0,5. Un confronto
-- diretto con un elenco di uuid invece entra nella vista e usa l'indice, che mancava.
-- I controlli di riga restano gli stessi: cambia solo quante righe li attraversano.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE INDEX IF NOT EXISTS idx_order_employees_employee ON public.order_employees(employee_id);
CREATE INDEX IF NOT EXISTS idx_order_external_teams_team ON public.order_external_teams(external_team_id);

CREATE OR REPLACE FUNCTION public.authorization_field_sites(_company uuid,_order uuid DEFAULT NULL,_after uuid DEFAULT NULL,_limit integer DEFAULT 200)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();overridden jsonb;rows jsonb;has_more boolean;ongoing jsonb;mie_schede uuid[];mie_squadre uuid[];
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF _company IS NULL OR _limit IS NULL OR _limit<1 OR _limit>1000 THEN RAISE EXCEPTION 'Pagina dei cantieri non valida.' USING ERRCODE='22023';END IF;
 overridden:=public.authorization_field_sites_override(_company,_order,_after,_limit);
 IF overridden IS NOT NULL THEN RETURN overridden;END IF;
 -- Exactly the former client sources. Every table below executes as the real
 -- caller, including the original company/source/privacy RLS. No owned fallback.
 ongoing:=public.programmazione_miei_cantieri();
 IF jsonb_typeof(ongoing) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Elenco incarichi non valido.' USING ERRCODE='22023';END IF;
 -- Prima le mie schede e le mie squadre, poi SOLO le loro righe. Con la join il
 -- database valutava i permessi di tutte le righe di tutte le aziende (12 secondi).
 mie_schede:=ARRAY(SELECT e.id FROM public.employees_visibili e WHERE e.company_id=_company AND e.user_id=actor);
 mie_squadre:=ARRAY(SELECT t.id FROM public.external_teams t
  JOIN public.subappaltatori s ON s.id=t.subappaltatore_id AND s.company_id=_company WHERE t.company_id=_company AND s.user_id=actor);
 WITH source_rows AS(
  SELECT a.order_id,'direct'::text AS kind,a.id::text AS source_id,coalesce(a.is_capocantiere,false) AS chief
   FROM public.order_campo_assignments a WHERE a.company_id=_company AND a.user_id=actor
  UNION ALL
  SELECT a.order_id,'employee',a.id::text,false FROM public.order_employees_visibili a WHERE a.employee_id=ANY(mie_schede)
  UNION ALL
  SELECT c.order_id,'contract',c.id::text,false FROM public.contratti_subappalto c
   JOIN public.subappaltatori_sicurezza ss ON ss.id=c.subappaltatore_id AND ss.company_id=_company
   JOIN public.subappaltatori s ON s.id=ss.campo_subappaltatore_id AND s.company_id=_company
   WHERE c.company_id=_company AND c.stato='attivo' AND s.user_id=actor
  UNION ALL
  SELECT a.order_id,'subcontractor_team',a.id::text,false FROM public.order_external_teams a WHERE a.external_team_id=ANY(mie_squadre)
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

REVOKE ALL ON FUNCTION public.authorization_field_sites(uuid,uuid,uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.authorization_field_sites(uuid,uuid,uuid,integer) TO authenticated;
