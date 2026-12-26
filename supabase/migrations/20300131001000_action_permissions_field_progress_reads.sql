-- Paged operational phase reader for the company-wide progress screen.
-- No ready binding, no change to legacy tables/readers or write authority.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE OR REPLACE FUNCTION public.authorization_field_progress_override(
 _company uuid,_order uuid,_after_position integer,_after_id uuid,_limit integer
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();rule jsonb;snapshot jsonb;orders uuid[];result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF _company IS NULL OR _limit IS NULL OR _limit<1 OR _limit>1000 OR((_after_position IS NULL)<>(_after_id IS NULL)) THEN
  RAISE EXCEPTION 'Pagina operativa non valida.' USING ERRCODE='22023';END IF;
 SELECT s.action_permissions->'actions'->'trasversale.5.2' INTO rule FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company;
 IF rule IS NULL OR rule->>'decision'='inherit' OR private.authorization_target_is_administrator(_company,actor) THEN RETURN NULL;END IF;
 IF rule->>'decision'='deny' THEN RAISE EXCEPTION 'Non puoi consultare queste fasi operative.' USING ERRCODE='42501';END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 -- Scope capability is checked once; authoritative assignment facts below
 -- still decide each visible phase. No permission/HR function per phase.
 IF NOT public.authorization_allowed(snapshot,'trasversale.5.2',_company,false,
  private.authorization_field_entry_eligible(_company,actor,rule->>'scope'),false,NULL,ARRAY[actor]) THEN
  RAISE EXCEPTION 'Non puoi consultare queste fasi operative.' USING ERRCODE='42501';END IF;
 SELECT coalesce(array_agg(o.id),'{}'::uuid[]) INTO orders FROM public.orders o
 WHERE o.company_id=_company AND o.deleted_at IS NULL AND(_order IS NULL OR o.id=_order);
 WITH assignments AS MATERIALIZED(SELECT * FROM private.authorization_field_assignments(_company,actor,orders)), page AS MATERIALIZED(SELECT f.id,f.order_id,f.name,f.position,f.status,f.percentuale,f.notes,f.foto_urls,f.completata_il,f.start_date,f.end_date FROM public.order_work_phases f JOIN assignments a ON a.order_id=f.order_id WHERE f.company_id=_company AND(_order IS NULL OR f.order_id=_order) AND(_after_id IS NULL OR(f.position,f.id)>(_after_position,_after_id)) AND coalesce((a.context->>'assigned')::boolean,false) AND(coalesce((a.context->>'whole_order')::boolean,false) OR a.context->'phase_ids' ? f.id::text)
  ORDER BY f.position,f.id LIMIT (_limit+1)), visible AS MATERIALIZED(SELECT * FROM page ORDER BY position,id LIMIT _limit)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'order_id',f.order_id,'name',f.name,'position',f.position,'status',f.status,'percentuale',f.percentuale,'notes',f.notes,'foto_urls',f.foto_urls,'completata_il',f.completata_il,'start_date',f.start_date,'end_date',f.end_date) ORDER BY f.position,f.id) FROM visible f),'[]'::jsonb),
  'next',CASE WHEN EXISTS(SELECT 1 FROM page OFFSET _limit) THEN(SELECT jsonb_build_object('position',f.position,'id',f.id) FROM visible f ORDER BY f.position DESC,f.id DESC LIMIT 1) ELSE NULL END) INTO result;
 RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_progress_override(uuid,uuid,integer,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_progress_override(uuid,uuid,integer,uuid,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.authorization_field_progress(
 _company uuid,_order uuid DEFAULT NULL,_after_position integer DEFAULT NULL,_after_id uuid DEFAULT NULL,_limit integer DEFAULT 1000
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE overridden jsonb;result jsonb;
BEGIN
 overridden:=public.authorization_field_progress_override(_company,_order,_after_position,_after_id,_limit);
 IF overridden IS NOT NULL THEN RETURN overridden;END IF;
 WITH page AS MATERIALIZED(SELECT f.id,f.order_id,f.name,f.position,f.status,f.percentuale,f.notes,f.foto_urls,f.completata_il,f.start_date,f.end_date FROM public.order_work_phases f WHERE f.company_id=_company AND(_order IS NULL OR f.order_id=_order) AND(_after_id IS NULL OR(f.position,f.id)>(_after_position,_after_id))
  ORDER BY f.position,f.id LIMIT (_limit+1)), visible AS MATERIALIZED(SELECT * FROM page ORDER BY position,id LIMIT _limit)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'order_id',f.order_id,'name',f.name,'position',f.position,'status',f.status,'percentuale',f.percentuale,'notes',f.notes,'foto_urls',f.foto_urls,'completata_il',f.completata_il,'start_date',f.start_date,'end_date',f.end_date) ORDER BY f.position,f.id) FROM visible f),'[]'::jsonb),
  'next',CASE WHEN EXISTS(SELECT 1 FROM page OFFSET _limit) THEN(SELECT jsonb_build_object('position',f.position,'id',f.id) FROM visible f ORDER BY f.position DESC,f.id DESC LIMIT 1) ELSE NULL END) INTO result;
 RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_progress(uuid,uuid,integer,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_progress(uuid,uuid,integer,uuid,integer) TO authenticated;
COMMIT;
