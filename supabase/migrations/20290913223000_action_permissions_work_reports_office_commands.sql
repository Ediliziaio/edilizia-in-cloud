-- Scoped office intent. No has_permission, role, Auth/GUC, dispatcher or
-- workflow replacement. Inherited commands do not create an intent frame.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE UNLOGGED TABLE private.authorization_work_report_commands(
 backend integer NOT NULL,transaction_id bigint NOT NULL,actor uuid NOT NULL,company uuid NOT NULL,
 report uuid NOT NULL,order_id uuid NOT NULL,report_version timestamptz,was_approved boolean NOT NULL,phase_ids uuid[] NOT NULL,action text NOT NULL,PRIMARY KEY(backend,transaction_id,actor,report,action));
ALTER TABLE private.authorization_work_report_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_work_report_commands FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_work_report_command_active(_report uuid,_actions text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM private.authorization_work_report_commands c JOIN public.campo_rapportini r ON r.id=c.report AND r.company_id=c.company AND r.order_id=c.order_id
 WHERE c.backend=pg_backend_pid() AND c.transaction_id=txid_current() AND c.actor=private.authorization_request_actor()
 AND c.report=_report AND c.action=ANY(_actions));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_work_report_command_active(uuid,text[]) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_work_report_restoring_approval(_report uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT private.authorization_work_report_command_active(_report,ARRAY['can_view_giornale_lavori.9']) AND EXISTS(
  SELECT 1 FROM private.authorization_work_report_commands c WHERE c.backend=pg_backend_pid() AND c.transaction_id=txid_current()
   AND c.actor=private.authorization_request_actor() AND c.report=_report AND c.action='can_view_giornale_lavori.9' AND c.was_approved);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_work_report_restoring_approval(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- A native office correction is action9, including correction of an own draft.
-- Restoring an already approved report is not a new approval grant. Native
-- self-correction still returns the report to review rather than restoring it.
DO $correction_classification$
DECLARE body text;definition text;anchor text:='IF _operation=''INSERT'' THEN';changed text;
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) INTO body,definition FROM pg_proc p
 WHERE p.oid='private.authorization_work_report_assert(uuid,public.campo_rapportini,public.campo_rapportini,text)'::regprocedure;
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Classificazione rapportini cambiata.';END IF;
 changed:=replace(body,anchor,E'IF private.authorization_work_report_command_active(_after.id,ARRAY[''can_view_giornale_lavori.9'']) THEN\n'
  ||E' needed:=ARRAY[''can_view_giornale_lavori.9''];\n'
  ||E' IF(_after.approvato OR _after.stato=''approvato'') AND(_after.approvato IS DISTINCT FROM _before.approvato OR _after.stato IS DISTINCT FROM _before.stato)\n'
  ||E' AND NOT private.authorization_work_report_restoring_approval(_after.id) THEN needed:=needed||ARRAY[''can_view_giornale_lavori.6''];END IF;\nELSIF _operation=''INSERT'' THEN');
 EXECUTE replace(definition,body,changed);
END $correction_classification$;

CREATE FUNCTION private.authorization_work_report_assert_intent(_report uuid,_action text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();report public.campo_rapportini;context jsonb;
BEGIN
 IF actor IS NULL OR _action<>ALL(ARRAY['can_view_giornale_lavori.8','can_view_giornale_lavori.9']) THEN RETURN;END IF;
 SELECT r.* INTO report FROM public.campo_rapportini r WHERE r.id=_report;
 IF NOT FOUND THEN RETURN;END IF;
 context:=private.authorization_work_reports_context(actor,report.company_id);
 IF NOT public.authorization_work_report_allowed(context,report.company_id,report.order_id,report.user_id,_action) THEN
  RAISE EXCEPTION 'Comando sul rapportino non autorizzato.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_work_report_assert_intent(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_work_report_derivation(_company uuid,_actor uuid,_order uuid,_phase uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT pg_trigger_depth()>1 AND EXISTS(SELECT 1 FROM private.authorization_work_report_commands c
 JOIN public.campo_rapportini r ON r.id=c.report AND r.company_id=c.company AND r.order_id=c.order_id
 WHERE c.backend=pg_backend_pid() AND c.transaction_id=txid_current() AND c.actor=_actor AND c.actor=private.authorization_request_actor() AND c.company=_company
 AND c.order_id=_order AND _phase=ANY(c.phase_ids)
 AND c.action=ANY(ARRAY['can_view_giornale_lavori.6','can_view_giornale_lavori.8','can_view_giornale_lavori.9']));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_work_report_derivation(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
-- Only a row actually derived from this report can use office intent. The
-- existing statement/assignment context and every direct Campo tick stay on.
DO $derived_field_intent$
DECLARE body text;definition text;anchor text:='entry:=context->''companies''->company::text;';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) INTO body,definition FROM pg_proc p
 WHERE p.oid='private.authorization_field_mutation_guard()'::regprocedure;
 IF md5(body)<>'52ad54b9d772ab39d9c7b1509449e10c' OR(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Confine nativo delle spunte Campo cambiato.';END IF;
 EXECUTE replace(definition,body,replace(body,anchor,E'IF private.authorization_work_report_derivation(company,actor,order_id,phase_id) THEN RETURN NEW;END IF;\n '||anchor));
END $derived_field_intent$;

-- Native trigger source reconstructed from 202810182000, 1922/1925/1928/1930
-- and the own-cancellation exception 202904221501. Only its office predicate
-- accepts this private, single-report intent; every later validation stays.
DO $native_flow$
DECLARE body text;definition text;acl aclitem[];anchor text:='or coalesce(public.has_permission_for_company(v_uid, ''can_edit_orders'', new.company_id), false);';changed text;
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid),p.proacl INTO body,definition,acl FROM pg_proc p
 WHERE p.oid='public.campo_rapportino_verifica_flusso()'::regprocedure AND p.prosecdef;
 IF md5(body)<>'935993bb0af1d2af5f4fcbec43ce2ebb' OR(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Sorgente nativa flusso rapportino cambiata.';END IF;
 changed:=replace(body,anchor,replace(anchor,';',E'\n    or private.authorization_work_report_command_active(new.id,ARRAY[''can_view_giornale_lavori.6'',''can_view_giornale_lavori.7'',''can_view_giornale_lavori.8'',''can_view_giornale_lavori.9'']);'));
 EXECUTE replace(definition,body,changed);
 IF(SELECT p.proacl IS DISTINCT FROM acl FROM pg_proc p WHERE p.oid='public.campo_rapportino_verifica_flusso()'::regprocedure) THEN RAISE EXCEPTION 'ACL flusso rapportino cambiati.';END IF;
END $native_flow$;

-- This private native helper is shared by preview, confirmation and actual
-- cancellation. Its tenant/source/self/state/accounting checks remain intact.
DO $native_cancellation$
DECLARE body text;definition text;changed text;anchor text:='public.has_permission_for_company(auth.uid(), ''can_edit_orders'', r.company_id) is not true';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) INTO body,definition FROM pg_proc p
 WHERE p.oid='private.campo_rapportino_verifica_annullo(uuid,timestamptz,boolean)'::regprocedure;
 IF md5(body)<>'4738c9b1cb32564c759f8a7e61957e21' OR(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Verifica nativa annullo rapportino cambiata.';END IF;
 changed:=replace(body,anchor,'(public.has_permission_for_company(auth.uid(), ''can_edit_orders'', r.company_id) OR private.authorization_work_report_command_active(r.id,ARRAY[''can_view_giornale_lavori.8''])) is not true');
 changed:=regexp_replace(changed,'begin',E'begin\n  PERFORM private.authorization_work_report_assert_intent(p_id,''can_view_giornale_lavori.8'');','i');
 EXECUTE replace(definition,body,changed);
END $native_cancellation$;

-- The native correction core received a source guard in 202908101104. Retain
-- that guard and all original row/state/financial checks; only the coarse edit
-- predicate accepts verified action9 for the same report. No global bridge.
DO $native_correction$
DECLARE wrapper text;suffix text;signature regprocedure;body text;definition text;changed text;
 anchor text:='public.has_permission_for_company(auth.uid(), ''can_edit_orders'', r.company_id) is not true';
 source_anchor text:='private.rendiconto_accesso_commerciale(cr.order_id,''edit'')';
BEGIN
 wrapper:=pg_get_functiondef('public.rapportino_correggi(uuid,timestamptz,jsonb,text)'::regprocedure);
 suffix:=(regexp_match(wrapper,'commercial_(?:rls|raw|guard)_rpc_([0-9]+)'))[1];
 IF suffix IS NULL THEN RAISE EXCEPTION 'Entrypoint nativo correzione non riconosciuto.';END IF;
 signature:=to_regprocedure('private.commercial_raw_rpc_'||suffix||'(uuid,timestamptz,jsonb,text)');
 SELECT p.prosrc,pg_get_functiondef(p.oid) INTO body,definition FROM pg_proc p WHERE p.oid=signature AND p.prosecdef;
 IF md5(body)<>'d5f4bb57359a29d5cef56f1869cb6462'
  OR(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1
  OR(length(body)-length(replace(body,source_anchor,'')))/length(source_anchor)<>1 THEN
  RAISE EXCEPTION 'Core nativo correzione rapportino cambiato.';END IF;
 changed:=replace(body,anchor,'(public.has_permission_for_company(auth.uid(), ''can_edit_orders'', r.company_id) OR private.authorization_work_report_command_active(r.id,ARRAY[''can_view_giornale_lavori.9''])) is not true');
 changed:=replace(changed,source_anchor,'('||source_anchor||' OR(private.authorization_work_report_command_active(cr.id,ARRAY[''can_view_giornale_lavori.9'']) AND private.office_visible_order(cr.order_id)))');
 changed:=regexp_replace(changed,'begin',E'begin\n  PERFORM private.authorization_work_report_assert_intent(p_id,''can_view_giornale_lavori.9'');','i');
 EXECUTE replace(definition,body,changed);
END $native_correction$;

CREATE FUNCTION public.authorization_work_report_office(
 _report uuid,_action text,_version timestamptz,_payload jsonb DEFAULT '{}',_reason text DEFAULT NULL,_preview text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_actor uuid:=private.authorization_request_actor();report public.campo_rapportini;context jsonb;rule jsonb;framed boolean:=false;result jsonb;references_json jsonb;reference jsonb;phase uuid;phases uuid[]:='{}';item uuid;item_version timestamptz;
BEGIN
 IF _action<>ALL(ARRAY['approve','reject','annul','annul_preview','correct','correct_item']) OR _action IS NULL OR v_actor IS NULL THEN
  RAISE EXCEPTION 'Comando del rapportino non valido.' USING ERRCODE='22023';END IF;
 SELECT r.* INTO report FROM public.campo_rapportini r WHERE r.id=_report FOR UPDATE;
 IF NOT FOUND OR NOT private.authorization_work_report_office_eligible(report.company_id,v_actor,'company')
  OR report.company_id IS DISTINCT FROM public.get_my_company_id() OR NOT private.office_visible_order(report.order_id) THEN
  RAISE EXCEPTION 'Rapportino non disponibile per questo comando.' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_orders_lock(report.company_id,v_actor);
 IF report.updated_at IS DISTINCT FROM _version THEN RAISE EXCEPTION 'Rapportino cambiato. Rileggi prima di procedere.' USING ERRCODE='PT409';END IF;
 IF _action='correct_item' THEN
  BEGIN item:=(_payload->>'id')::uuid;item_version:=(_payload->>'version')::timestamptz;
  EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN
   RAISE EXCEPTION 'Riferimento alla voce non valido.' USING ERRCODE='22023';END;
  IF item IS NULL OR jsonb_typeof(_payload->'fields') IS DISTINCT FROM 'object' OR NOT EXISTS(
   SELECT 1 FROM public.rapportino_voci_libere v WHERE v.id=item AND v.rapportino_id=_report AND v.company_id=report.company_id AND v.order_id=report.order_id) THEN
   RAISE EXCEPTION 'Voce non disponibile nel rapportino.' USING ERRCODE='42501';END IF;
 END IF;
 context:=private.authorization_work_reports_context(v_actor,report.company_id);
 rule:=context->'companies'->report.company_id::text->'policy'->('can_view_giornale_lavori.'||CASE WHEN _action='approve' THEN '6' WHEN _action='reject' THEN '7' WHEN _action IN('correct','correct_item') THEN '9' ELSE '8' END);
 IF NOT public.authorization_work_report_allowed(context,report.company_id,report.order_id,report.user_id,
  'can_view_giornale_lavori.'||CASE WHEN _action='approve' THEN '6' WHEN _action='reject' THEN '7' WHEN _action IN('correct','correct_item') THEN '9' ELSE '8' END) THEN
  RAISE EXCEPTION 'Comando sul rapportino non autorizzato.' USING ERRCODE='42501';END IF;
 IF rule->>'decision'='allow' THEN
  references_json:=CASE WHEN jsonb_typeof(report.fasi_lavorate)='array' THEN report.fasi_lavorate ELSE '[]'::jsonb END;
  IF _action='correct' AND _payload ? 'fasi_lavorate' THEN
   IF jsonb_typeof(_payload->'fasi_lavorate') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Fasi della correzione non valide.' USING ERRCODE='22023';END IF;
   references_json:=references_json||(_payload->'fasi_lavorate');
  END IF;
  FOR reference IN SELECT value FROM jsonb_array_elements(references_json) LOOP
   BEGIN phase:=nullif(reference->>'phase_id','')::uuid;EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Riferimento alla fase non valido.' USING ERRCODE='22023';END;
   IF phase IS NULL OR NOT EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=phase AND f.company_id=report.company_id AND f.order_id=report.order_id) THEN
    RAISE EXCEPTION 'Una fase del rapporto non appartiene alla commessa.' USING ERRCODE='42501';END IF;
   IF NOT phase=ANY(phases) THEN phases:=array_append(phases,phase);END IF;
  END LOOP;
  SELECT coalesce(array_agg(DISTINCT id),'{}') INTO phases FROM(
   SELECT unnest(phases) id UNION SELECT f.id FROM public.sottofasi_dal_rapportino m
    JOIN public.order_work_subphases child ON child.id=m.subphase_id
    JOIN public.order_work_phases f ON f.id=child.phase_id AND f.company_id=report.company_id AND f.order_id=report.order_id
    WHERE m.rapportino_id=_report)authorized;
  INSERT INTO private.authorization_work_report_commands(backend,transaction_id,actor,company,report,order_id,report_version,was_approved,phase_ids,action)
  VALUES(pg_backend_pid(),txid_current(),v_actor,report.company_id,_report,report.order_id,_version,coalesce(report.approvato,false),phases,
   'can_view_giornale_lavori.'||CASE WHEN _action='approve' THEN '6' WHEN _action='reject' THEN '7' WHEN _action IN('correct','correct_item') THEN '9' ELSE '8' END);
  framed:=true;
 END IF;
 IF _action='approve' THEN
  IF report.annullato_at IS NOT NULL OR coalesce(report.stato,CASE WHEN report.approvato THEN 'approvato' ELSE 'inviato' END) NOT IN('inviato','rifiutato') THEN
   RAISE EXCEPTION 'Rapportino non approvabile nello stato corrente.' USING ERRCODE='23514';END IF;
  UPDATE public.campo_rapportini SET stato='approvato',approvato=true,approvato_da=v_actor,approvato_at=now(),motivo_rifiuto=NULL,pdf_url=NULL WHERE id=_report;
 ELSIF _action='reject' THEN
  IF report.annullato_at IS NOT NULL OR coalesce(report.stato,CASE WHEN report.approvato THEN 'approvato' ELSE 'inviato' END)<>'inviato' THEN
   RAISE EXCEPTION 'Rapportino non rifiutabile nello stato corrente.' USING ERRCODE='23514';END IF;
  UPDATE public.campo_rapportini SET stato='rifiutato',approvato=false,motivo_rifiuto=nullif(btrim(_reason),''),pdf_url=NULL WHERE id=_report;
 ELSIF _action='annul_preview' THEN result:=public.campo_rapportino_anteprima_annullo(_report,_version);
 ELSIF _action='annul' THEN
  IF _preview IS NULL THEN PERFORM public.campo_rapportino_annulla(_report,_version,_reason);
  ELSE PERFORM public.campo_rapportino_conferma_annullo(_report,_version,_reason,_preview);END IF;
 ELSIF _action='correct_item' THEN PERFORM public.rapportino_voce_correggi(item,item_version,_payload->'fields',_reason);
 ELSE PERFORM public.rapportino_correggi(_report,_version,_payload,_reason);
 END IF;
 IF framed THEN DELETE FROM private.authorization_work_report_commands c WHERE c.backend=pg_backend_pid() AND c.transaction_id=txid_current() AND c.actor=v_actor AND c.report=_report;END IF;
 RETURN coalesce(result,jsonb_build_object('id',_report));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_work_report_office(uuid,text,timestamptz,jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_work_report_office(uuid,text,timestamptz,jsonb,text,text) TO authenticated;
COMMIT;
