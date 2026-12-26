-- Finite follow-up: valued photo INSERTs and the verified WhatsApp phase tool.
-- No change to native RLS, roles, identity, assignment sources or core writers.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_field_actor_context(_company uuid,_actor uuid,_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE policy jsonb;assignment jsonb;snapshot jsonb;
BEGIN
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s
  WHERE s.company_id=_company AND s.user_id=_actor;
 IF _actor IS NULL OR private.authorization_target_is_administrator(_company,_actor)
  OR NOT EXISTS(SELECT 1 FROM unnest(ARRAY['trasversale.5.2','trasversale.5.4','trasversale.5.6','trasversale.5.8'])a
   WHERE coalesce(policy->a->>'decision','inherit')<>'inherit') THEN RETURN '{"mode":"inherit"}';END IF;
 assignment:=private.authorization_field_assignment(_company,_actor,_order);
 -- One snapshot for an order, never one per phase. Unchanged users build none.
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 RETURN jsonb_build_object('mode','explicit','policy',policy,'assignment',assignment,'snapshot',snapshot,
  'eligible',private.authorization_field_entry_eligible(_company,_actor,'assigned'));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_field_actor_context(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_field_actor_phase_intent(_context jsonb,_company uuid,_actor uuid,_phase uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE assignment jsonb:=_context->'assignment';policy jsonb:=_context->'policy';rule jsonb;action text;
 read_scope boolean;execution boolean;coordination boolean;decisions jsonb:='{}';allowed boolean;
BEGIN
 IF _context->>'mode'='inherit' THEN RETURN '{"read":true,"state":true,"photo":true}';END IF;
 read_scope:=coalesce((assignment->>'whole_order')::boolean,false) OR coalesce(assignment->'phase_ids' ? _phase::text,false);
 execution:=coalesce((assignment->>'execution_whole_order')::boolean,false) OR coalesce(assignment->'phase_ids' ? _phase::text,false);
 coordination:=coalesce((assignment->>'coordinator')::boolean,false) OR coalesce((assignment->>'team_leader')::boolean,false);
 rule:=policy->'trasversale.5.8';
 IF coalesce(rule->>'decision','inherit')<>'inherit' THEN
  coordination:=coordination AND public.authorization_allowed(_context->'snapshot','trasversale.5.8',_company,false,
   coalesce((_context->>'eligible')::boolean,false) AND rule->>'scope'='assigned',false,NULL,ARRAY[_actor]);END IF;
 FOREACH action IN ARRAY ARRAY['trasversale.5.2','trasversale.5.4','trasversale.5.6'] LOOP
  rule:=policy->action;
  allowed:=coalesce((assignment->>'assigned')::boolean,false)
   AND CASE WHEN action='trasversale.5.2' THEN read_scope ELSE execution OR coordination END;
  IF coalesce(rule->>'decision','inherit')<>'inherit' THEN
   allowed:=allowed AND public.authorization_allowed(_context->'snapshot',action,_company,false,
    coalesce((_context->>'eligible')::boolean,false) AND rule->>'scope'='assigned',false,NULL,ARRAY[_actor]);END IF;
  decisions:=decisions||jsonb_build_object(CASE action WHEN 'trasversale.5.2' THEN 'read' WHEN 'trasversale.5.4' THEN 'state' ELSE 'photo' END,allowed);
 END LOOP;
 IF coalesce((decisions->>'read')::boolean,false) IS NOT TRUE THEN
  decisions:=decisions||'{"state":false,"photo":false}'::jsonb;END IF;
 RETURN decisions;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_field_actor_phase_intent(jsonb,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_field_photo_insert_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE rule jsonb;context jsonb;intent jsonb;actor uuid:=auth.uid();
BEGIN
 -- INSERTing a phase without a photo is outside this action. Preserve native
 -- NULL, JSON null and empty-array defaults, including mixed office writers.
 IF NEW.foto_urls IS NULL OR NEW.foto_urls IN('null'::jsonb,'[]'::jsonb) THEN RETURN NEW;END IF;
 SELECT s.action_permissions->'actions'->'trasversale.5.6' INTO rule FROM public.staff_permissions s
  WHERE s.company_id=NEW.company_id AND s.user_id=actor;
 IF actor IS NULL OR coalesce(rule->>'decision','inherit')='inherit'
  OR private.authorization_target_is_administrator(NEW.company_id,actor) THEN RETURN NEW;END IF;
 context:=private.authorization_field_actor_context(NEW.company_id,actor,NEW.order_id);
 -- A new phase cannot have a persisted phase assignment yet: execution of
 -- the whole order or its existing native coordinator is required. Native
 -- INSERT RLS remains a separate prerequisite, never granted by this trigger.
 intent:=private.authorization_field_actor_phase_intent(context,NEW.company_id,actor,NULL);
 IF coalesce((intent->>'photo')::boolean,false) IS NOT TRUE THEN
  RAISE EXCEPTION 'Non puoi inserire foto in questa fase.' USING ERRCODE='42501';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_field_photo_insert_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER zzzzz_authorization_field_photo_insert BEFORE INSERT ON public.order_work_phases
 FOR EACH ROW EXECUTE FUNCTION private.authorization_field_photo_insert_guard();

-- These two facades accept only the verified processor actor, never an actor
-- supplied by a normal client. No impersonation/session settings or global
-- authorization frame is introduced. Native no-UID employees keep their tool.
CREATE FUNCTION public.authorization_field_whatsapp_phases(_company uuid,_actor uuid,_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb;rows jsonb;
BEGIN
 IF _actor IS NULL OR NOT private.authorization_target_in_company(_company,_actor)
  OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT coalesce(p.is_blocked,false)) THEN
  RAISE EXCEPTION 'Identità operativa non verificata.' USING ERRCODE='42501';END IF;
 context:=private.authorization_field_actor_context(_company,_actor,_order);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'status',f.status,'percentuale',f.percentuale,
  'position',f.position,'foto_urls',f.foto_urls,'can_complete',(intent->>'state')::boolean,'can_photo',(intent->>'photo')::boolean)
  ORDER BY f.position,f.id),'[]') INTO rows
 FROM public.order_work_phases f JOIN public.orders o ON o.id=f.order_id AND o.company_id=f.company_id AND o.deleted_at IS NULL
 CROSS JOIN LATERAL(SELECT private.authorization_field_actor_phase_intent(context,_company,_actor,f.id) intent)x
 WHERE f.company_id=_company AND f.order_id=_order AND coalesce((intent->>'read')::boolean,false);
 RETURN jsonb_build_object('actor',_actor,'company',_company,'order',_order,'phases',rows);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_field_whatsapp_phases(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_whatsapp_phases(uuid,uuid,uuid) TO service_role;

CREATE FUNCTION public.authorization_field_whatsapp_complete(_company uuid,_actor uuid,_order uuid,_phase uuid,_photo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb;intent jsonb;phase public.order_work_phases;settings text;assignment jsonb;photos jsonb;
 path text;pieces text[];confirmed public.order_work_phases;
BEGIN
 IF _actor IS NULL OR NOT private.authorization_target_in_company(_company,_actor)
  OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT coalesce(p.is_blocked,false)) THEN
  RAISE EXCEPTION 'Identità operativa non verificata.' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 SELECT f.* INTO phase FROM public.order_work_phases f JOIN public.orders o ON o.id=f.order_id AND o.company_id=f.company_id AND o.deleted_at IS NULL
  WHERE f.id=_phase AND f.company_id=_company AND f.order_id=_order FOR UPDATE OF f;
 IF NOT FOUND THEN RAISE EXCEPTION 'Fase operativa non disponibile.' USING ERRCODE='42501';END IF;
 context:=private.authorization_field_actor_context(_company,_actor,_order);
 intent:=private.authorization_field_actor_phase_intent(context,_company,_actor,_phase);
 IF coalesce((intent->>'state')::boolean,false) IS NOT TRUE OR(_photo IS NOT NULL AND coalesce((intent->>'photo')::boolean,false) IS NOT TRUE) THEN
  RAISE EXCEPTION 'Questa fase non è più autorizzata.' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.phase_id=_phase AND NOT coalesce(s.fatta,false)) THEN
  RAISE EXCEPTION 'Completa le sottofasi dall’app Campo.' USING ERRCODE='22023';END IF;
 -- The old tool keeps its native service write for inherited actors. New
 -- positive rules additionally retain the existing company checkmark rule.
 IF context->>'mode'='explicit' THEN
  assignment:=context->'assignment';settings:=public.fasi_regola_chi_spunta(_company);
  IF settings IS NULL OR settings NOT IN('tutti','chi_la_fa','capi') THEN RAISE EXCEPTION 'Regola del cantiere non disponibile.' USING ERRCODE='22023';END IF;
  IF settings<>'tutti' AND NOT coalesce((assignment->>'coordinator')::boolean,false)
   AND private.authorization_field_has_coordinator(_company,_order,(now() AT TIME ZONE 'Europe/Rome')::date)
   AND NOT(settings='chi_la_fa' AND(coalesce((assignment->>'execution_whole_order')::boolean,false) OR assignment->'phase_ids' ? _phase::text)) THEN
   RAISE EXCEPTION 'La regola aziendale non consente questa spunta.' USING ERRCODE='42501';END IF;
 END IF;
 IF phase.status='completata' THEN RETURN jsonb_build_object('id',_phase,'already_complete',true);END IF;
 photos:=CASE WHEN jsonb_typeof(phase.foto_urls)='array' THEN phase.foto_urls ELSE '[]'::jsonb END;
 IF _photo IS NOT NULL THEN
  path:=split_part(_photo,'/storage/v1/object/public/campo-rapportini/',2);pieces:=string_to_array(path,'/');
  IF cardinality(pieces)<>5 OR pieces[1]<>_company::text OR pieces[2]<>_order::text OR pieces[3]<>'fasi'
   OR pieces[4]<>_phase::text OR pieces[5]!~'^[0-9]+_whatsapp[.]jpg$'
   OR NOT EXISTS(SELECT 1 FROM storage.objects s WHERE s.bucket_id='campo-rapportini' AND s.name=path) THEN
   RAISE EXCEPTION 'Foto operativa non verificata.' USING ERRCODE='42501';END IF;
  IF NOT photos ? _photo THEN photos:=photos||jsonb_build_array(_photo);END IF;
 END IF;
 -- Same native columns as segna_fase. Every core phase trigger/rollup stays
 -- installed; the service callback receives no arbitrary patch or completion actor.
 UPDATE public.order_work_phases f SET status='completata',percentuale=100,completata_da=_actor,completata_il=now(),
  foto_urls=CASE WHEN _photo IS NULL THEN f.foto_urls ELSE photos END WHERE f.id=_phase RETURNING f.* INTO confirmed;
 IF confirmed.status IS DISTINCT FROM 'completata' THEN RAISE EXCEPTION 'Lo stato dipende dalle lavorazioni.' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('id',_phase,'already_complete',false);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_field_whatsapp_complete(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_whatsapp_complete(uuid,uuid,uuid,uuid,text) TO service_role;
COMMIT;
