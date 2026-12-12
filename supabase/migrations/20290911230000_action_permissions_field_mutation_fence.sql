-- Restrictive fence on physical phase/state updates. No new write grants or
-- binding activation. Original native guards and source RLS remain mandatory.
-- Snapshot/HR assignment facts are built once per outer field statement and
-- reused by nested native rollups; never recomputed for each affected row.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE private.authorization_field_mutation_frames(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),backend_id integer NOT NULL,transaction_id bigint NOT NULL,
 actor_id uuid NOT NULL,depth integer NOT NULL,relation_id oid NOT NULL,
 root_id uuid REFERENCES private.authorization_field_mutation_frames(id),context jsonb,
 UNIQUE(backend_id,transaction_id,actor_id,depth,relation_id),
 CHECK((root_id IS NULL)=(context IS NOT NULL))
);
REVOKE ALL ON private.authorization_field_mutation_frames FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_field_mutation_begin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();parent_frame uuid;entry record;policy jsonb;snapshot jsonb;assignment_map jsonb;
 companies jsonb:='{}'::jsonb;
BEGIN
 IF actor IS NULL THEN RETURN NULL;END IF;
 SELECT coalesce(f.root_id,f.id) INTO parent_frame FROM private.authorization_field_mutation_frames f
 WHERE f.backend_id=pg_backend_pid() AND f.transaction_id=txid_current() AND f.actor_id=actor AND f.depth<pg_trigger_depth()
 ORDER BY f.depth,f.id LIMIT 1;
 IF parent_frame IS NOT NULL THEN
  INSERT INTO private.authorization_field_mutation_frames(backend_id,transaction_id,actor_id,depth,relation_id,root_id)
  VALUES(pg_backend_pid(),txid_current(),actor,pg_trigger_depth(),TG_RELID,parent_frame);
  RETURN NULL;
 END IF;
 FOR entry IN SELECT s.company_id FROM public.staff_permissions s WHERE s.user_id=actor
  AND EXISTS(SELECT 1 FROM unnest(ARRAY['trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7','trasversale.5.8'])a
   WHERE coalesce(s.action_permissions->'actions'->a->>'decision','inherit')<>'inherit') ORDER BY s.company_id LOOP
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||entry.company_id::text,0));
  -- Fresh policy after a possible permission-writer wait. The producer is
  -- volatile; nested statements reuse only this transaction's locked context.
  SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=entry.company_id;
  IF NOT EXISTS(SELECT 1 FROM unnest(ARRAY['trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7','trasversale.5.8'])a
   WHERE coalesce(policy->a->>'decision','inherit')<>'inherit') THEN CONTINUE;END IF;
  -- Office edits are an independent original authority. A read-only office
  -- alternative does not bypass the field mutation fence.
  IF private.authorization_target_is_administrator(entry.company_id,actor)
   OR(private.authorization_field_office_reader(entry.company_id,actor)
    AND public.has_permission_for_company(actor,'can_edit_orders',entry.company_id))
   OR NOT private.authorization_field_entry_eligible(entry.company_id,actor,'assigned') THEN CONTINUE;END IF;
  IF snapshot IS NULL THEN snapshot:=private.authorization_build_snapshot(actor,NULL);END IF;
  SELECT coalesce(jsonb_object_agg(a.order_id::text,a.context),'{}'::jsonb) INTO assignment_map
  FROM private.authorization_field_assignment_rows(entry.company_id,actor,NULL,(now() AT TIME ZONE 'Europe/Rome')::date,true)a
  WHERE coalesce((a.context->>'assigned')::boolean,false);
  companies:=companies||jsonb_build_object(entry.company_id::text,jsonb_build_object('policy',policy,'assignments',assignment_map));
 END LOOP;
 IF companies<>'{}'::jsonb THEN
  INSERT INTO private.authorization_field_mutation_frames(backend_id,transaction_id,actor_id,depth,relation_id,context)
  VALUES(pg_backend_pid(),txid_current(),actor,pg_trigger_depth(),TG_RELID,jsonb_build_object('snapshot',snapshot,'companies',companies));
 END IF;
 RETURN NULL;
END;
$function$;

CREATE FUNCTION private.authorization_field_mutation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();context jsonb;company uuid;order_id uuid;phase_id uuid;entry jsonb;policy jsonb;assignment jsonb;
 state_changed boolean;was_complete boolean;is_complete boolean;
 execution boolean;coordination boolean;read_scope boolean;action text;rule jsonb;required text[]:=ARRAY['trasversale.5.2'];
