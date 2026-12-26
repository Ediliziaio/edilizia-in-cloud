-- Administrative grants remain assigned-only. Existing roles, assignments,
-- native write/Storage policies and all inherited paths remain authoritative.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
UPDATE private.authorization_actions SET scope_options=ARRAY['assigned'],
 grant_check='private.authorization_field_entry_eligible(uuid,uuid,text)'::regprocedure,
 delegable=false,delegation_check=NULL
 WHERE action_id=ANY(ARRAY['trasversale.5.1','trasversale.5.2','trasversale.5.3','trasversale.5.4',
  'trasversale.5.5','trasversale.5.6','trasversale.5.7','trasversale.5.8']);

CREATE FUNCTION private.authorization_field_validate_policy()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE action text;positive boolean:=false;changed boolean:=TG_OP='INSERT';
BEGIN
 FOREACH action IN ARRAY ARRAY['trasversale.5.3','trasversale.5.4','trasversale.5.5','trasversale.5.6','trasversale.5.7','trasversale.5.8'] LOOP
  IF NEW.action_permissions->'actions'->action->>'decision'='allow' THEN
   positive:=true;
   IF TG_OP='UPDATE' AND NEW.action_permissions->'actions'->action IS DISTINCT FROM OLD.action_permissions->'actions'->action THEN changed:=true;END IF;
  END IF;
 END LOOP;
 IF NOT positive THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN changed:=changed
  OR NEW.action_permissions->'actions'->'trasversale.5.2' IS DISTINCT FROM OLD.action_permissions->'actions'->'trasversale.5.2'
  OR(NEW.action_permissions->'actions'->'trasversale.5.7'->>'decision'='allow'
   AND NEW.action_permissions->'actions'->'trasversale.5.4' IS DISTINCT FROM OLD.action_permissions->'actions'->'trasversale.5.4');END IF;
 IF NOT changed THEN RETURN NEW;END IF;
 IF NEW.action_permissions->'actions'->'trasversale.5.2'->>'decision'='deny' THEN
  RAISE EXCEPTION 'Consenti la consultazione delle fasi prima delle operazioni sulle lavorazioni assegnate.' USING ERRCODE='22023';END IF;
 IF NEW.action_permissions->'actions'->'trasversale.5.7'->>'decision'='allow'
  AND NEW.action_permissions->'actions'->'trasversale.5.4'->>'decision'='deny' THEN
  RAISE EXCEPTION 'Per riaprire una fase non puoi negare l’aggiornamento dello stato.' USING ERRCODE='22023';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_field_validate_policy() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_field_validate_policy AFTER INSERT OR UPDATE ON public.staff_permissions
 FOR EACH ROW EXECUTE FUNCTION private.authorization_field_validate_policy();

