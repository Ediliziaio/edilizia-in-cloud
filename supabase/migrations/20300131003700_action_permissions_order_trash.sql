-- Independent trash/restore keeps every native document, payment, stock,
-- parent/child and detachment check. There is no physical delete endpoint.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_orders_assert_trash(_company uuid,_order uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;
BEGIN
 IF actor IS NULL OR _company IS NULL OR _order IS NULL THEN
  RAISE EXCEPTION 'Operazione cestino non autorizzata.' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_orders_lock(_company,actor);
 snapshot:=private.authorization_orders_snapshot(_company,actor);
 IF NOT private.authorization_order_allowed(snapshot,_company,'can_delete_orders.1')
  OR NOT EXISTS(SELECT 1 FROM public.orders WHERE id=_order AND company_id=_company) THEN
  RAISE EXCEPTION 'Operazione cestino non autorizzata.' USING ERRCODE='42501';END IF;
 IF private.commercial_rpc_restricted(_company,ARRAY[_order])
  AND(public.commercial_document_access(_company,'orders',_order,'view') IS NOT TRUE
   OR public.commercial_document_access(_company,'orders',_order,'delete') IS NOT TRUE) THEN
  RAISE EXCEPTION 'Commessa non trovata o non accessibile.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_assert_trash(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $native$
DECLARE entry_oid oid:=to_regprocedure('public.set_order_trashed(uuid,uuid,boolean,boolean)');native record;definition text;patched text;
 old_check text:=$coarse$  if not superadmin
    and (public.utente_bloccato() or public.utente_e_cliente_esterno()
      or not coalesce(p_company_id = any(public.aziende_con_permesso('can_delete_orders')),false)) then
    raise exception 'Non hai il permesso di eliminare le commesse (chiedi all''amministratore).' using errcode='42501';
  end if;$coarse$;
BEGIN
 SELECT p.oid,p.proname,p.prosrc,p.prosecdef,p.prokind,p.prorettype,pg_get_functiondef(p.oid) AS definition INTO native
 FROM pg_proc p WHERE p.pronamespace='private'::regnamespace AND p.proname='commercial_raw_rpc_'||entry_oid::text;
 IF native.oid IS NULL OR NOT native.prosecdef OR native.prokind<>'f' OR native.prorettype<>'void'::regtype
  OR md5(native.prosrc)<>'3d1f3d4efc2a9b80f1784b5cecc4335d'
  OR (length(native.prosrc)-length(replace(native.prosrc,old_check,'')))/length(old_check)<>1 THEN
  RAISE EXCEPTION 'Sorgente nativa del cestino commesse cambiata.';END IF;
 patched:=replace(native.prosrc,old_check,'  PERFORM private.authorization_orders_assert_trash(p_company_id,p_order_id);');
 definition:=replace(native.definition,'FUNCTION private.'||native.proname||'(','FUNCTION private.authorization_order_trash_native(');
 IF definition=native.definition THEN RAISE EXCEPTION 'Firma nativa del cestino commesse cambiata.';END IF;
 EXECUTE replace(definition,native.prosrc,patched);
END $native$;
REVOKE ALL ON FUNCTION private.authorization_order_trash_native(uuid,uuid,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_order_trash(_company uuid,_order uuid,_trashed boolean,_detach boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actual_state boolean;actual_version integer;
BEGIN
 IF _trashed IS NULL OR _detach IS NULL THEN RAISE EXCEPTION 'Operazione cestino non valida.' USING ERRCODE='22023';END IF;
 PERFORM private.authorization_orders_assert_trash(_company,_order);
 PERFORM private.authorization_order_trash_native(_order,_company,_trashed,_detach);
 SELECT deleted_at IS NOT NULL,version INTO actual_state,actual_version FROM public.orders WHERE id=_order AND company_id=_company;
 IF actual_state IS DISTINCT FROM _trashed OR actual_version IS NULL THEN
  RAISE EXCEPTION 'L’operazione sul cestino non è stata confermata.' USING ERRCODE='PT409';END IF;
 RETURN jsonb_build_object('company_id',_company,'order_id',_order,'version',actual_version,'trashed',actual_state);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_order_trash(uuid,uuid,boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_order_trash(uuid,uuid,boolean,boolean) TO authenticated,service_role;
COMMIT;
