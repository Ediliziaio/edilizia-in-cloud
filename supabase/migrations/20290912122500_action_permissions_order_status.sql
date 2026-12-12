-- Status is an independently verified header edit. Keep the native status
-- validation, actor attribution, history and event callbacks unchanged.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $native$
DECLARE entry_oid oid:=to_regprocedure('public.change_order_status(uuid,uuid,uuid)');native record;definition text;patched text;
 old_check text:='PERFORM public.assert_permesso(''can_edit_orders'', ''cambiare stato a una commessa'');';
 new_check text:='PERFORM private.authorization_orders_assert_save(v_company_id,p_order_id,''{}''::jsonb,NULL,NULL,NULL,NULL);';
BEGIN
 SELECT p.oid,p.proname,p.prosrc,p.prosecdef,p.prokind,p.prorettype,pg_get_functiondef(p.oid) AS definition INTO native
 FROM pg_proc p WHERE p.pronamespace='private'::regnamespace AND p.proname='commercial_raw_rpc_'||entry_oid::text;
 IF native.oid IS NULL OR NOT native.prosecdef OR native.prokind<>'f' OR native.prorettype<>'void'::regtype OR md5(native.prosrc) NOT IN ('0edd339bed6133859935e25fd1ef58c9','cfdd7e1b67bfb815108a01a743c0ccba')
  OR (length(native.prosrc)-length(replace(native.prosrc,old_check,'')))/length(old_check)<>1 THEN
  RAISE EXCEPTION 'Sorgente nativa del cambio stato commessa cambiata.';END IF;
 patched:=replace(native.prosrc,old_check,new_check);
 definition:=replace(native.definition,'FUNCTION private.'||native.proname||'(','FUNCTION private.authorization_order_status_native(');
 IF definition=native.definition THEN RAISE EXCEPTION 'Firma nativa del cambio stato commessa cambiata.';END IF;
 EXECUTE replace(definition,native.prosrc,patched);
END $native$;
REVOKE ALL ON FUNCTION private.authorization_order_status_native(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_order_status_context(_company uuid,_order uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE result jsonb;
BEGIN
 PERFORM private.authorization_orders_assert_save(_company,_order,'{}'::jsonb,NULL,NULL,NULL,NULL);
 SELECT jsonb_build_object('company_id',o.company_id,'order_id',o.id,'version',o.version,'status_id',o.current_status_id)
 INTO result FROM public.orders o WHERE o.id=_order AND o.company_id=_company
 AND public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id);
 IF result IS NULL THEN RAISE EXCEPTION 'Commessa non trovata o non accessibile.' USING ERRCODE='42501';END IF;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_order_status_context(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_order_status_context(uuid,uuid) TO authenticated,service_role;

CREATE FUNCTION public.authorization_order_status(_company uuid,_order uuid,_status uuid,_expected_version integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE current_version integer;current_status uuid;result jsonb;
BEGIN
 IF _status IS NULL OR _expected_version IS NULL OR _expected_version<0 THEN
  RAISE EXCEPTION 'Stato e versione della commessa obbligatori.' USING ERRCODE='22023';END IF;
 PERFORM private.authorization_orders_assert_save(_company,_order,'{}'::jsonb,NULL,NULL,NULL,NULL);
 SELECT o.version INTO current_version FROM public.orders o WHERE o.id=_order AND o.company_id=_company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Commessa non trovata o non accessibile.' USING ERRCODE='42501';END IF;
 IF current_version IS DISTINCT FROM _expected_version THEN
  RAISE EXCEPTION 'La commessa è stata modificata. Ricarica prima di cambiare stato.' USING ERRCODE='PT409';END IF;
 PERFORM private.authorization_order_status_native(_order,_status,auth.uid());
 SELECT o.version,o.current_status_id INTO current_version,current_status FROM public.orders o WHERE o.id=_order AND o.company_id=_company;
 IF current_status IS DISTINCT FROM _status THEN
  RAISE EXCEPTION 'Lo stato non è stato confermato. Ricarica la commessa.' USING ERRCODE='PT409';END IF;
 RETURN jsonb_build_object('company_id',_company,'order_id',_order,'version',current_version,'status_id',current_status);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_order_status(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_order_status(uuid,uuid,uuid,integer) TO authenticated,service_role;
COMMIT;
