-- Restrictive payload fence only. Does not grant report INSERT/UPDATE, approve
-- a report, bypass native RLS, or activate incomplete field bindings.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE OR REPLACE FUNCTION private.authorization_field_report_scope_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();policy jsonb;snapshot jsonb;assignment jsonb;rule jsonb;
 phase_ids uuid[]:='{}';v_phase uuid;child_id uuid;phase_record jsonb;part jsonb;child jsonb;key text;
BEGIN
 IF actor IS NULL THEN RETURN NEW;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s
 WHERE s.user_id=actor AND s.company_id=NEW.company_id;
 -- No snapshot or assignment lookup on unchanged accounts. Office approval
 -- keeps its native report/office contract, rather than impersonating a worker.
 IF NOT EXISTS(SELECT 1 FROM unnest(ARRAY['trasversale.5.2','trasversale.5.3']) a
  WHERE coalesce(policy->a->>'decision','inherit')<>'inherit') THEN RETURN NEW;END IF;
 IF private.authorization_target_is_administrator(NEW.company_id,actor)
 OR NOT private.authorization_field_entry_eligible(NEW.company_id,actor,'assigned') THEN RETURN NEW;END IF;
 IF NEW.user_id IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Non puoi inviare il rapportino di un’altra persona.' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||NEW.company_id::text,0));
 -- The permission writer may have committed while this INSERT waited.
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=NEW.company_id;
 IF private.authorization_target_is_administrator(NEW.company_id,actor) OR NOT EXISTS(SELECT 1 FROM unnest(ARRAY['trasversale.5.2','trasversale.5.3']) a WHERE coalesce(policy->a->>'decision','inherit')<>'inherit') THEN RETURN NEW;END IF;
 snapshot:=private.authorization_build_snapshot(actor,NEW.company_id);
 assignment:=private.authorization_field_assignment(NEW.company_id,actor,NEW.order_id);
 FOREACH key IN ARRAY ARRAY['fasi_lavorate','materiali_usati','campi_extra'] LOOP
  part:=to_jsonb(NEW)->key;
  IF part IS NOT NULL AND part<>'null'::jsonb AND jsonb_typeof(part)<>'array' THEN
   RAISE EXCEPTION 'I riferimenti alle fasi del rapportino non sono leggibili.' USING ERRCODE='22023';END IF;
 END LOOP;
 -- All known operational phase references: worked phases (including photos),
 -- materials and custom phase fields. Never infer scope from a display name.
 FOR part IN
  SELECT e.value->'phase_id' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.fasi_lavorate)='array' THEN NEW.fasi_lavorate ELSE '[]'::jsonb END)e
  UNION ALL SELECT e.value->'fase_id' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.materiali_usati)='array' THEN NEW.materiali_usati ELSE '[]'::jsonb END)e
  UNION ALL SELECT e.value->'phase_id' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.campi_extra)='array' THEN NEW.campi_extra ELSE '[]'::jsonb END)e
 LOOP
  IF part IS NULL OR part IN('null'::jsonb,'""'::jsonb) THEN CONTINUE;END IF;
  IF jsonb_typeof(part)<>'string' THEN RAISE EXCEPTION 'Riferimento alla fase non valido.' USING ERRCODE='22023';END IF;
  BEGIN v_phase:=(part#>>'{}')::uuid;EXCEPTION WHEN invalid_text_representation THEN
   RAISE EXCEPTION 'Riferimento alla fase non valido.' USING ERRCODE='22023';END;
  IF NOT v_phase=ANY(phase_ids) THEN phase_ids:=array_append(phase_ids,v_phase);END IF;
 END LOOP;
 FOREACH v_phase IN ARRAY phase_ids LOOP
  IF NOT EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=v_phase AND f.company_id=NEW.company_id AND f.order_id=NEW.order_id) THEN
   RAISE EXCEPTION 'Una fase del rapportino non appartiene alla commessa.' USING ERRCODE='42501';END IF;
  rule:=policy->'trasversale.5.2';
  IF coalesce(rule->>'decision','inherit')<>'inherit' AND(
   NOT public.authorization_allowed(snapshot,'trasversale.5.2',NEW.company_id,false,
    private.authorization_field_entry_eligible(NEW.company_id,actor,rule->>'scope'),false,NULL,ARRAY[actor])
   OR NOT(coalesce((assignment->>'whole_order')::boolean,false) OR coalesce(assignment->'phase_ids' ? v_phase::text,false))) THEN
   RAISE EXCEPTION 'Il rapportino contiene una fase non più autorizzata. Rileggi il cantiere; la bozza resta sul dispositivo.' USING ERRCODE='42501';END IF;
 END LOOP;
 FOR phase_record IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.fasi_lavorate)='array' THEN NEW.fasi_lavorate ELSE '[]'::jsonb END) LOOP
  IF jsonb_typeof(phase_record)<>'object' OR nullif(phase_record->>'phase_id','') IS NULL THEN
   RAISE EXCEPTION 'Una lavorazione del rapportino non indica la fase.' USING ERRCODE='22023';END IF;
  v_phase:=(phase_record->>'phase_id')::uuid;
  FOREACH key IN ARRAY ARRAY['sottofasi_fatte','sottofasi_lavorate','sottofasi_avanzate'] LOOP
   part:=phase_record->key;
   IF part IS NULL OR part='null'::jsonb THEN CONTINUE;END IF;
   IF jsonb_typeof(part)<>'array' THEN RAISE EXCEPTION 'I riferimenti alle sottofasi non sono leggibili.' USING ERRCODE='22023';END IF;
   FOR child IN SELECT value FROM jsonb_array_elements(part) LOOP
    part:=CASE WHEN key='sottofasi_avanzate' THEN child->'id' ELSE child END;
    IF jsonb_typeof(part) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Riferimento alla sottofase non valido.' USING ERRCODE='22023';END IF;
    BEGIN child_id:=(part#>>'{}')::uuid;EXCEPTION WHEN invalid_text_representation THEN
     RAISE EXCEPTION 'Riferimento alla sottofase non valido.' USING ERRCODE='22023';END;
    IF NOT EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.id=child_id AND s.phase_id=v_phase) THEN
     RAISE EXCEPTION 'Una sottofase del rapportino non appartiene alla fase dichiarata.' USING ERRCODE='42501';END IF;
    rule:=policy->'trasversale.5.3';
    IF coalesce(rule->>'decision','inherit')<>'inherit' AND(
     NOT public.authorization_allowed(snapshot,'trasversale.5.3',NEW.company_id,false,
      private.authorization_field_entry_eligible(NEW.company_id,actor,rule->>'scope'),false,NULL,ARRAY[actor])
     OR NOT(coalesce((assignment->>'whole_order')::boolean,false) OR coalesce(assignment->'phase_ids' ? v_phase::text,false))) THEN
     RAISE EXCEPTION 'Il rapportino contiene una sottofase non più autorizzata. Rileggi il cantiere; la bozza resta sul dispositivo.' USING ERRCODE='42501';END IF;
   END LOOP;
  END LOOP;
 END LOOP;
 RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_report_scope_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER aa_authorization_field_report_scope BEFORE INSERT OR UPDATE OF fasi_lavorate,materiali_usati,campi_extra,company_id,order_id,user_id
 ON public.campo_rapportini FOR EACH ROW EXECUTE FUNCTION private.authorization_field_report_scope_guard();
COMMIT;
