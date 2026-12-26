-- Narrow state commands. Unchanged/partly inherited authority executes the
-- original update as invoker; only fully explicit grants use the owned writer.
-- Bindings remain unready until raw writes, report/offline and storage close.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE OR REPLACE FUNCTION public.authorization_field_state_override(_kind text,_id uuid,_complete boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();company uuid;target_order uuid;target_phase uuid;was_complete boolean;policy jsonb;snapshot jsonb;assignment jsonb;
 required text[];action text;rule jsonb;all_explicit boolean:=true;has_active boolean:=false;execution boolean;coordination boolean;company_rule text;actual_complete boolean;
BEGIN
 IF _kind NOT IN('phase','subphase') OR _kind IS NULL OR _id IS NULL OR _complete IS NULL THEN RAISE EXCEPTION 'Stato operativo non valido.' USING ERRCODE='22023';END IF;
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF _kind='phase' THEN
  SELECT f.company_id,f.order_id,f.id,f.status='completata' INTO company,target_order,target_phase,was_complete
  FROM public.order_work_phases f JOIN public.orders o ON o.id=f.order_id AND o.company_id=f.company_id AND o.deleted_at IS NULL WHERE f.id=_id;
 ELSE
  SELECT f.company_id,f.order_id,f.id,coalesce(s.fatta,false) INTO company,target_order,target_phase,was_complete
  FROM public.order_work_subphases s JOIN public.order_work_phases f ON f.id=s.phase_id
  JOIN public.orders o ON o.id=f.order_id AND o.company_id=f.company_id AND o.deleted_at IS NULL WHERE s.id=_id;
 END IF;
 IF company IS NULL OR private.authorization_target_is_administrator(company,actor) THEN RETURN NULL;END IF;
 IF NOT private.authorization_target_in_company(company,actor) THEN RETURN NULL;END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||company::text,0));
 IF private.authorization_target_is_administrator(company,actor) THEN RETURN NULL;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=company;
 required:=ARRAY['trasversale.5.4'];
 FOREACH action IN ARRAY required||ARRAY['trasversale.5.2']||CASE WHEN _kind='subphase' THEN ARRAY['trasversale.5.3'] ELSE '{}'::text[] END LOOP
  rule:=policy->action;
  IF rule IS NOT NULL AND rule->>'decision' IS DISTINCT FROM 'inherit' THEN
   has_active:=true;
   IF rule->>'decision' IS DISTINCT FROM 'allow' THEN RAISE EXCEPTION 'Non puoi aggiornare questo stato operativo.' USING ERRCODE='42501';END IF;
  ELSIF action=ANY(required) THEN all_explicit:=false;END IF;
 END LOOP;
 IF NOT _complete AND policy->'trasversale.5.7' IS NOT NULL AND policy->'trasversale.5.7'->>'decision' IS DISTINCT FROM 'inherit' THEN has_active:=true;END IF;
 IF NOT has_active AND coalesce(policy->'trasversale.5.8'->>'decision','inherit')='inherit' THEN RETURN NULL;END IF;
 -- Match native child-update/rollup lock order. Never classify a reopen from
 -- the value read before waiting for a competing writer's row lock.
 IF _kind='subphase' THEN
  SELECT s.fatta INTO was_complete FROM public.order_work_subphases s WHERE s.id=_id AND s.phase_id=target_phase FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La fase è cambiata. Rileggi il cantiere.' USING ERRCODE='PT409';END IF;
 END IF;
 PERFORM 1 FROM public.order_work_phases f WHERE f.id=target_phase AND f.company_id=company AND f.order_id=target_order FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'La fase è cambiata. Rileggi il cantiere.' USING ERRCODE='PT409';END IF;
 IF _kind='phase' THEN SELECT f.status='completata' INTO was_complete FROM public.order_work_phases f WHERE f.id=target_phase;END IF;
 IF was_complete AND NOT _complete THEN required:=required||ARRAY['trasversale.5.7'];END IF;
 all_explicit:=true;
 has_active:=false;
 snapshot:=private.authorization_build_snapshot(actor,company);
 assignment:=private.authorization_field_assignment(company,actor,target_order);
 FOREACH action IN ARRAY required||ARRAY['trasversale.5.2']||CASE WHEN _kind='subphase' THEN ARRAY['trasversale.5.3'] ELSE '{}'::text[] END LOOP
  rule:=policy->action;
  IF rule IS NOT NULL AND rule->>'decision' IS DISTINCT FROM 'inherit' THEN has_active:=true;END IF;
  IF rule IS NOT NULL AND rule->>'decision' IS DISTINCT FROM 'inherit' AND rule->>'decision' IS DISTINCT FROM 'allow' THEN
   RAISE EXCEPTION 'Non puoi aggiornare questo stato operativo.' USING ERRCODE='42501';END IF;
  IF action=ANY(required) AND(rule IS NULL OR rule->>'decision'='inherit') THEN all_explicit:=false;END IF;
  IF rule->>'decision'='allow' AND NOT public.authorization_allowed(snapshot,action,company,false,
   private.authorization_field_entry_eligible(company,actor,rule->>'scope'),false,NULL,
   CASE WHEN coalesce((assignment->>'assigned')::boolean,false) THEN ARRAY[actor] ELSE '{}'::uuid[] END) THEN
   RAISE EXCEPTION 'Non puoi aggiornare questo stato operativo.' USING ERRCODE='42501';END IF;
 END LOOP;
 IF NOT has_active AND coalesce(policy->'trasversale.5.8'->>'decision','inherit')='inherit' THEN RETURN NULL;END IF;
 execution:=coalesce((assignment->>'execution_whole_order')::boolean,false) OR coalesce(assignment->'phase_ids' ? target_phase::text,false);
 coordination:=coalesce((assignment->>'coordinator')::boolean,false) OR coalesce((assignment->>'team_leader')::boolean,false);
 rule:=policy->'trasversale.5.8';
 IF rule->>'decision'='deny' THEN coordination:=false;
 ELSIF rule->>'decision' IS NOT NULL AND rule->>'decision'<>'inherit' THEN
  coordination:=coordination AND public.authorization_allowed(snapshot,'trasversale.5.8',company,false,
   private.authorization_field_entry_eligible(company,actor,rule->>'scope'),false,NULL,ARRAY[actor]);END IF;
 IF NOT execution AND NOT coordination THEN RAISE EXCEPTION 'Non puoi aggiornare questo stato operativo.' USING ERRCODE='42501';END IF;
 -- A partly inherited mutation must still pass the real native RLS/guards as
 -- invoker. No client-supplied "legacy allowed" boolean enters an owned write.
 IF NOT all_explicit THEN RETURN NULL;END IF;
 SELECT s.chi_spunta INTO company_rule FROM public.company_fasi_settings s WHERE s.company_id=company;
 IF NOT FOUND THEN company_rule:='tutti';END IF;
 IF company_rule NOT IN('tutti','chi_la_fa','capi') OR company_rule IS NULL THEN RAISE EXCEPTION 'Regola del cantiere non disponibile.' USING ERRCODE='22023';END IF;
 IF company_rule<>'tutti' AND NOT coalesce((assignment->>'coordinator')::boolean,false)
  AND private.authorization_field_has_coordinator(company,target_order,(now() AT TIME ZONE 'Europe/Rome')::date)
  AND NOT(company_rule='chi_la_fa' AND execution) THEN
  RAISE EXCEPTION 'La regola aziendale non consente questa spunta.' USING ERRCODE='42501';END IF;
 IF _kind='phase' THEN
  IF EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.phase_id=target_phase) THEN RAISE EXCEPTION 'Completa le sottofasi per aggiornare la fase.' USING ERRCODE='22023';END IF;
  IF EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=_id AND CASE WHEN _complete THEN f.status='completata' AND f.percentuale=100 ELSE f.status='in_corso' AND f.completata_da IS NULL AND f.completata_il IS NULL END) THEN
   RETURN jsonb_build_object('id',_id,'kind',_kind,'complete',_complete);END IF;
  UPDATE public.order_work_phases f SET status=CASE WHEN _complete THEN 'completata' ELSE 'in_corso' END,
   percentuale=CASE WHEN _complete THEN 100 ELSE f.percentuale END,completata_il=CASE WHEN _complete THEN now() END,
   completata_da=CASE WHEN _complete THEN actor END WHERE f.id=_id AND f.company_id=company RETURNING f.status='completata' INTO actual_complete;
 ELSE
  IF was_complete IS NOT DISTINCT FROM _complete THEN RETURN jsonb_build_object('id',_id,'kind',_kind,'complete',_complete);END IF;
  UPDATE public.order_work_subphases s SET fatta=_complete WHERE s.id=_id AND s.phase_id=target_phase RETURNING s.fatta INTO actual_complete;
 END IF;
 IF actual_complete IS DISTINCT FROM _complete THEN RAISE EXCEPTION 'Lo stato dipende dalle lavorazioni. Rileggi il cantiere.' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('id',_id,'kind',_kind,'complete',actual_complete);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_state_override(text,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_state_override(text,uuid,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_field_state_command(_kind text,_id uuid,_complete boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $function$
DECLARE overridden jsonb;actual_complete boolean;changed integer;unchanged boolean;
BEGIN
 overridden:=public.authorization_field_state_override(_kind,_id,_complete);
 IF overridden IS NOT NULL THEN RETURN overridden;END IF;
 IF _kind='phase' THEN
  SELECT f.status='completata',CASE WHEN _complete THEN f.status='completata' AND f.percentuale=100 ELSE f.status='in_corso' AND f.completata_da IS NULL AND f.completata_il IS NULL END INTO actual_complete,unchanged
  FROM public.order_work_phases f WHERE f.id=_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Non puoi aggiornare questo stato operativo.' USING ERRCODE='42501';END IF;
  IF unchanged THEN RETURN jsonb_build_object('id',_id,'kind',_kind,'complete',actual_complete);END IF;
  UPDATE public.order_work_phases f SET status=CASE WHEN _complete THEN 'completata' ELSE 'in_corso' END,
   percentuale=CASE WHEN _complete THEN 100 ELSE f.percentuale END,completata_il=CASE WHEN _complete THEN now() END,
   completata_da=CASE WHEN _complete THEN auth.uid() END WHERE f.id=_id RETURNING f.status='completata' INTO actual_complete;
 ELSE
  SELECT s.fatta INTO actual_complete FROM public.order_work_subphases s WHERE s.id=_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Non puoi aggiornare questo stato operativo.' USING ERRCODE='42501';END IF;
  IF actual_complete IS NOT DISTINCT FROM _complete THEN RETURN jsonb_build_object('id',_id,'kind',_kind,'complete',actual_complete);END IF;
  UPDATE public.order_work_subphases s SET fatta=_complete WHERE s.id=_id RETURNING s.fatta INTO actual_complete;
 END IF;
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>1 THEN RAISE EXCEPTION 'Non puoi aggiornare questo stato operativo.' USING ERRCODE='42501';END IF;
 IF actual_complete IS DISTINCT FROM _complete THEN RAISE EXCEPTION 'Lo stato dipende dalle lavorazioni. Rileggi il cantiere.' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('id',_id,'kind',_kind,'complete',actual_complete);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_state_command(text,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_state_command(text,uuid,boolean) TO authenticated;
COMMIT;