CREATE FUNCTION private.authorization_field_photo_context(_company uuid,_phases uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();rule jsonb;policy jsonb;snapshot jsonb;entry record;assignment jsonb;
 orders uuid[];decisions jsonb:='{}';execution boolean;coordination boolean;allowed boolean;
BEGIN
 IF _phases IS NULL OR coalesce(array_ndims(_phases),1)<>1 OR cardinality(_phases)>1000 OR array_position(_phases,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'Elenco foto delle fasi non valido.' USING ERRCODE='22023';END IF;
 -- No snapshot or assignment lookup for users without an explicit photo rule.
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s
  WHERE s.user_id=actor AND s.company_id=_company;
 rule:=policy->'trasversale.5.6';
 IF actor IS NULL OR coalesce(rule->>'decision','inherit')='inherit'
  OR private.authorization_target_is_administrator(_company,actor) THEN
  RETURN '{"mode":"inherit","phases":{}}'::jsonb;END IF;
 SELECT coalesce(jsonb_object_agg(id::text,false),'{}') INTO decisions FROM(SELECT DISTINCT unnest(_phases) id)x;
 IF rule->>'decision'<>'allow' OR NOT private.authorization_field_entry_eligible(_company,actor,rule->>'scope') THEN
  RETURN jsonb_build_object('mode','explicit','phases',decisions);END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 IF NOT public.authorization_allowed(snapshot,'trasversale.5.6',_company,false,true,false,NULL,ARRAY[actor])
  OR policy->'trasversale.5.2'->>'decision'='deny' THEN
  RETURN jsonb_build_object('mode','explicit','phases',decisions);END IF;
 SELECT coalesce(array_agg(DISTINCT f.order_id),'{}') INTO orders FROM public.order_work_phases f WHERE f.company_id=_company AND f.id=ANY(_phases);
 FOR entry IN SELECT f.id,a.context FROM private.authorization_field_assignments(_company,actor,orders) a
  JOIN public.order_work_phases f ON f.order_id=a.order_id AND f.company_id=_company WHERE f.id=ANY(_phases) LOOP
  assignment:=entry.context;
  execution:=coalesce((assignment->>'execution_whole_order')::boolean,false) OR coalesce(assignment->'phase_ids' ? entry.id::text,false);
  coordination:=coalesce((assignment->>'coordinator')::boolean,false) OR coalesce((assignment->>'team_leader')::boolean,false);
  rule:=policy->'trasversale.5.8';
  IF coalesce(rule->>'decision','inherit')<>'inherit' THEN
   coordination:=coordination AND public.authorization_allowed(snapshot,'trasversale.5.8',_company,false,
    private.authorization_field_entry_eligible(_company,actor,rule->>'scope'),false,NULL,ARRAY[actor]);END IF;
  allowed:=coalesce((assignment->>'assigned')::boolean,false) AND(execution OR coordination);
  decisions:=decisions||jsonb_build_object(entry.id::text,allowed);
 END LOOP;
 RETURN jsonb_build_object('mode','explicit','phases',decisions);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_field_photo_context(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
-- Own-actor booleans only. The invoker facade below additionally applies the
-- original physical SELECT RLS before explaining a control to the client.
GRANT EXECUTE ON FUNCTION private.authorization_field_photo_context(uuid,uuid[]) TO authenticated;

CREATE FUNCTION public.authorization_field_photo_permissions(_company uuid,_phases uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE context jsonb;rows jsonb;
BEGIN
 IF auth.uid() IS NULL OR _company IS NULL OR public.utente_bloccato() THEN RAISE EXCEPTION 'Verifica foto non autorizzata.' USING ERRCODE='42501';END IF;
 context:=private.authorization_field_photo_context(_company,_phases);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'allowed',f.id IS NOT NULL AND
  (context->>'mode'='inherit' OR coalesce((context->'phases'->>p.id::text)::boolean,false))) ORDER BY p.id),'[]') INTO rows
 FROM(SELECT DISTINCT unnest(_phases) id)p LEFT JOIN public.order_work_phases f ON f.id=p.id AND f.company_id=_company;
 RETURN jsonb_build_object('actor',auth.uid(),'company',_company,'phases',rows);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_field_photo_permissions(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_photo_permissions(uuid,uuid[]) TO authenticated;

CREATE FUNCTION private.authorization_field_photo_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb;
BEGIN
 IF NEW.foto_urls IS NOT DISTINCT FROM OLD.foto_urls THEN RETURN NEW;END IF;
 context:=private.authorization_field_photo_context(OLD.company_id,ARRAY[OLD.id]);
 IF context->>'mode'='explicit' AND coalesce((context->'phases'->>OLD.id::text)::boolean,false) IS NOT TRUE THEN
  RAISE EXCEPTION 'Non puoi modificare le foto di questa fase.' USING ERRCODE='42501';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_field_photo_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER zzzzz_authorization_field_photo_intent BEFORE UPDATE OF foto_urls ON public.order_work_phases
 FOR EACH ROW EXECUTE FUNCTION private.authorization_field_photo_guard();

CREATE FUNCTION public.authorization_field_photo_storage_allowed(_bucket text,_path text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE pieces text[];company uuid;phase uuid;photo_order uuid;context jsonb;rule jsonb;
BEGIN
 IF _bucket<>'campo-rapportini' OR split_part(_path,'/',3)<>'fasi' THEN RETURN true;END IF;
 pieces:=string_to_array(_path,'/');company:=private.commercial_storage_uuid(pieces[1]);
 SELECT s.action_permissions->'actions'->'trasversale.5.6' INTO rule FROM public.staff_permissions s WHERE s.user_id=auth.uid() AND s.company_id=company;
 IF coalesce(rule->>'decision','inherit')='inherit' OR private.authorization_target_is_administrator(company,auth.uid()) THEN RETURN true;END IF;
 IF cardinality(pieces)<>5 OR pieces[5]!~'^[0-9]+_[a-z0-9]+[.]jpg$' THEN RETURN false;END IF;
 phase:=private.commercial_storage_uuid(pieces[4]);photo_order:=private.commercial_storage_uuid(pieces[2]);
 IF phase IS NULL OR photo_order IS NULL OR NOT EXISTS(SELECT 1 FROM public.order_work_phases f
  WHERE f.id=phase AND f.company_id=company AND f.order_id=photo_order) THEN RETURN false;END IF;
 context:=private.authorization_field_photo_context(company,ARRAY[phase]);
 RETURN context->>'mode'='inherit' OR coalesce((context->'phases'->>phase::text)::boolean,false);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_field_photo_storage_allowed(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_photo_storage_allowed(text,text) TO authenticated,service_role;
CREATE POLICY authorization_field_photo_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.authorization_field_photo_storage_allowed(bucket_id,name));
CREATE POLICY authorization_field_photo_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.authorization_field_photo_storage_allowed(bucket_id,name)) WITH CHECK(public.authorization_field_photo_storage_allowed(bucket_id,name));
CREATE POLICY authorization_field_photo_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.authorization_field_photo_storage_allowed(bucket_id,name));
-- Readiness remains unchanged until actual grants, uploads, state/quantity
-- callbacks and whole-order coordination pass the full-history/browser chain.
COMMIT;
