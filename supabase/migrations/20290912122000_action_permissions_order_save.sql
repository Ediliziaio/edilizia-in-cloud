-- Independent header commands retain the complete native save transaction:
-- amounts, installments, stock movements, commissions and optimistic locking.
-- No caller receives the coarse can_edit_orders permission as a side effect.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_orders_assert_save(
 _company uuid,_order uuid,_patch jsonb,_rates jsonb,_bonus jsonb,_items jsonb,_salesperson jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;before_row jsonb;needed text[];action text;
BEGIN
 IF actor IS NULL OR _company IS NULL OR _order IS NULL THEN
  RAISE EXCEPTION 'Salvataggio commessa non autorizzato.' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_orders_lock(_company,actor);
 SELECT to_jsonb(o) INTO before_row FROM public.orders o WHERE o.id=_order AND o.company_id=_company;
 IF before_row IS NULL THEN RAISE EXCEPTION 'Commessa non trovata o non accessibile.' USING ERRCODE='42501';END IF;
 -- Preserve the original dispatcher's resource-aware source boundary. A
 -- header grant cannot turn an invoker-only commercial source into an owned
 -- unrestricted write. The global resolver and its ACL remain unchanged.
 IF private.commercial_rpc_restricted(_company,ARRAY[_order])
  AND(public.commercial_document_access(_company,'orders',_order,'view') IS NOT TRUE
   OR public.commercial_document_access(_company,'orders',_order,'edit') IS NOT TRUE) THEN
  RAISE EXCEPTION 'Commessa non trovata o non accessibile.' USING ERRCODE='42501';END IF;
 snapshot:=private.authorization_orders_snapshot(_company,actor);
 needed:=private.authorization_order_operations('UPDATE',before_row,before_row||coalesce(_patch,'{}'::jsonb));
 -- A retry of an already saved specific operation retains that operation's
 -- authority. It must not suddenly require general editing just because the
 -- before/after values are now equal.
 IF cardinality(needed)=0 AND _patch<>'{}'::jsonb AND jsonb_typeof(_patch)='object' THEN
  IF NOT EXISTS(SELECT 1 FROM jsonb_object_keys(_patch) k WHERE k<>'assigned_to') THEN
   needed:=ARRAY['can_view_orders.6'];
  ELSIF NOT EXISTS(SELECT 1 FROM jsonb_object_keys(_patch) k WHERE k<>'customer_id') THEN
   needed:=ARRAY['can_view_orders.5'];END IF;
 END IF;
 IF cardinality(needed)=0 OR _rates IS NOT NULL OR _bonus IS NOT NULL OR _items IS NOT NULL OR _salesperson IS NOT NULL THEN
  needed:=needed||ARRAY['can_view_orders.3'];END IF;
 FOREACH action IN ARRAY needed LOOP
  IF NOT private.authorization_order_allowed(snapshot,_company,action) THEN
   RAISE EXCEPTION 'Operazione commessa non autorizzata.' USING ERRCODE='42501';END IF;
 END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_assert_save(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

DO $native$
DECLARE entry_oid oid:=to_regprocedure('public.commessa_salva(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)');
 native record;definition text;patched text;
 old_check text:='perform public.assert_permesso(''can_edit_orders'', ''salvare una commessa'');';
 new_check text:='perform private.authorization_orders_assert_save(v_company,p_commessa,p_campi,p_rate,p_bonus,p_voci,p_venditore);';
BEGIN
 SELECT p.oid,p.proname,p.prosrc,p.prosecdef,p.prokind,p.prorettype,pg_get_functiondef(p.oid) AS definition INTO native
 FROM pg_proc p WHERE p.pronamespace='private'::regnamespace AND p.proname='commercial_raw_rpc_'||entry_oid::text;
 IF native.oid IS NULL OR NOT native.prosecdef OR native.prokind<>'f' OR native.prorettype<>'jsonb'::regtype OR md5(native.prosrc)<>ALL(ARRAY['3a21f3a707bc958cbe95d436a543de83','08b4bd4b70a37d6cb5411fdbff175824'])
  OR (length(native.prosrc)-length(replace(native.prosrc,old_check,'')))/length(old_check)<>1 THEN
  RAISE EXCEPTION 'Sorgente nativa del salvataggio commessa cambiata.';END IF;
 patched:=replace(native.prosrc,old_check,new_check);
 definition:=replace(native.definition,'FUNCTION private.'||native.proname||'(','FUNCTION private.authorization_order_save_native(');
 IF definition=native.definition THEN RAISE EXCEPTION 'Firma nativa del salvataggio commessa cambiata.';END IF;
 EXECUTE replace(definition,native.prosrc,patched);
END $native$;
REVOKE ALL ON FUNCTION private.authorization_order_save_native(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_order_save(
 _company uuid,_order uuid,_expected_version integer,_patch jsonb,
 _rates jsonb DEFAULT NULL,_bonus jsonb DEFAULT NULL,_items jsonb DEFAULT NULL,_salesperson jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE result jsonb;actual_version integer;
BEGIN
 IF _expected_version IS NULL OR _expected_version<0 OR jsonb_typeof(_patch) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'Versione e dati della commessa obbligatori.' USING ERRCODE='22023';END IF;
 -- Check company, current authority and finite changed operations before
 -- calling the private native body. That body checks them again after its lock.
 PERFORM private.authorization_orders_assert_save(_company,_order,_patch,_rates,_bonus,_items,_salesperson);
 result:=private.authorization_order_save_native(_order,_patch,_rates,_bonus,_items,_salesperson,_expected_version);
 SELECT o.version INTO actual_version FROM public.orders o WHERE o.id=_order AND o.company_id=_company;
 RETURN jsonb_build_object('company_id',_company,'order_id',_order,'version',actual_version,'result',result);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_order_save(uuid,uuid,integer,jsonb,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_order_save(uuid,uuid,integer,jsonb,jsonb,jsonb,jsonb,jsonb) TO authenticated,service_role;

-- Readiness stays unchanged until the general reader, create/archive commands
-- and the complete UI are verified together.
COMMIT;
