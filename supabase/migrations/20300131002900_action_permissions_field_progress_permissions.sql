-- UI explanation of the actor's explicit progress rule for caller-supplied
-- phase IDs. No person/HR/source data and no write authority. Every eventual
-- report/quantity/state command must independently verify its own contract.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_field_progress_permissions(_company uuid,_order uuid,_phases uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();policy jsonb;revision bigint;rule jsonb;snapshot jsonb;assignment jsonb;
 mode text:='inherit';allowed boolean:=false;coordination boolean:=false;whole boolean:=false;
 phase_id uuid;entry record;decisions jsonb:='{}'::jsonb;rows jsonb;read_allowed boolean;
BEGIN
 IF coalesce(current_setting('role',true),'')<>'authenticated' OR actor IS NULL OR public.utente_bloccato()
  OR _company IS NULL OR _order IS NULL OR NOT private.authorization_target_in_company(_company,actor) THEN
  RAISE EXCEPTION 'Verifica avanzamento non autorizzata.' USING ERRCODE='42501';END IF;
 IF _phases IS NULL OR coalesce(array_ndims(_phases),1)<>1 OR cardinality(_phases)>1000 OR array_position(_phases,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'Elenco fasi non valido o troppo ampio.' USING ERRCODE='22023';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=_order AND o.company_id=_company AND o.deleted_at IS NULL) THEN
  RAISE EXCEPTION 'Verifica avanzamento non autorizzata.' USING ERRCODE='42501';END IF;
 SELECT s.action_permissions->'actions',s.action_permissions_revision INTO policy,revision
  FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company;
 rule:=policy->'trasversale.5.5';
 IF coalesce(rule->>'decision','inherit')<>'inherit'
  AND NOT private.authorization_target_is_administrator(_company,actor)
  AND private.authorization_field_entry_eligible(_company,actor,'assigned')
  AND NOT(private.authorization_field_office_reader(_company,actor) AND public.has_permission_for_company(actor,'can_edit_orders',_company)) THEN
  mode:='explicit';snapshot:=private.authorization_build_snapshot(actor,_company);
  allowed:=public.authorization_allowed(snapshot,'trasversale.5.5',_company,false,
   private.authorization_field_entry_eligible(_company,actor,rule->>'scope'),false,NULL,ARRAY[actor]);
  IF allowed THEN
   assignment:=private.authorization_field_assignment(_company,actor,_order);
   coordination:=coalesce((assignment->>'coordinator')::boolean,false) OR coalesce((assignment->>'team_leader')::boolean,false);
   rule:=policy->'trasversale.5.8';
   IF coalesce(rule->>'decision','inherit')<>'inherit' THEN coordination:=coordination AND public.authorization_allowed(snapshot,'trasversale.5.8',_company,false,
    private.authorization_field_entry_eligible(_company,actor,rule->>'scope'),false,NULL,ARRAY[actor]);END IF;
   whole:=coalesce((assignment->>'execution_whole_order')::boolean,false) OR coordination;
  END IF;
 END IF;
 FOREACH phase_id IN ARRAY _phases LOOP decisions:=decisions||jsonb_build_object(phase_id::text,CASE WHEN mode='explicit' THEN 'false'::jsonb ELSE 'null'::jsonb END);END LOOP;
 IF mode='explicit' AND allowed THEN
  FOR entry IN SELECT f.id FROM public.order_work_phases f WHERE f.company_id=_company AND f.order_id=_order AND f.id=ANY(_phases) LOOP
   read_allowed:=true;
   rule:=policy->'trasversale.5.2';
   IF coalesce(rule->>'decision','inherit')<>'inherit' THEN read_allowed:=public.authorization_allowed(snapshot,'trasversale.5.2',_company,false,
    private.authorization_field_entry_eligible(_company,actor,rule->>'scope'),false,NULL,ARRAY[actor]);END IF;
   rule:=policy->'trasversale.5.3';
   IF read_allowed AND coalesce(rule->>'decision','inherit')<>'inherit' AND EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.phase_id=entry.id) THEN
    read_allowed:=public.authorization_allowed(snapshot,'trasversale.5.3',_company,false,
     private.authorization_field_entry_eligible(_company,actor,rule->>'scope'),false,NULL,ARRAY[actor]);END IF;
   decisions:=decisions||jsonb_build_object(entry.id::text,read_allowed AND(whole OR coalesce(assignment->'phase_ids' ? entry.id::text,false)));
  END LOOP;
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'progress',decisions->p.id::text) ORDER BY p.id),'[]'::jsonb) INTO rows
  FROM(SELECT DISTINCT unnest(_phases) AS id)p;
 RETURN jsonb_build_object('actor',actor,'company',_company,'order',_order,'revision',coalesce(revision,0),
  'mode',mode,'order_progress',CASE WHEN mode='explicit' THEN to_jsonb(allowed AND whole) ELSE 'null'::jsonb END,'phases',rows);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_progress_permissions(uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_progress_permissions(uuid,uuid,uuid[]) TO authenticated;
COMMIT;