BEGIN
 IF actor IS NULL THEN RETURN NEW;END IF;
 SELECT root.context INTO context FROM private.authorization_field_mutation_frames f
 JOIN private.authorization_field_mutation_frames root ON root.id=coalesce(f.root_id,f.id)
 WHERE f.backend_id=pg_backend_pid() AND f.transaction_id=txid_current() AND f.actor_id=actor
  AND f.depth=pg_trigger_depth() AND f.relation_id=TG_RELID;
 IF NOT FOUND THEN RETURN NEW;END IF;
 IF context IS NULL THEN RAISE EXCEPTION 'Contesto di modifica non verificato.' USING ERRCODE='42501';END IF;
 IF TG_RELID='public.order_work_phases'::regclass THEN
  company:=OLD.company_id;order_id:=OLD.order_id;phase_id:=OLD.id;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.order_id IS DISTINCT FROM OLD.order_id THEN
   RAISE EXCEPTION 'Identità della lavorazione non modificabile.' USING ERRCODE='42501';END IF;
  was_complete:=coalesce(OLD.status='completata',false);is_complete:=coalesce(NEW.status='completata',false);
  state_changed:=NEW.status IS DISTINCT FROM OLD.status OR NEW.completata_da IS DISTINCT FROM OLD.completata_da OR NEW.completata_il IS DISTINCT FROM OLD.completata_il;
 ELSE
  phase_id:=OLD.phase_id;
  SELECT f.company_id,f.order_id INTO company,order_id FROM public.order_work_phases f WHERE f.id=phase_id;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.phase_id IS DISTINCT FROM OLD.phase_id THEN
   RAISE EXCEPTION 'Identità della lavorazione non modificabile.' USING ERRCODE='42501';END IF;
  was_complete:=coalesce(OLD.fatta,false);is_complete:=coalesce(NEW.fatta,false);
  state_changed:=NEW.fatta IS DISTINCT FROM OLD.fatta OR NEW.fatta_da IS DISTINCT FROM OLD.fatta_da OR NEW.fatta_il IS DISTINCT FROM OLD.fatta_il;
  required:=array_append(required,'trasversale.5.3');
 END IF;
 entry:=context->'companies'->company::text;
 IF entry IS NULL THEN RETURN NEW;END IF;
 policy:=entry->'policy';assignment:=entry->'assignments'->order_id::text;
 read_scope:=coalesce((assignment->>'whole_order')::boolean,false) OR coalesce(assignment->'phase_ids' ? phase_id::text,false);
 execution:=coalesce((assignment->>'execution_whole_order')::boolean,false) OR coalesce(assignment->'phase_ids' ? phase_id::text,false);
 coordination:=coalesce((assignment->>'coordinator')::boolean,false) OR coalesce((assignment->>'team_leader')::boolean,false);
 rule:=policy->'trasversale.5.8';
 IF rule->>'decision'='deny' THEN coordination:=false;
 ELSIF coalesce(rule->>'decision','inherit')<>'inherit' THEN
  coordination:=coordination AND public.authorization_allowed(context->'snapshot','trasversale.5.8',company,false,rule->>'scope'='assigned',false,NULL,ARRAY[actor]);END IF;
 IF state_changed OR TG_ARGV[0]='state' THEN
  required:=array_append(required,'trasversale.5.4');
  IF was_complete AND NOT is_complete THEN required:=array_append(required,'trasversale.5.7');END IF;
  IF coalesce(policy->'trasversale.5.8'->>'decision','inherit')<>'inherit' AND NOT execution AND NOT coordination THEN
   RAISE EXCEPTION 'Non puoi coordinare questa lavorazione.' USING ERRCODE='42501';END IF;
 END IF;
 FOREACH action IN ARRAY required LOOP
  rule:=policy->action;
  IF coalesce(rule->>'decision','inherit')='inherit' THEN CONTINUE;END IF;
  IF NOT public.authorization_allowed(context->'snapshot',action,company,false,rule->>'scope'='assigned',false,NULL,ARRAY[actor])
  OR NOT (CASE WHEN action IN('trasversale.5.2','trasversale.5.3') THEN read_scope ELSE execution OR coordination END) THEN
   RAISE EXCEPTION 'Questa lavorazione non è più autorizzata.' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN NEW;
END;
$function$;

CREATE FUNCTION private.authorization_field_mutation_end()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
 DELETE FROM private.authorization_field_mutation_frames f WHERE f.backend_id=pg_backend_pid() AND f.transaction_id=txid_current()
  AND f.actor_id=auth.uid() AND f.depth=pg_trigger_depth() AND f.relation_id=TG_RELID;
 RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_mutation_begin(),private.authorization_field_mutation_guard(),private.authorization_field_mutation_end()
 FROM PUBLIC,anon,authenticated,service_role;
DO $triggers$
DECLARE relation text;
BEGIN
 FOREACH relation IN ARRAY ARRAY['order_work_phases','order_work_subphases'] LOOP
  EXECUTE format('CREATE TRIGGER aa_authorization_field_mutation_begin BEFORE UPDATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_field_mutation_begin()',relation);
  -- Run after the original BEFORE ROW guards normalize state and actor stamps.
  EXECUTE format('CREATE TRIGGER zzzz_authorization_field_mutation_guard BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.authorization_field_mutation_guard()',relation);
  -- UPDATE OF records state intent even when the submitted value is already
  -- present. A denied no-op must not execute native audit/rollup side effects.
  IF relation='order_work_phases' THEN
   EXECUTE 'CREATE TRIGGER zzzzz_authorization_field_state_intent BEFORE UPDATE OF status,completata_da,completata_il ON public.order_work_phases FOR EACH ROW EXECUTE FUNCTION private.authorization_field_mutation_guard(''state'')';
  ELSE
   EXECUTE 'CREATE TRIGGER zzzzz_authorization_field_state_intent BEFORE UPDATE OF fatta,fatta_da,fatta_il ON public.order_work_subphases FOR EACH ROW EXECUTE FUNCTION private.authorization_field_mutation_guard(''state'')';
  END IF;
  EXECUTE format('CREATE TRIGGER zzzz_authorization_field_mutation_end AFTER UPDATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_field_mutation_end()',relation);
 END LOOP;
END $triggers$;
COMMIT;
