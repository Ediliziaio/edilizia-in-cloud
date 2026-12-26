-- Close/reopen is a configured workflow transition, not deletion. There is
-- no new retirement flag and financial history remains in its native place.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_order_closed(_company uuid,_row jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE phase record;last_position integer;
BEGIN
 SELECT coalesce(position,0) AS position,coalesce(is_support_phase,false) AS support INTO phase
  FROM public.order_statuses WHERE company_id=_company AND id=nullif(_row->>'current_status_id','')::uuid;
 IF FOUND THEN
  IF phase.support THEN RETURN false;END IF;
  SELECT max(coalesce(position,0)) INTO last_position FROM public.order_statuses
   WHERE company_id=_company AND is_support_phase IS NOT TRUE;
  RETURN phase.position=last_position;
 END IF;
 IF coalesce(_row->>'status','') IN('annullato','cancelled','canceled') THEN RETURN false;END IF;
 RETURN coalesce(_row->>'fulfillment_status','')='completed' OR coalesce(_row->>'status','')='completato';
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_closed(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

DO $classification$
DECLARE original record;patched text;
 old_generic text:='''updated_at'',''version'',''percentuale_avanzamento'',''work_geocoded_at'',';
 changed_anchor text:=' IF changed && ARRAY[''deleted_at'',''deleted_by'']';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
  WHERE p.oid='private.authorization_order_operations(text,jsonb,jsonb)'::regprocedure;
 IF md5(original.prosrc) IS DISTINCT FROM '27faee3d17d9a5f4b88d7232d5b00fcc'
  OR position(old_generic IN original.prosrc)=0 OR position(changed_anchor IN original.prosrc)=0 THEN
  RAISE EXCEPTION 'Classificazione delle operazioni commessa cambiata.';END IF;
 patched:=replace(original.prosrc,old_generic,'''current_status_id'',''status'',''fulfillment_status'','||old_generic);
 patched:=replace(patched,changed_anchor,
  ' IF changed && ARRAY[''current_status_id'',''status'',''fulfillment_status''] THEN'||chr(10)||
  '  needed:=needed||ARRAY[CASE WHEN private.authorization_order_closed(coalesce((_after->>''company_id'')::uuid,(_before->>''company_id'')::uuid),_before)'||chr(10)||
  '   OR private.authorization_order_closed(coalesce((_after->>''company_id'')::uuid,(_before->>''company_id'')::uuid),_after)'||chr(10)||
  '   THEN ''can_view_orders.4'' ELSE ''can_view_orders.3'' END];END IF;'||chr(10)||changed_anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
 ALTER FUNCTION private.authorization_order_operations(text,jsonb,jsonb) STABLE SECURITY DEFINER;

 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
  WHERE p.oid='private.authorization_order_allowed(jsonb,uuid,text)'::regprocedure;
 IF md5(original.prosrc) IS DISTINCT FROM '44b211f8fc5b3aa73884df823a48a7c3' THEN
  RAISE EXCEPTION 'Decisione commessa cambiata.';END IF;
 patched:=replace(original.prosrc,'_action IN(''can_view_orders.5'',''can_view_orders.6'')',
  '_action IN(''can_view_orders.4'',''can_view_orders.5'',''can_view_orders.6'')');
 EXECUTE replace(original.definition,original.prosrc,patched);

 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
  WHERE p.oid='public.authorization_orders_legacy_fence(uuid,uuid,text,jsonb,boolean)'::regprocedure;
 IF md5(original.prosrc) IS DISTINCT FROM '6080cff41ef7936912fec91fdd980aa2' THEN
  RAISE EXCEPTION 'Ingresso commessa cambiato.';END IF;
 patched:=replace(original.prosrc,'WHEN ''status'' THEN ARRAY[''can_view_orders.3'']',
  'WHEN ''status'' THEN private.authorization_order_operations(''UPDATE'',before_row,before_row||coalesce(_patch,''{}''::jsonb))');
 patched:=replace(patched,' IF _general THEN actions:=actions||ARRAY[''can_view_orders.3''];END IF;',
  ' IF _operation=''status'' AND cardinality(actions)=0 THEN actions:=ARRAY[CASE WHEN private.authorization_order_closed(_company,before_row)'||chr(10)||
  '  THEN ''can_view_orders.4'' ELSE ''can_view_orders.3'' END];END IF;'||chr(10)||
  ' IF _general THEN actions:=actions||ARRAY[''can_view_orders.3''];END IF;');
 EXECUTE replace(original.definition,original.prosrc,patched);

 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
  WHERE p.oid='private.authorization_orders_assert_save(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure;
 IF md5(original.prosrc) IS DISTINCT FROM 'bf82d9e8e396f53736fb8060a55c30cd' THEN
  RAISE EXCEPTION 'Controllo salvataggio commessa cambiato.';END IF;
 patched:=replace(original.prosrc,'needed:=ARRAY[''can_view_orders.5''];END IF;',
  'needed:=ARRAY[''can_view_orders.5''];'||chr(10)||
  '  ELSIF NOT EXISTS(SELECT 1 FROM jsonb_object_keys(_patch) k WHERE k<>''current_status_id'') THEN'||chr(10)||
  '   needed:=ARRAY[CASE WHEN private.authorization_order_closed(_company,before_row) THEN ''can_view_orders.4'' ELSE ''can_view_orders.3'' END];END IF;');
 EXECUTE replace(original.definition,original.prosrc,patched);
END $classification$;

CREATE FUNCTION private.authorization_orders_assert_transition(_company uuid,_order uuid,_target uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;before_row jsonb;needed text[];action text;
BEGIN
 IF actor IS NULL OR _company IS NULL OR _order IS NULL THEN
  RAISE EXCEPTION 'Cambio stato non autorizzato.' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_orders_lock(_company,actor);
 SELECT to_jsonb(o) INTO before_row FROM public.orders o WHERE id=_order AND company_id=_company;
 IF before_row IS NULL OR public.can_see_order(_order,(before_row->>'assigned_to')::uuid,(before_row->>'destination_warehouse_id')::uuid) IS NOT TRUE THEN
  RAISE EXCEPTION 'Commessa non trovata o non accessibile.' USING ERRCODE='42501';END IF;
 IF private.commercial_rpc_restricted(_company,ARRAY[_order])
  AND(public.commercial_document_access(_company,'orders',_order,'view') IS NOT TRUE
   OR public.commercial_document_access(_company,'orders',_order,'edit') IS NOT TRUE) THEN
  RAISE EXCEPTION 'Commessa non trovata o non accessibile.' USING ERRCODE='42501';END IF;
 snapshot:=private.authorization_orders_snapshot(_company,actor);
 IF _target IS NULL THEN
  IF NOT private.authorization_order_allowed(snapshot,_company,'can_view_orders.3')
   AND NOT private.authorization_order_allowed(snapshot,_company,'can_view_orders.4') THEN
   RAISE EXCEPTION 'Cambio stato non autorizzato.' USING ERRCODE='42501';END IF;
  RETURN;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_statuses WHERE id=_target AND company_id=_company) THEN
  RAISE EXCEPTION 'Stato non valido per questa azienda.' USING ERRCODE='23503';END IF;
 needed:=private.authorization_order_operations('UPDATE',before_row,before_row||jsonb_build_object('current_status_id',_target));
 IF cardinality(needed)=0 THEN needed:=ARRAY[CASE WHEN private.authorization_order_closed(_company,before_row)
  THEN 'can_view_orders.4' ELSE 'can_view_orders.3' END];END IF;
 FOREACH action IN ARRAY needed LOOP
  IF NOT private.authorization_order_allowed(snapshot,_company,action) THEN
   RAISE EXCEPTION 'Cambio stato non autorizzato.' USING ERRCODE='42501';END IF;
 END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_assert_transition(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $status$
DECLARE spec record;original record;patched text;old_check text;new_check text;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('private.authorization_order_status_native(uuid,uuid,uuid)',ARRAY['6bf5551881748c25155910654b761428','cd50f226389afe6f6ff28469a497e950'],
   'PERFORM private.authorization_orders_assert_save(v_company_id,p_order_id,''{}''::jsonb,NULL,NULL,NULL,NULL);',
   'PERFORM private.authorization_orders_assert_transition(v_company_id,p_order_id,p_new_status_id);'),
  ('public.authorization_order_status_context(uuid,uuid)',ARRAY['d12c879b423228c0c5f684a8d3e4d93c'],
   'PERFORM private.authorization_orders_assert_save(_company,_order,''{}''::jsonb,NULL,NULL,NULL,NULL);',
   'PERFORM private.authorization_orders_assert_transition(_company,_order,NULL);'),
  ('public.authorization_order_status(uuid,uuid,uuid,integer)',ARRAY['e4d3c0d7929647fb9a1553d8c758bbc3'],
   'PERFORM private.authorization_orders_assert_save(_company,_order,''{}''::jsonb,NULL,NULL,NULL,NULL);',
   'PERFORM private.authorization_orders_assert_transition(_company,_order,_status);')
 ) x(signature,hashes,old_check,new_check) LOOP
  SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p WHERE p.oid=spec.signature::regprocedure AND p.prosecdef;
  IF original.prosrc IS NULL OR NOT(md5(original.prosrc)=ANY(spec.hashes))
   OR (length(original.prosrc)-length(replace(original.prosrc,spec.old_check,'')))/length(spec.old_check)<>1 THEN
   RAISE EXCEPTION 'Cambio stato commessa cambiato: %.',spec.signature;END IF;
  patched:=replace(original.prosrc,spec.old_check,spec.new_check);
  EXECUTE replace(original.definition,original.prosrc,patched);
 END LOOP;
END $status$;
UPDATE private.authorization_actions SET label='Chiudere e riaprire commessa' WHERE action_id='can_view_orders.4';
COMMIT;
