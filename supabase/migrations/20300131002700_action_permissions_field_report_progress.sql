-- Restrictive declaration fence. An hours-only report or a state checkbox is
-- not a quantitative declaration. Native report RLS/protocol/approval remain
-- mandatory; this trigger never grants INSERT, UPDATE or approval authority.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_field_report_progress_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();policy jsonb;rule jsonb;snapshot jsonb;assignment jsonb;part jsonb;child jsonb;
 target_phase uuid;child_id uuid;phases uuid[]:='{}';declares boolean;declared_value numeric;coordination boolean;whole boolean;
BEGIN
 IF actor IS NULL THEN RETURN NEW;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=NEW.company_id;
 IF coalesce(policy->'trasversale.5.5'->>'decision','inherit')='inherit' THEN RETURN NEW;END IF;
 IF private.authorization_target_is_administrator(NEW.company_id,actor)
  OR NOT private.authorization_field_entry_eligible(NEW.company_id,actor,'assigned')
  OR(private.authorization_field_office_reader(NEW.company_id,actor) AND public.has_permission_for_company(actor,'can_edit_orders',NEW.company_id)) THEN RETURN NEW;END IF;
 -- Preserve the saved declaration when only hours/text are corrected. Approval
 -- has its own native office authority, not a new identity borrowed from author.
 IF TG_OP='UPDATE' AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id AND NEW.order_id IS NOT DISTINCT FROM OLD.order_id
  AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id AND NEW.fasi_lavorate IS NOT DISTINCT FROM OLD.fasi_lavorate
  AND coalesce(NEW.percentuale_avanzamento,0)=coalesce(OLD.percentuale_avanzamento,0) THEN RETURN NEW;END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||NEW.company_id::text,0));
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=NEW.company_id;
 rule:=policy->'trasversale.5.5';
 IF coalesce(rule->>'decision','inherit')='inherit' THEN RETURN NEW;END IF;
 IF NEW.user_id IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Non puoi dichiarare l’avanzamento per un’altra persona.' USING ERRCODE='42501';END IF;
 IF NEW.fasi_lavorate IS NOT NULL AND NEW.fasi_lavorate<>'null'::jsonb AND jsonb_typeof(NEW.fasi_lavorate)<>'array' THEN
  RAISE EXCEPTION 'Le lavorazioni del rapportino non sono leggibili.' USING ERRCODE='22023';END IF;
 FOR part IN SELECT value FROM jsonb_array_elements(coalesce(nullif(NEW.fasi_lavorate,'null'::jsonb),'[]'::jsonb)) LOOP
  IF jsonb_typeof(part)<>'object' THEN RAISE EXCEPTION 'Lavorazione non valida.' USING ERRCODE='22023';END IF;
  BEGIN target_phase:=nullif(part->>'phase_id','')::uuid;EXCEPTION WHEN invalid_text_representation THEN
   RAISE EXCEPTION 'Fase non valida.' USING ERRCODE='22023';END;
  IF target_phase IS NULL OR NOT EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=target_phase AND f.order_id=NEW.order_id AND f.company_id=NEW.company_id) THEN
   RAISE EXCEPTION 'La fase dichiarata non appartiene alla commessa.' USING ERRCODE='42501';END IF;
  declares:=false;
  -- Native approval ignores the parent's aggregate when it has children.
  -- Their state ticks remain action4; only measured children require action5.
  IF NOT EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.phase_id=target_phase) THEN
   BEGIN declared_value:=coalesce(nullif(part->>'percentuale','')::numeric,0);EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'Percentuale non valida.' USING ERRCODE='22023';END;
   IF declared_value::text IN('NaN','Infinity','-Infinity') OR declared_value<0 OR declared_value>100 THEN RAISE EXCEPTION 'Percentuale non valida.' USING ERRCODE='22023';END IF;
   declares:=declared_value<>0;
  END IF;
  IF part->'sottofasi_avanzate' IS NOT NULL AND part->'sottofasi_avanzate'<>'null'::jsonb THEN
   IF jsonb_typeof(part->'sottofasi_avanzate')<>'array' THEN RAISE EXCEPTION 'Avanzamento delle sottofasi non leggibile.' USING ERRCODE='22023';END IF;
   FOR child IN SELECT value FROM jsonb_array_elements(part->'sottofasi_avanzate') LOOP
    BEGIN child_id:=nullif(child->>'id','')::uuid;EXCEPTION WHEN invalid_text_representation THEN
     RAISE EXCEPTION 'Sottofase non valida.' USING ERRCODE='22023';END;
    IF child_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.id=child_id AND s.phase_id=target_phase) THEN
     RAISE EXCEPTION 'La sottofase non appartiene alla fase dichiarata.' USING ERRCODE='42501';END IF;
    FOR declared_value IN SELECT coalesce(nullif(child->>'quantita','')::numeric,0) UNION ALL SELECT coalesce(nullif(child->>'percentuale','')::numeric,0) LOOP
     IF declared_value::text IN('NaN','Infinity','-Infinity') OR declared_value<0 THEN RAISE EXCEPTION 'Avanzamento non valido.' USING ERRCODE='22023';END IF;
     declares:=declares OR declared_value<>0;
    END LOOP;
   END LOOP;
  END IF;
  IF declares AND NOT target_phase=ANY(phases) THEN phases:=array_append(phases,target_phase);END IF;
 END LOOP;
 whole:=coalesce(jsonb_array_length(nullif(NEW.fasi_lavorate,'null'::jsonb)),0)=0 AND coalesce(NEW.percentuale_avanzamento,0)<>0;
 IF cardinality(phases)=0 AND NOT whole THEN RETURN NEW;END IF;
 snapshot:=private.authorization_build_snapshot(actor,NEW.company_id);
 assignment:=private.authorization_field_assignment(NEW.company_id,actor,NEW.order_id);
 IF NOT public.authorization_allowed(snapshot,'trasversale.5.5',NEW.company_id,false,
  private.authorization_field_entry_eligible(NEW.company_id,actor,rule->>'scope'),false,NULL,ARRAY[actor]) THEN
  RAISE EXCEPTION 'Non puoi dichiarare nuovi avanzamenti. Le ore possono essere inviate senza quantità o percentuali.' USING ERRCODE='42501';END IF;
 coordination:=coalesce((assignment->>'coordinator')::boolean,false) OR coalesce((assignment->>'team_leader')::boolean,false);
 rule:=policy->'trasversale.5.8';
 IF coalesce(rule->>'decision','inherit')<>'inherit' THEN coordination:=coordination AND public.authorization_allowed(snapshot,'trasversale.5.8',NEW.company_id,false,
  private.authorization_field_entry_eligible(NEW.company_id,actor,rule->>'scope'),false,NULL,ARRAY[actor]);END IF;
 IF whole AND NOT(coalesce((assignment->>'execution_whole_order')::boolean,false) OR coordination) THEN
  RAISE EXCEPTION 'L’avanzamento generale richiede un incarico su tutta la commessa.' USING ERRCODE='42501';END IF;
 FOREACH target_phase IN ARRAY phases LOOP
  IF NOT(coalesce((assignment->>'execution_whole_order')::boolean,false) OR coalesce(assignment->'phase_ids' ? target_phase::text,false) OR coordination) THEN
   RAISE EXCEPTION 'Non puoi dichiarare l’avanzamento di questa fase.' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_report_progress_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER ab_authorization_field_report_progress BEFORE INSERT OR UPDATE OF fasi_lavorate,percentuale_avanzamento,company_id,order_id,user_id
 ON public.campo_rapportini FOR EACH ROW EXECUTE FUNCTION private.authorization_field_report_progress_guard();
COMMIT;
